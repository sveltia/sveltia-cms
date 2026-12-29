import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createRendererClient } from '$lib/services/contents/editor/live-preview/worker-client';

/**
 * A fake worker.
 */
class FakeWorker extends EventTarget {
  postMessage = vi.fn();

  terminate = vi.fn();

  /**
   * Send a message from the worker.
   * @param {any} data Data.
   */
  send(data) {
    this.dispatchEvent(Object.assign(new Event('message'), { data }));
  }

  /**
   * Crash.
   * @param {string} [message] Message.
   */
  crash(message = 'boom') {
    this.dispatchEvent(Object.assign(new Event('error'), { message }));
  }

  /** Say it’s ready. */
  ready() {
    this.send({ type: 'sveltia-cms:ready', version: 1 });
  }
}

/**
 * Set up a client.
 * @param {object} [options] Options.
 * @returns {any} Handles.
 */
const setUp = (options = {}) => {
  /** @type {FakeWorker[]} */
  const workers = [];
  const getSavedFiles = vi.fn(async () => [{ path: 'a.md', content: 'A' }]);
  const getFileList = vi.fn(() => ({ paths: ['a.md', 'b.png'], complete: false }));

  const readAssets = vi.fn(async (/** @type {string[]} */ paths) =>
    paths.map((path) => ({ path, file: null })),
  );

  const readFiles = vi.fn(async (/** @type {string[]} */ paths) =>
    paths.map((path) => ({ path, content: null })),
  );

  const client = createRendererClient({
    url: '/r.js',
    getSavedFiles,
    // Anything can have changed, unless a test says otherwise
    /**
     * Test double.
     * @returns {any} Result.
     */
    getSavedState: () => [{}],
    getFileList,
    /**
     * Test double.
     * @returns {any} Result.
     */
    getFileListState: () => [{}],
    listFiles: vi.fn(async () => undefined),
    readFiles,
    readAssets,
    /**
     * Test double.
     * @returns {any} Result.
     */
    createWorker: () => {
      const worker = new FakeWorker();

      workers.push(worker);

      return /** @type {any} */ (worker);
    },
    ...options,
  });

  return { client, workers, getSavedFiles, getFileList, readFiles, readAssets };
};

/**
 * Let the pending promises settle.
 * @returns {Promise<void>} Promise.
 */
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
};

/**
 * Get the render IDs posted to a worker.
 * @param {FakeWorker} worker Worker.
 * @returns {number[]} IDs.
 */
const renderIds = (worker) =>
  worker.postMessage.mock.calls
    .filter((/** @type {any[]} */ [message]) => message.type === 'sveltia-cms:render')
    .map((/** @type {any[]} */ [message]) => message.id);

const message = { type: 'sveltia-cms:render' };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createRendererClient()', () => {
  test('starts the worker once, sending the files before the requests', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);

    await settle();
    workers[0].send(null);
    workers[0].ready();
    workers[0].ready();
    await settle();

    expect(workers[0].postMessage.mock.calls.map((/** @type {any[]} */ [m]) => m.type)).toEqual([
      'sveltia-cms:file-list',
      'sveltia-cms:files',
      'sveltia-cms:render',
    ]);
    workers[0].send({ type: 'sveltia-cms:rendered', id: 1, html: '<p>' });
    expect(await first).toEqual({ type: 'rendered', html: '<p>' });

    const second = client.render(message);

    await settle();
    workers[0].send({
      type: 'sveltia-cms:error',
      id: 2,
      code: 'invalid-entry',
      message: 'm',
      issues: [],
    });
    expect(await second).toEqual({
      type: 'error',
      code: 'invalid-entry',
      message: 'm',
      issues: [],
    });
    expect(workers).toHaveLength(1);
  });

  test('waits for the changed files to be sent before rendering', async () => {
    const { client, workers, getSavedFiles } = setUp();
    const first = client.render(message);

    await settle();
    workers[0].ready();
    await settle();
    workers[0].send({ type: 'sveltia-cms:rendered', id: 1, html: '' });
    await first;

    getSavedFiles.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([{ path: 'a.md', content: 'B' }]), 100);
        }),
    );
    client.syncFiles();
    client.render(message);
    await settle();
    expect(renderIds(workers[0])).toEqual([1]);

    await vi.advanceTimersByTimeAsync(100);
    expect(
      workers[0].postMessage.mock.calls.slice(-2).map((/** @type {any[]} */ [m]) => m.type),
    ).toEqual(['sveltia-cms:files', 'sveltia-cms:render']);
  });

  test('outdates earlier requests', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);
    const second = client.render(message);

    await settle();
    workers[0].ready();
    await settle();
    expect(await first).toEqual({ type: 'outdated' });

    const third = client.render(message);

    await settle();
    expect(await second).toEqual({ type: 'outdated' });
    expect(renderIds(workers[0])).toEqual([2, 3]);
    workers[0].send({ type: 'sveltia-cms:rendered', id: 2, html: 'old' });
    workers[0].send({ type: 'sveltia-cms:error', id: 3, code: 'not-found' });
    expect(await third).toEqual({
      type: 'error',
      code: 'not-found',
      message: '',
      issues: undefined,
    });
  });

  test('sends the files that have changed', async () => {
    const { client, workers, getSavedFiles } = setUp();

    client.render(message);
    await settle();
    await client.syncFiles();
    workers[0].ready();
    await settle();

    getSavedFiles.mockResolvedValueOnce([{ path: 'a.md', content: 'A' }]);
    await client.syncFiles();
    getSavedFiles.mockResolvedValueOnce([{ path: 'b.md', content: 'B' }]);
    await client.syncFiles();
    getSavedFiles.mockRejectedValueOnce(new Error('x'));
    await client.syncFiles();

    const sent = workers[0].postMessage.mock.calls
      .map((/** @type {any[]} */ [m]) => m)
      .filter((/** @type {any} */ { type }) => type === 'sveltia-cms:files');

    expect(sent.map((/** @type {any} */ { files }) => files)).toEqual([
      [{ path: 'a.md', content: 'A' }],
      [
        { path: 'b.md', content: 'B' },
        { path: 'a.md', content: null },
      ],
    ]);
  });

  test('only reads the files again once they can have changed', async () => {
    let entries = [1];
    let revision = 0;

    const { client, workers, getSavedFiles } = setUp({
      /**
       * Test double.
       * @returns {any} Result.
       */
      getSavedState: () => [entries, revision],
    });

    client.render(message);
    await settle();
    workers[0].ready();
    await settle();
    await client.syncFiles();
    await client.syncFiles();
    expect(getSavedFiles).toHaveBeenCalledTimes(1);

    entries = [2];
    await client.syncFiles();
    expect(getSavedFiles).toHaveBeenCalledTimes(2);
    revision = 1;
    await client.syncFiles();
    expect(getSavedFiles).toHaveBeenCalledTimes(3);

    // A restarted worker has nothing, so everything is read and sent again
    workers[0].crash();
    client.render(message);
    await settle();
    workers[1].ready();
    await settle();
    expect(getSavedFiles).toHaveBeenCalledTimes(4);
    expect(workers[1].postMessage).toHaveBeenCalledWith({
      type: 'sveltia-cms:files',
      files: [{ path: 'a.md', content: 'A' }],
    });
  });

  test('sends a deleted file as null', async () => {
    const { client, workers, getSavedFiles } = setUp();

    client.render(message);
    await settle();
    workers[0].ready();
    await settle();
    getSavedFiles.mockResolvedValueOnce([]);
    await client.syncFiles();

    expect(workers[0].postMessage).toHaveBeenCalledWith({
      type: 'sveltia-cms:files',
      files: [{ path: 'a.md', content: null }],
    });
  });

  test('answers requests for files', async () => {
    const { client, workers, readFiles } = setUp();

    client.render(message);
    await settle();
    workers[0].send({ type: 'sveltia-cms:request-files', id: 7, paths: ['x'] });
    expect(readFiles).not.toHaveBeenCalled();
    workers[0].ready();
    await settle();
    workers[0].send({ type: 'sveltia-cms:request-files', id: 7, paths: ['x'] });
    workers[0].send({ type: 'sveltia-cms:request-files', id: 8 });
    workers[0].send(null);
    await settle();
    expect(workers[0].postMessage).toHaveBeenLastCalledWith({
      type: 'sveltia-cms:files',
      id: 7,
      files: [{ path: 'x', content: null }],
    });
    expect(readFiles).toHaveBeenCalledTimes(1);
  });

  test('fails the request if the files can’t be read', async () => {
    const readFiles = vi.fn(async () => {
      throw new Error('No database');
    });

    const { client, workers } = setUp({ readFiles });
    const first = client.render(message);

    await settle();
    workers[0].ready();
    await settle();
    workers[0].send({ type: 'sveltia-cms:request-files', id: 1, paths: ['x'] });
    expect(await first).toEqual({
      type: 'error',
      code: 'render-failed',
      message: 'Error: No database',
    });
    expect(workers[0].terminate).toHaveBeenCalled();
  });

  test('ignores files that can’t be read once stopped', async () => {
    /**
     * Fail the read in progress.
     * @type {(error: Error) => void}
     */
    let fail = () => {};

    const readFiles = vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );

    const { client, workers } = setUp({ readFiles });
    const first = client.render(message);

    await settle();
    workers[0].ready();
    await settle();
    workers[0].send({ type: 'sveltia-cms:request-files', id: 1, paths: ['x'] });
    client.destroy();
    fail(new Error('No database'));
    await settle();
    expect(await first).toEqual({ type: 'outdated' });
  });

  test('doesn’t count the time spent reading files against the worker', async () => {
    /**
     * Answer the read in progress.
     * @type {(files: any[]) => void}
     */
    let finish = () => {};

    const readFiles = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );

    const { client, workers } = setUp({ readFiles });
    const first = client.render(message);

    await settle();
    workers[0].ready();
    await settle();
    workers[0].send({ type: 'sveltia-cms:request-files', id: 1, paths: ['x'] });
    await vi.advanceTimersByTimeAsync(40000);
    expect(workers[0].terminate).not.toHaveBeenCalled();
    finish([]);
    await settle();
    // The worker is given its time once it has the files
    await vi.advanceTimersByTimeAsync(30000);
    expect(await first).toMatchObject({ type: 'error', code: 'render-failed' });
  });

  test('doesn’t answer a request for files once stopped', async () => {
    /**
     * Answer the read in progress.
     * @type {(files: any[]) => void}
     */
    let finish = () => {};

    const readFiles = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );

    const { client, workers } = setUp({ readFiles });

    client.render(message);
    await settle();
    workers[0].ready();
    await settle();
    workers[0].send({ type: 'sveltia-cms:request-files', id: 1, paths: ['x'] });
    client.destroy();
    workers[0].postMessage.mockClear();
    finish([]);
    await settle();
    expect(workers[0].postMessage).not.toHaveBeenCalled();
  });

  test('gives up on a worker that doesn’t get ready, then tries again', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);

    await vi.advanceTimersByTimeAsync(30000);
    expect(await first).toEqual({ type: 'unavailable' });
    expect(workers[0].terminate).toHaveBeenCalled();

    client.render(message);
    await settle();
    expect(workers).toHaveLength(2);
  });

  test('gives up on a worker that crashes or can’t be created', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);

    await settle();
    workers[0].crash();
    expect(await first).toEqual({ type: 'unavailable' });
    workers[0].crash();

    const broken = createRendererClient({
      url: '/r.js',
      /**
       * Test double.
       * @returns {Promise<any>} Result.
       */
      getSavedFiles: async () => [],
      /**
       * Test double.
       * @returns {any} Result.
       */
      getSavedState: () => [],
      getFileList: vi.fn(),
      getFileListState: vi.fn(),
      /**
       * Test double.
       * @returns {Promise<any>} Result.
       */
      listFiles: async () => undefined,
      /**
       * Test double.
       * @returns {Promise<any>} Result.
       */
      readFiles: async () => [],
      readAssets: vi.fn(),
      /**
       * Test double.
       * @throws {Error} Always.
       */
      createWorker: () => {
        throw new Error('no');
      },
    });

    expect(await broken.render(message)).toEqual({ type: 'unavailable' });
  });

  test('starts again after a crash', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);

    await settle();
    workers[0].ready();
    await settle();
    workers[0].crash();
    expect(await first).toEqual({ type: 'error', code: 'render-failed', message: 'boom' });
    workers[0].send({ type: 'sveltia-cms:rendered', id: 1, html: 'x' });

    const second = client.render(message);

    await settle();
    expect(workers).toHaveLength(2);
    workers[1].ready();
    await settle();
    workers[1].dispatchEvent(new Event('error'));
    expect(await second).toEqual({ type: 'error', code: 'render-failed', message: '' });
  });

  test('reports a crash while the worker is being sent the files', async () => {
    const { client, workers, getSavedFiles } = setUp();

    getSavedFiles.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([]), 100);
        }),
    );

    const first = client.render(message);

    await settle();
    workers[0].ready();
    workers[0].crash();
    await vi.advanceTimersByTimeAsync(100);
    expect(await first).toEqual({ type: 'error', code: 'render-failed', message: 'boom' });
    expect(renderIds(workers[0])).toEqual([]);
  });

  test('sends nothing to a new worker for an earlier one before it’s ready', async () => {
    const { client, workers, getSavedFiles } = setUp();

    client.render(message);
    await settle();
    workers[0].ready();
    await settle();

    getSavedFiles.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([]), 100);
        }),
    );
    client.syncFiles();
    client.syncFiles();
    await settle();
    workers[0].crash();
    client.render(message);
    await vi.advanceTimersByTimeAsync(100);
    expect(workers[1].postMessage).not.toHaveBeenCalled();
  });

  test('restarts a worker that takes too long, but not one that answers', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);

    await settle();
    workers[0].ready();
    await settle();
    await vi.advanceTimersByTimeAsync(20000);

    const second = client.render(message);

    await settle();
    expect(await first).toEqual({ type: 'outdated' });
    workers[0].send({ type: 'sveltia-cms:rendered', id: 1, html: '' });
    await vi.advanceTimersByTimeAsync(29999);
    expect(workers[0].terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toEqual({
      type: 'error',
      code: 'render-failed',
      message: 'The renderer timed out.',
    });
    expect(workers[0].terminate).toHaveBeenCalled();
  });

  test('times a request on its own when the one before it is dropped unanswered', async () => {
    const { client, workers } = setUp();

    client.render(message);
    await settle();
    workers[0].ready();
    await settle();
    await vi.advanceTimersByTimeAsync(25000);

    const second = client.render(message);

    await settle();
    await vi.advanceTimersByTimeAsync(10000);
    expect(workers[0].terminate).not.toHaveBeenCalled();
    workers[0].send({ type: 'sveltia-cms:rendered', id: 2, html: 'b' });
    expect(await second).toEqual({ type: 'rendered', html: 'b' });
  });

  test('doesn’t time a request made while files are being read', async () => {
    /**
     * Finish reading.
     * @type {(files: any[]) => void}
     */
    let finish = () => {};

    const { client, workers } = setUp({
      /**
       * Test double.
       * @returns {Promise<any[]>} Result.
       */
      readFiles: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });

    client.render(message);
    await settle();
    workers[0].ready();
    await settle();
    workers[0].send({ type: 'sveltia-cms:request-files', id: 'a', paths: ['a.md'] });
    await settle();
    client.render(message);
    await settle();
    await vi.advanceTimersByTimeAsync(60000);
    expect(workers[0].terminate).not.toHaveBeenCalled();
    finish([]);
    await settle();
    await vi.advanceTimersByTimeAsync(30000);
    expect(workers[0].terminate).toHaveBeenCalled();
  });

  test('settles the requests when destroyed', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);

    await settle();
    workers[0].ready();
    await settle();
    client.destroy();
    expect(await first).toEqual({ type: 'outdated' });
  });

  test('outdates a request made while the worker is being stopped', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);

    await settle();
    workers[0].ready();
    client.destroy();
    await vi.advanceTimersByTimeAsync(30000);
    expect((await first).type).toMatch(/outdated|unavailable/);
  });

  test('stops waiting for a worker destroyed before it was ready', async () => {
    const { client, workers } = setUp();
    const first = client.render(message);

    await settle();
    client.destroy();
    await vi.advanceTimersByTimeAsync(30000);
    expect(await first).toEqual({ type: 'unavailable' });
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
  });

  test('creates a module worker by default', async () => {
    const created = vi.fn();

    /**
     * Record the arguments, and act as a worker.
     * @param {string} url URL.
     * @param {object} options Options.
     * @returns {FakeWorker} Worker.
     */
    // eslint-disable-next-line prefer-arrow-callback -- It has to be constructible
    const Constructor = vi.fn(function Constructor(url, options) {
      created(url, options);

      return new FakeWorker();
    });

    vi.stubGlobal('Worker', Constructor);

    createRendererClient({
      url: '/r.js',
      /**
       * Test double.
       * @returns {Promise<any>} Result.
       */
      getSavedFiles: async () => [],
      /**
       * Test double.
       * @returns {any} Result.
       */
      getSavedState: () => [],
      getFileList: vi.fn(),
      getFileListState: vi.fn(),
      /**
       * Test double.
       * @returns {Promise<any>} Result.
       */
      listFiles: async () => undefined,
      /**
       * Test double.
       * @returns {Promise<any>} Result.
       */
      readFiles: async () => [],
      readAssets: vi.fn(),
    }).render(message);
    await settle();
    expect(created).toHaveBeenCalledWith('/r.js', { type: 'module' });
    vi.unstubAllGlobals();
  });
});

describe('file list and assets', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const renderMessage = /** @type {any} */ ({ type: 'sveltia-cms:render' });
  /**
   * Get the types of the messages posted to a worker.
   * @param {FakeWorker} worker Worker.
   * @returns {string[]} Types.
   */
  const types = (worker) => worker.postMessage.mock.calls.map(([{ type }]) => type);

  test('sends the file list before the files, and again only when it changes', async () => {
    let state = [1];

    const { client, workers, getFileList } = setUp({
      /**
       * Test double.
       * @returns {any} Result.
       */
      getFileListState: () => state,
    });

    client.render(renderMessage);
    await settle();
    workers[0].ready();
    await settle();

    expect(types(workers[0]).slice(0, 2)).toEqual(['sveltia-cms:file-list', 'sveltia-cms:files']);
    expect(workers[0].postMessage).toHaveBeenCalledWith({
      type: 'sveltia-cms:file-list',
      paths: ['a.md', 'b.png'],
      complete: false,
    });

    workers[0].postMessage.mockClear();
    await client.syncFiles();
    expect(getFileList).toHaveBeenCalledOnce();

    // Read again, but with the same paths
    state = [2];
    await client.syncFiles();
    expect(getFileList).toHaveBeenCalledTimes(2);
    expect(types(workers[0])).not.toContain('sveltia-cms:file-list');

    state = [3];
    getFileList.mockReturnValueOnce({ paths: ['a.md'], complete: false });
    await client.syncFiles();
    expect(types(workers[0])).toContain('sveltia-cms:file-list');

    // The same paths, but a file has been replaced
    workers[0].postMessage.mockClear();
    state = [4];
    getFileList.mockReturnValueOnce(
      /** @type {any} */ ({ paths: ['a.md'], complete: false, revision: 'b.png 2' }),
    );
    await client.syncFiles();
    expect(workers[0].postMessage).toHaveBeenCalledWith({
      type: 'sveltia-cms:file-list',
      paths: ['a.md'],
      complete: false,
    });
  });

  test('keeps a file that can’t be read for now, and reads it again', async () => {
    let state = [1];

    const { client, workers, getSavedFiles } = setUp({
      /**
       * Test double.
       * @returns {any} Result.
       */
      getSavedState: () => state,
    });

    client.render(renderMessage);
    await settle();
    workers[0].ready();
    await settle();
    workers[0].postMessage.mockClear();
    getSavedFiles.mockResolvedValueOnce([
      { path: 'a.md', content: /** @type {any} */ (undefined) },
    ]);
    state = [2];
    await client.syncFiles();
    // Not reported as deleted
    expect(types(workers[0])).not.toContain('sveltia-cms:files');

    // The state is the same, but the file is still to be read
    await client.syncFiles();
    expect(getSavedFiles).toHaveBeenCalledTimes(3);
    expect(types(workers[0])).not.toContain('sveltia-cms:files');
  });

  test('answers requests for binary files, giving the renderer no timeout meanwhile', async () => {
    const { client, workers, readAssets } = setUp();
    /**
     * Finish the read.
     * @param {any} _value Files.
     * @returns {void}
     */
    let finish = (_value) => {};
    const movedFolders = new Map([['a', 'b']]);
    const result = client.render(renderMessage, { movedFolders });

    await settle();
    workers[0].ready();
    await settle();
    readAssets.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    workers[0].send({ type: 'sveltia-cms:request-assets', id: 3, paths: ['b.png'] });
    // A second request answered first doesn’t restart the timer while the other is read
    workers[0].send({ type: 'sveltia-cms:request-files', id: 4, paths: ['a.md'] });
    await vi.advanceTimersByTimeAsync(60000);
    expect(workers[0].terminate).not.toHaveBeenCalled();

    finish([{ path: 'b.png', file: null }]);
    await settle();

    expect(readAssets).toHaveBeenCalledWith(['b.png'], movedFolders, undefined);
    expect(workers[0].postMessage).toHaveBeenCalledWith({
      type: 'sveltia-cms:assets',
      id: 3,
      assets: [{ path: 'b.png', file: null }],
    });

    workers[0].send({ type: 'sveltia-cms:rendered', id: 1, html: 'x' });
    expect(await result).toEqual({ type: 'rendered', html: 'x' });
  });
});

describe('the entry being previewed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('has the file list sent again, and is given with each request', async () => {
    const getFileList = vi.fn((/** @type {any} */ entry) => ({
      paths: [entry?.id ?? 'none'],
      complete: false,
    }));

    const { client, workers, readFiles, readAssets } = setUp({
      getFileList,
      /**
       * Test double.
       * @returns {any} Result.
       */
      getFileListState: () => [1],
    });

    /**
     * Get the first path of each file list sent.
     * @returns {string[]} Paths.
     */
    const lists = () =>
      workers[0].postMessage.mock.calls.flatMap((/** @type {any} */ [{ type, paths }]) =>
        type === 'sveltia-cms:file-list' ? [paths[0]] : [],
      );

    const movedFolders = new Map([['a', 'b']]);
    const entry = { id: 'a' };

    client.render({ type: 'sveltia-cms:render' }, /** @type {any} */ ({ entry, movedFolders }));
    await settle();
    workers[0].ready();
    await settle();
    client.render({ type: 'sveltia-cms:render' }, /** @type {any} */ ({ entry, movedFolders }));
    await settle();
    expect(lists()).toEqual(['a']);

    client.render({ type: 'sveltia-cms:render' }, /** @type {any} */ ({ entry: { id: 'b' } }));
    await settle();
    expect(lists()).toEqual(['a', 'b']);

    workers[0].send({ type: 'sveltia-cms:request-files', id: 1, paths: ['x'] });
    workers[0].send({ type: 'sveltia-cms:request-assets', id: 2, paths: ['y'] });
    await settle();
    expect(readFiles).toHaveBeenCalledWith(['x'], { id: 'b' });
    expect(readAssets).toHaveBeenCalledWith(['y'], undefined, { id: 'b' });
  });
});

describe('the list of every file', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Set up a client listing files.
   * @param {() => Promise<any>} listFiles Listing function.
   * @returns {Promise<any>} Handles.
   */
  const start = async (listFiles) => {
    const list = vi.fn(listFiles);
    let state = 1;

    const handles = setUp({
      listFiles: list,
      /**
       * Test double.
       * @param {any} _entry Entry.
       * @param {any} listing Listing.
       * @returns {any} Result.
       */
      getFileList: (_entry, listing) => ({
        paths: listing ? listing.paths : ['managed'],
        complete: !!listing,
      }),
      /**
       * Test double.
       * @returns {any} Result.
       */
      getFileListState: () => [state],
    });

    handles.client.render({ type: 'sveltia-cms:render' });
    await settle();
    handles.workers[0].ready();
    await settle();

    /**
     * Get the file lists sent.
     * @returns {any[]} Messages.
     */
    const lists = () =>
      handles.workers[0].postMessage.mock.calls.flatMap((/** @type {any} */ [posted]) =>
        posted.type === 'sveltia-cms:file-list' ? [posted] : [],
      );

    /**
     * Change the stores, and send what changed.
     */
    const change = async () => {
      state += 1;
      await handles.client.syncFiles();
    };

    return { ...handles, list, lists, change };
  };

  test('is only fetched when asked for, then sent from then on', async () => {
    const all = { paths: ['all'] };
    const { workers, list, lists, change } = await start(async () => all);

    expect(list).not.toHaveBeenCalled();
    workers[0].send({ type: 'sveltia-cms:request-file-list', id: 7 });
    await settle();
    expect(lists().at(-1)).toEqual({
      type: 'sveltia-cms:file-list',
      id: 7,
      paths: ['all'],
      complete: true,
    });

    const count = lists().length;

    await change();
    expect(lists()).toHaveLength(count);
  });

  test('is listed and sent again once the repository has moved on', async () => {
    let listing = { paths: ['all'] };
    const { workers, lists, change } = await start(async () => listing);

    workers[0].send({ type: 'sveltia-cms:request-file-list', id: 7 });
    await settle();

    const count = lists().length;

    // The paths are the same, but any of the files can have changed
    listing = { paths: ['all'] };
    await change();
    expect(lists()).toHaveLength(count + 1);
    expect(lists().at(-1)).toEqual({
      type: 'sveltia-cms:file-list',
      paths: ['all'],
      complete: true,
    });

    listing = { paths: ['all', 'new'] };
    await change();
    expect(lists().at(-1)?.paths).toEqual(['all', 'new']);
  });

  test('isn’t sent to a worker stopped while the files are listed again', async () => {
    /**
     * End the listing.
     * @type {(value: any) => void}
     */
    let resolve = () => {};
    let calls = 0;

    const { client, workers, lists, change } = await start(() => {
      calls += 1;

      return calls === 1
        ? Promise.resolve({ paths: ['all'] })
        : new Promise((done) => {
            resolve = done;
          });
    });

    workers[0].send({ type: 'sveltia-cms:request-file-list', id: 7 });
    await settle();

    const count = lists().length;
    const changed = change();

    await settle();
    client.destroy();
    resolve({ paths: ['new'] });
    await changed;
    expect(lists()).toHaveLength(count);
  });

  test('is answered with what’s known if it can’t be fetched', async () => {
    const { workers, lists } = await start(async () => undefined);

    workers[0].send({ type: 'sveltia-cms:request-file-list', id: 8 });
    await settle();
    expect(lists().at(-1)).toEqual({
      type: 'sveltia-cms:file-list',
      id: 8,
      paths: ['managed'],
      complete: false,
    });
  });

  test('doesn’t count against the worker’s time', async () => {
    /**
     * End the listing.
     * @type {(value: any) => void}
     */
    let resolve = () => {};

    const { client, workers, lists } = await start(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );

    const result = client.render({ type: 'sveltia-cms:render' });
    let settled = false;

    result.then(() => {
      settled = true;
    });
    await settle();
    workers[0].send({ type: 'sveltia-cms:request-file-list', id: 9 });
    await vi.advanceTimersByTimeAsync(120000);
    expect(settled).toBe(false);
    resolve({ paths: ['all'] });
    await settle();
    expect(lists().at(-1)?.id).toBe(9);
  });
});
