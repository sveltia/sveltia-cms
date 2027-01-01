/**
 * Re-save every entry with the current configuration, so the formatting changes a configuration
 * update brings, like a new field order, are committed at once rather than one entry at a time.
 *
 * The entries are serialized from what’s been parsed, without going through the entry editor, so
 * the `auto_now` dates stay as they are and the `preSave` event hooks aren’t called. Markdown text
 * is left as is, except that the custom editor components in it are written with their current
 * output. Paths and slugs are kept. A file that would lose data is left alone.
 * @see https://github.com/sveltia/sveltia-cms/issues/1156
 */

import { backend } from '$lib/services/backends';
import { lockedBranch } from '$lib/services/backends/branch-access';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { getLoadedSha } from '$lib/services/backends/git/shared/loaded-files';
import { ensureVerifiedSession } from '$lib/services/backends/offline-session';
import { tryCheckForRemoteChanges } from '$lib/services/backends/remote-check';
import { isConfigReadonly, isReadonly, isViewer } from '$lib/services/config/readonly';
import {
  getCollection,
  getCollectionLabel,
  getSingletonCollection,
  getValidCollections,
} from '$lib/services/contents/collection';
import { getBaseCollectionName } from '$lib/services/contents/collection/companion-names';
import { getCollectionCompanions } from '$lib/services/contents/collection/companions';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { saveEntryUpdates } from '$lib/services/contents/collection/entries/save';
import { getCollectionFileEntry } from '$lib/services/contents/collection/files';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import {
  buildEntryUpdateChanges,
  createSyntheticDraft,
} from '$lib/services/contents/entry/changes';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { isEntryReadonly } from '$lib/services/contents/entry/readonly';
import { combineArrayFileChanges, getArrayFileCollection } from '$lib/services/contents/file/array';
import { rewriteEntryComponents } from '$lib/services/contents/resave/components';
import { findLostKeys } from '$lib/services/contents/resave/lost-data';
import { getOrCreate } from '$lib/services/utils/cache';
import { runInChunks } from '$lib/services/utils/scheduling';
import { isContributorRestricted } from '$lib/services/workflow/write-access';

/**
 * @import { IndexedDB } from '@sveltia/utils/storage';
 * @import {
 * Entry,
 * FileChange,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalFileCollection,
 * RepositoryFileInfo,
 * } from '$lib/types/private';
 */

/**
 * @typedef {object} ResaveTarget
 * @property {InternalCollection} collection Collection the entry is re-saved as part of.
 * @property {InternalCollectionFile} [collectionFile] Collection file, for a file/singleton
 * collection.
 * @property {Entry} entry Entry.
 */

/**
 * @typedef {object} ResavePlan
 * @property {FileChange[]} changes Changes to commit, only for the files that would change.
 * @property {Entry[]} savingEntries Entries stored in those files.
 * @property {{ name: string, label: string, count: number }[]} collections Number of files that
 * would change in each collection.
 * @property {number} fileCount Total number of files that would change.
 * @property {string[]} failedPaths Files that can’t be re-saved, e.g. ones in a custom format
 * without a formatter.
 */

/**
 * Check whether the user can re-save the content. It writes straight to the branch, so it’s not
 * offered to someone who can’t do that, like an Open Authoring contributor without a change set
 * open.
 * @returns {boolean} Result.
 */
export const canResaveContent = () =>
  !isConfigReadonly() && !isViewer() && !isContributorRestricted() && !lockedBranch.current;

/**
 * List the entries to be re-saved. An entry claimed by more than one collection, e.g. a file of a
 * file collection stored in the folder of an entry collection, is only listed once, as part of the
 * file collection, which is the more specific.
 * @param {object} [options] Options.
 * @param {(target: ResaveTarget) => void} [options.onReadonly] Called for an entry that isn’t
 * listed because it’s read-only.
 * @param {boolean} [options.shared] Whether to list an entry once for each collection or collection
 * file claiming it instead, the more specific first.
 * @returns {ResaveTarget[]} Targets.
 */
export const getResaveTargets = ({ onReadonly, shared = false } = {}) => {
  const entryCollectionNames = getValidCollections({ type: 'entry' }).flatMap(({ name }) => [
    /** @type {string} */ (name),
    // The companion files of a collection are re-saved along with its entries
    ...getCollectionCompanions(/** @type {string} */ (name)).map(
      ({ collectionName }) => collectionName,
    ),
  ]);

  const collections = /** @type {InternalCollection[]} */ (
    [
      // The more specific collections come first
      getSingletonCollection(),
      ...getValidCollections({ type: 'file' }).map(({ name }) =>
        getCollection(/** @type {string} */ (name)),
      ),
      ...entryCollectionNames.map((name) => getCollection(name)),
    ].filter(Boolean)
  );

  /** @type {Set<string>} */
  const seenKeys = new Set();
  /** @type {ResaveTarget[]} */
  const targets = [];

  collections.forEach((collection) => {
    /** @type {{ entry?: Entry, collectionFile?: InternalCollectionFile }[]} */
    const items =
      collection._type === 'entry'
        ? getEntriesByCollection(collection.name).map((entry) => ({ entry }))
        : Object.values(/** @type {InternalFileCollection} */ (collection)._fileMap).map(
            (collectionFile) => ({
              collectionFile,
              entry: getCollectionFileEntry(collection.name, collectionFile.name),
            }),
          );

    items.forEach(({ entry, collectionFile }) => {
      if (!entry || !Object.values(entry.locales).some(({ content }) => !!content)) {
        return;
      }

      if (isReadonly({ collection, collectionFile }) || isEntryReadonly(entry)) {
        onReadonly?.({ collection, collectionFile, entry });

        return;
      }

      // Entries stored in one file together share its path, so the position tells them apart
      const keys = getEntryPaths(entry).map((path) => `${path}:${entry.arrayIndex ?? ''}`);

      if (!shared && keys.some((key) => seenKeys.has(key))) {
        return;
      }

      keys.forEach((key) => seenKeys.add(key));
      targets.push({ collection, collectionFile, entry });
    });
  });

  return targets;
};

/**
 * Compare the data of a file with the text it has now. A difference in line endings alone isn’t a
 * change, as a file checked out with CRLF line endings is committed with LF either way.
 * @param {string} original Current text.
 * @param {string} data New data.
 * @returns {boolean} Result.
 */
export const isSameText = (original, data) =>
  original.replaceAll('\r\n', '\n') === data.replaceAll('\r\n', '\n');

/**
 * Read the current text of a file. The local backend shares the cache with the remote repository,
 * whose files aren’t necessarily the ones on the disk, so they are read from there. The cache is
 * also shared with other tabs, so it’s only used for the version this tab has loaded, which is the
 * one a commit states it changes.
 * @param {string} path File path.
 * @param {IndexedDB} [cacheDB] File cache database, when available.
 * @returns {Promise<string | undefined>} Text, or `undefined` if it can’t be read.
 */
export const readFileText = async (path, cacheDB) => {
  const { fetchFileText, isGit } = backend.current ?? {};

  const cached = isGit
    ? /** @type {RepositoryFileInfo | undefined} */ (await cacheDB?.get(path))
    : undefined;

  // The file is compared with the branch it’s saved to, which can be one chosen in the URL
  const text = cached?.sha === getLoadedSha(path) ? cached?.text : undefined;

  return text ?? (await fetchFileText?.(path, { working: true }));
};

/**
 * Check whether a file is to be written, comparing what it would hold with what it holds now.
 * @param {object} args Arguments.
 * @param {string} args.path File path.
 * @param {ResaveTarget} args.target One of the entries stored in the file.
 * @param {FileChange[]} args.changes Changes to the file.
 * @param {IndexedDB} [args.cacheDB] File cache database, when available.
 * @returns {Promise<boolean>} Result. `false` if the file is already in the current format.
 * @throws {Error} If the file can’t be re-saved.
 */
const isFileOutdated = async ({ path, target, changes, cacheDB }) => {
  // A file storing all the entries of a collection is formatted as a whole
  const { changes: combined } = getArrayFileCollection(path)
    ? await combineArrayFileChanges(changes)
    : { changes };

  const original = await readFileText(path, cacheDB);

  // Without the current text, there’s no telling what a write would do to the file
  if (original === undefined) {
    throw new Error(`${path} could not be read.`);
  }

  const [{ data: newData }] = combined;
  const data = /** @type {string} */ (newData);

  if (isSameText(original, data)) {
    return false;
  }

  const lostKeys = await findLostKeys({
    path,
    original,
    data,
    folder: {
      collectionName: target.collection.name,
      fileName: target.collectionFile?.name,
    },
  });

  if (lostKeys.length) {
    throw new Error(`Re-saving ${path} would delete: ${lostKeys.join(', ')}`);
  }

  return true;
};

/**
 * Get the entry to be saved along with the files. A locale whose file isn’t written, e.g. because
 * it would lose data, keeps its current content, so it matches the file.
 * @param {Entry} entry Entry.
 * @param {Entry} savingEntry Copy of the entry with the new content, or the entry itself.
 * @param {Set<string>} changedPaths Paths of the files to be written.
 * @returns {Entry} Entry to be saved.
 */
const getSavingEntry = (entry, savingEntry, changedPaths) =>
  savingEntry === entry
    ? entry
    : {
        ...savingEntry,
        locales: Object.fromEntries(
          Object.entries(savingEntry.locales).map(([locale, localizedEntry]) => [
            locale,
            changedPaths.has(localizedEntry.path) ? localizedEntry : entry.locales[locale],
          ]),
        ),
      };

/**
 * Work out what re-saving all the entries would change.
 * @returns {Promise<ResavePlan>} Plan.
 */
export const planResave = async () => {
  const cacheDB = resolveCacheDB();
  /** @type {Map<string, any>} */
  const drafts = new Map();
  /** @type {Map<string, { target: ResaveTarget, changes: FileChange[] }>} */
  const files = new Map();
  /** @type {Set<string>} */
  const failedPaths = new Set();
  const targets = getResaveTargets();
  /** @type {Map<ResaveTarget, Entry>} */
  const savingEntryMap = new Map();
  /** @type {Set<string>} */
  const warnings = new Set();

  /**
   * Log a warning once.
   * @param {string} message Message.
   */
  const warn = (message) => {
    if (!warnings.has(message)) {
      warnings.add(message);
      // eslint-disable-next-line no-console
      console.warn(message);
    }
  };

  /**
   * Log a component instance that’s left as it is.
   * @param {string} path File path.
   * @param {string} componentName Component name.
   */
  const onSkip = (path, componentName) => {
    warn(
      `A “${componentName}” component in ${path} is left as is, because it can’t be rewritten ` +
        'safely.',
    );
  };

  /**
   * Log the text a component instance would lose.
   * @param {string} path File path.
   * @param {string} componentName Component name.
   * @param {string[]} words Words that would be gone.
   */
  const onDrop = (path, componentName, words) => {
    warn(
      `Re-saving ${path} would drop text from a “${componentName}” component, because its ` +
        `\`fromBlock\` function doesn’t read it: ${words.join(', ')}`,
    );
  };

  await runInChunks(targets, async (target) => {
    const { collection, collectionFile, entry } = target;
    const isIndexFile = collection._type === 'entry' && isCollectionIndexFile(collection, entry);

    const draft = getOrCreate(
      drafts,
      `${collection.name}/${collectionFile?.name}/${isIndexFile}`,
      () => createSyntheticDraft({ collection, collectionFile, isIndexFile }),
    );

    try {
      // A copy, so the entry in memory only changes once the file is committed
      const savingEntry = rewriteEntryComponents({ entry, draft, onSkip, onDrop });

      savingEntryMap.set(target, savingEntry);

      const changes = await buildEntryUpdateChanges({
        collection,
        collectionFile,
        entry: savingEntry,
        draft,
        cacheDB,
      });

      changes.forEach((change) => {
        getOrCreate(files, change.path, () => ({ target, changes: [] })).changes.push(change);
      });
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      getEntryPaths(entry).forEach((path) => failedPaths.add(path));
    }
  });

  /** @type {FileChange[]} */
  const changes = [];
  /** @type {Set<string>} */
  const changedPaths = new Set();
  /** @type {Map<string, { name: string, label: string, count: number }>} */
  const collections = new Map();

  await runInChunks([...files], async ([path, { target, changes: fileChanges }]) => {
    // A file that couldn’t be formatted for one of its entries isn’t written for the others either
    if (failedPaths.has(path)) {
      return;
    }

    try {
      if (!(await isFileOutdated({ path, target, changes: fileChanges, cacheDB }))) {
        return;
      }
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      failedPaths.add(path);

      return;
    }

    // The files of a companion are counted as those of its parent collection
    const name = getBaseCollectionName(target.collection.name);

    getOrCreate(collections, name, () => ({
      name,
      label: getCollectionLabel(target.collection),
      count: 0,
    })).count += 1;

    changedPaths.add(path);
    changes.push(...fileChanges);
  });

  return {
    changes,
    savingEntries: targets
      .filter(({ entry }) => getEntryPaths(entry).some((path) => changedPaths.has(path)))
      .map((target) =>
        getSavingEntry(
          target.entry,
          /** @type {Entry} */ (savingEntryMap.get(target)),
          changedPaths,
        ),
      ),
    collections: [...collections.values()],
    fileCount: changedPaths.size,
    failedPaths: [...failedPaths],
  };
};

/**
 * Work out what re-saving all the entries would change, after bringing them up to date.
 * @returns {Promise<ResavePlan>} Plan.
 */
export const previewResave = async () => {
  // The plan is made from the content as it is now, so someone else’s changes aren’t overwritten
  await tryCheckForRemoteChanges();

  return planResave();
};

/**
 * Re-save all the entries in a single commit.
 * @returns {Promise<number>} Number of files changed. `0` if there’s nothing to commit.
 */
export const resaveContent = async () => {
  if (!canResaveContent()) {
    return 0;
  }

  // A session started offline is resumed first, which reloads the data, so the files aren’t made
  // from what was cached
  await ensureVerifiedSession();

  let plan = await previewResave();

  if (!plan.changes.length) {
    return 0;
  }

  // Ask for a commit message now if configured, rather than leaving it to `saveChanges()`, as the
  // content can change while the user is answering
  const options = await promptCommitMessage(plan.changes, { commitType: 'resave' });

  if (options.userMessage !== undefined) {
    plan = await previewResave();

    if (!plan.changes.length) {
      return 0;
    }
  }

  const { changes, savingEntries, fileCount } = plan;

  await saveEntryUpdates({ changes, savingEntries, options });

  return fileCount;
};
