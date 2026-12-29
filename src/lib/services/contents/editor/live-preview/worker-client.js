import {
  PROTOCOL_VERSION,
  WORKER_READY_TIMEOUT,
  WORKER_REQUEST_TIMEOUT,
} from '$lib/services/contents/editor/live-preview/constants';
import { createDebugLogger } from '$lib/services/utils/logging';

/**
 * @import { Entry } from '$lib/types/private';
 * @import { FileListing } from '$lib/services/contents/editor/live-preview/file-listing';
 * @import { PreviewFile } from '$lib/services/contents/editor/live-preview/draft-data';
 * @import { SavedText } from '$lib/services/contents/editor/live-preview/saved-files';
 */

/**
 * What a renderer doesn’t need to be sent about the entry being previewed.
 * @typedef {object} PreviewContext
 * @property {Entry} [entry] Entry, published or not; `undefined` for a new one.
 * @property {Map<string, string>} [movedFolders] Folders it’s leaving, keyed by the old path.
 */

/**
 * @typedef {object} RenderIssue
 * @property {string} path File path.
 * @property {string} keyPath Field key path.
 * @property {string} message Message.
 */

/**
 * What keeps a preview from being up to date.
 * @typedef {object} PreviewError
 * @property {string} code `invalid-entry`, `not-found`, `render-failed` or `no-url`.
 * @property {string} [message] Message from the renderer.
 * @property {RenderIssue[]} [issues] Invalid fields.
 * @property {string} [path] Path of the entry file being previewed.
 */

/**
 * @typedef {{ type: 'rendered', html: string } |
 * { type: 'error', code: string, message: string, issues?: RenderIssue[] } |
 * { type: 'outdated' } | { type: 'unavailable' }} RenderResult
 */

/**
 * Create a client of a renderer worker, which is started once and reused for all entries. It’s
 * started again when it crashes or takes too long to answer.
 * @param {object} args Arguments.
 * @param {string} args.url URL of the module worker.
 * @param {() => Promise<SavedText[]>} args.getSavedFiles Function to get the saved text of the
 * entry files.
 * @param {() => unknown[]} args.getSavedState Function to get what the saved files are read from.
 * The files are only read again once one of these values is replaced, as reading them all takes a
 * while on a large site.
 * @param {(entry?: Entry, listing?: FileListing) =>
 * { paths: string[], complete: boolean, revision?: string }} args.getFileList Function to get the
 * paths of the files in the repository, for the entry being previewed. A new `revision` has the
 * same paths sent again.
 * @param {() => Promise<FileListing | undefined>} args.listFiles Function to list every file in the
 * repository, only called for a worker that asks. It gives the same listing until the repository
 * has moved on.
 * @param {() => unknown[]} args.getFileListState Function to get what the file list is read from.
 * @param {(paths: string[], entry?: Entry) => Promise<PreviewFile[]>} args.readFiles Function to
 * read the files the worker asks for.
 * @param {(paths: string[], movedFolders?: Map<string, string>, entry?: Entry) =>
 * Promise<{ path: string, file: Blob | null }[]>} args.readAssets Function to read the binary files
 * the worker asks for.
 * @param {(url: string) => Worker} [args.createWorker] Function creating the worker.
 * @returns {{
 * render: (message: Record<string, any>, context?: PreviewContext) =>
 * Promise<RenderResult>,
 * syncFiles: () => Promise<void>,
 * destroy: () => void,
 * }} Client.
 */
export const createRendererClient = ({
  url,
  getSavedFiles,
  getSavedState,
  getFileList,
  getFileListState,
  listFiles,
  readFiles,
  readAssets,
  createWorker = (workerURL) => new Worker(workerURL, { type: 'module' }),
}) => {
  const log = createDebugLogger('Live preview');
  /** @type {Worker | undefined} */
  let worker;
  /** @type {Promise<boolean> | undefined} */
  let readyPromise;
  /** Whether the worker has said it’s ready, so messages can be sent. */
  let ready = false;
  let lastId = 0;
  /** @type {PreviewContext} About the entry last asked to be rendered. */
  let preview = {};
  /** @type {Map<number, (result: RenderResult) => void>} */
  const pending = new Map();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {RenderResult | undefined} What the requests got when the worker was last stopped. */
  let stopResult;
  /** @type {Map<string, string> | undefined} Saved files the worker has. */
  let sentFiles;
  /** @type {unknown[]} What the files the worker has were read from. */
  let sentState = [];
  /** @type {string | undefined} File list the worker has. */
  let sentList;
  /** Whether the worker has asked for every file, so later lists have them all as well. */
  let listWanted = false;
  /** @type {FileListing | undefined} Every file, once the worker has asked for it. */
  let listing;
  /** Goes up each time the files are listed again. */
  let listingVersion = 0;
  /** @type {unknown[]} What the file list the worker has was read from. */
  let sentListState = [];
  /** Number of requests for files that are being answered. */
  let reading = 0;
  /** @type {Promise<void>} */
  let syncQueue = Promise.resolve();

  /**
   * Stop the worker. The next request starts another.
   */
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    worker?.terminate();
    worker = undefined;
    readyPromise = undefined;
    ready = false;
    sentFiles = undefined;
    sentList = undefined;
    listWanted = false;
    listing = undefined;
    reading = 0;
  };

  /**
   * Stop the worker and give every unanswered request the same result.
   * @param {RenderResult} result Result.
   */
  const stopWith = (result) => {
    const resolvers = [...pending.values()];

    pending.clear();
    stopResult = result;
    stop();
    resolvers.forEach((resolve) => resolve(result));
  };

  /**
   * Give up on the worker if it doesn’t answer in time.
   */
  const watch = () => {
    timer = setTimeout(() => {
      stopWith({ type: 'error', code: 'render-failed', message: 'The renderer timed out.' });
    }, WORKER_REQUEST_TIMEOUT);
  };

  /**
   * Tell whether the values something was read from are still the same.
   * @param {unknown[]} state Current values.
   * @param {unknown[]} previous Values it was read from.
   * @returns {boolean} Result.
   */
  const isSameState = (state, previous) => state.every((value, index) => value === previous[index]);

  /**
   * Take the given listing as the current one.
   * @param {FileListing | undefined} result Listing.
   */
  const setListing = (result) => {
    if (result !== listing) {
      listing = result;
      listingVersion += 1;
      sentListState = [];
    }
  };

  /**
   * Get the file list, and take it as the one the worker has.
   * @returns {{ paths: string[], complete: boolean, changed: boolean }} List, and whether it’s
   * another than the worker has.
   */
  const takeFileList = () => {
    const { entry } = preview;
    const { paths, complete, revision } = getFileList(entry, listing);
    // A worker drops what it has read once it’s sent the list, so it’s sent again when a file has
    // been replaced, too. Any file can have been, once the repository has moved on
    const key = `${listingVersion}\n${complete}\n${paths.join('\n')}\n${revision}`;
    const changed = key !== sentList;

    sentList = key;
    sentListState = [entry, ...getFileListState()];

    return { paths, complete, changed };
  };

  /**
   * Send the worker the file list, unless it has the current one.
   * @param {Worker} target Worker.
   */
  const sendFileList = (target) => {
    const state = [preview.entry, ...getFileListState()];

    if (sentList !== undefined && isSameState(state, sentListState)) {
      return;
    }

    const { paths, complete, changed } = takeFileList();

    if (changed) {
      target.postMessage({ type: 'sveltia-cms:file-list', paths, complete });
    }
  };

  /**
   * Send the worker the saved files it doesn’t have yet, or has another version of.
   */
  const sendFiles = async () => {
    // An earlier worker’s queued sync can run while a new one is yet to be ready
    const currentWorker = ready ? worker : undefined;

    // Before the files, which take a while to read
    if (currentWorker) {
      if (listWanted) {
        const result = await listFiles();

        // Stopped in the meantime
        if (worker !== currentWorker) {
          return;
        }

        setListing(result);
      }

      sendFileList(currentWorker);
    }

    // Taken before the files are read, so a change made meanwhile is sent next time
    const state = getSavedState();

    if (sentFiles && isSameState(state, sentState)) {
      return;
    }

    const files = await getSavedFiles();

    // Stopped or started again in the meantime, when everything is sent again
    if (!currentWorker || worker !== currentWorker) {
      return;
    }

    const readable = /** @type {{ path: string, content: string }[]} */ (
      files.filter(({ content }) => content !== undefined)
    );

    const next = new Map(readable.map(({ path, content }) => [path, content]));

    // A file that can’t be read at the moment still exists, so the worker keeps what it has
    files.forEach(({ path, content }) => {
      const sent = sentFiles?.get(path);

      if (content === undefined && sent !== undefined) {
        next.set(path, sent);
      }
    });

    /** @type {PreviewFile[]} */
    const changed = sentFiles
      ? [
          ...readable.filter(({ path, content }) => sentFiles?.get(path) !== content),
          ...[...sentFiles.keys()]
            .filter((path) => !next.has(path))
            .map((path) => ({ path, content: null })),
        ]
      : readable;

    if (!sentFiles || changed.length) {
      currentWorker.postMessage({ type: 'sveltia-cms:files', files: changed });
    }

    sentFiles = next;
    // Read again next time if a file couldn’t be
    sentState = readable.length === files.length ? state : [];
  };

  /**
   * Send the changed files, one set after another.
   * @returns {Promise<void>} Promise.
   */
  const syncFiles = () => {
    if (ready) {
      syncQueue = syncQueue.then(sendFiles).catch((ex) => {
        log(`Failed to send the files: ${ex}`);
      });
    }

    return syncQueue;
  };

  /**
   * Answer a request for files.
   * @param {Worker} source Worker.
   * @param {object} args Arguments.
   * @param {number} args.id Request ID.
   * @param {string} args.type Type of the answer.
   * @param {() => Promise<any>} args.read Function to read them.
   * @param {(result: any) => Record<string, unknown>} args.reply Function to make the answer from
   * what has been read.
   */
  const answer = async (source, { id, type, read, reply }) => {
    // Reading the files can take a while, e.g. from a Git service, which isn’t the worker’s time
    clearTimeout(timer);
    timer = undefined;
    reading += 1;

    /** @type {unknown} */
    let result;

    try {
      result = await read();
    } catch (ex) {
      log(`Failed to read the files: ${ex}`);

      // Nothing would end the wait of the requests otherwise, as the timer is stopped
      if (worker === source) {
        stopWith({ type: 'error', code: 'render-failed', message: String(ex) });
      }

      return;
    }

    // Stopped in the meantime
    if (worker !== source) {
      return;
    }

    source.postMessage({ type, id, ...reply(result) });
    reading -= 1;

    if (!reading && pending.size) {
      watch();
    }
  };

  /**
   * Handle a message from the worker.
   * @param {Worker} source Worker.
   * @param {any} data Message.
   */
  const handleMessage = async (source, data) => {
    const { type, id, paths } = data ?? {};

    if (type === 'sveltia-cms:request-files' && Array.isArray(paths)) {
      await answer(source, {
        id,
        type: 'sveltia-cms:files',
        /**
         * Make the answer.
         * @param {unknown} files Files.
         * @returns {Record<string, unknown>} Answer.
         */
        reply: (files) => ({ files }),
        /**
         * Read the files.
         * @returns {Promise<PreviewFile[]>} Files.
         */
        read: () => readFiles(paths, preview.entry),
      });

      return;
    }

    if (type === 'sveltia-cms:request-assets' && Array.isArray(paths)) {
      await answer(source, {
        id,
        type: 'sveltia-cms:assets',
        /**
         * Make the answer.
         * @param {unknown} assets Files.
         * @returns {Record<string, unknown>} Answer.
         */
        reply: (assets) => ({ assets }),
        /**
         * Read the files.
         * @returns {Promise<{ path: string, file: Blob | null }[]>} Files.
         */
        read: () => readAssets(paths, preview.movedFolders, preview.entry),
      });

      return;
    }

    if (type === 'sveltia-cms:request-file-list') {
      await answer(source, {
        id,
        type: 'sveltia-cms:file-list',
        read: listFiles,
        /**
         * Make the answer, with what’s known if the files couldn’t be listed.
         * @param {FileListing | undefined} result Listing.
         * @returns {Record<string, unknown>} Answer.
         */
        reply: (result) => {
          listWanted = true;
          setListing(result);

          const list = takeFileList();

          return { paths: list.paths, complete: list.complete };
        },
      });

      return;
    }

    if (type !== 'sveltia-cms:rendered' && type !== 'sveltia-cms:error') {
      return;
    }

    const resolve = pending.get(id);

    pending.delete(id);
    // The worker answers, so it’s given time again for the other requests
    clearTimeout(timer);
    timer = undefined;

    if (!reading && pending.size) {
      watch();
    }

    if (type === 'sveltia-cms:rendered') {
      resolve?.({ type: 'rendered', html: String(data.html) });
    } else {
      resolve?.({
        type: 'error',
        code: String(data.code),
        message: String(data.message ?? ''),
        issues: Array.isArray(data.issues) ? data.issues : undefined,
      });
    }
  };

  /**
   * Start the worker, unless it has been already.
   * @returns {Promise<boolean>} Whether it’s ready.
   */
  const start = () => {
    readyPromise ??= new Promise((resolve) => {
      /** @type {Worker} */
      let newWorker;

      try {
        newWorker = createWorker(url);
      } catch (ex) {
        log(`Failed to start the renderer: ${ex}`);
        resolve(false);

        return;
      }

      worker = newWorker;

      const readyTimer = setTimeout(() => {
        // Not if it has been stopped already
        if (worker === newWorker) {
          log('The renderer didn’t get ready in time.');
          stop();
        }

        resolve(false);
      }, WORKER_READY_TIMEOUT);

      newWorker.addEventListener('message', ({ data }) => {
        if (worker !== newWorker) {
          return;
        }

        if (data?.type === 'sveltia-cms:ready' && data.version === PROTOCOL_VERSION) {
          if (!ready) {
            clearTimeout(readyTimer);
            ready = true;
            syncFiles().then(() => resolve(true));
          }
        } else if (ready) {
          handleMessage(newWorker, data);
        }
      });

      newWorker.addEventListener('error', (event) => {
        if (worker !== newWorker) {
          return;
        }

        log(`The renderer crashed: ${event.message}`);
        clearTimeout(readyTimer);

        if (ready) {
          stopWith({ type: 'error', code: 'render-failed', message: event.message ?? '' });
        } else {
          stop();
          resolve(false);
        }
      });
    }).then((result) => {
      // A failure to start is retried by the next request
      if (!result && !worker) {
        readyPromise = undefined;
      }

      return result;
    });

    return readyPromise;
  };

  return {
    /**
     * Ask for a page to be rendered. Earlier requests that are unanswered are outdated by it.
     * @param {Record<string, any>} message `sveltia-cms:render` message without the ID.
     * @param {PreviewContext} [context] About the entry being rendered.
     * @returns {Promise<RenderResult>} Result.
     */
    render: async (message, context = {}) => {
      lastId += 1;
      preview = context;

      const id = lastId;

      if (!(await start())) {
        return { type: 'unavailable' };
      }

      // The worker has to have the files as they are now before it renders from them
      await syncQueue;

      // Superseded while the worker was starting or being sent the files
      if (id !== lastId) {
        return { type: 'outdated' };
      }

      // Stopped while being sent the files, e.g. by a crash, before the request could be listed
      if (!worker) {
        return /** @type {RenderResult} */ (stopResult);
      }

      pending.forEach((resolve) => resolve({ type: 'outdated' }));
      pending.clear();

      // The list depends on the entry, and has to be in before the page is rendered
      sendFileList(worker);

      return new Promise((resolve) => {
        pending.set(id, resolve);
        /** @type {Worker} */ (worker).postMessage({ ...message, id });

        // Timed from now on, as the worker can drop an earlier request without answering it
        if (!reading) {
          clearTimeout(timer);
          watch();
        }
      });
    },
    syncFiles,
    /**
     * Stop the worker.
     */
    destroy: () => {
      stopWith({ type: 'outdated' });
    },
  };
};
