/*
 * Values a change set changes that the editor doesn’t show, or may not show in full. The review
 * page links the entries to the editor, so such a change would be approved or published without
 * having been noticed. They’re worked out as for a single entry, see `undescribed-values.js`, but
 * the entries here are those of the set’s branch, so the version each of them is compared with has
 * to be read first.
 */

import { backend } from '$lib/services/backends';
import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { truncateText } from '$lib/services/backends/git/shared/commit-template';
import { createEntryChangedRefusal } from '$lib/services/backends/git/shared/publish-refusal';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { allEntries } from '$lib/services/contents';
import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
import {
  getBaseCollectionName,
  isCompanionCollectionName,
} from '$lib/services/contents/collection/companion-names';
import {
  getCollectionCompanions,
  getMainEntry,
} from '$lib/services/contents/collection/companions';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getCollectionFile, getCollectionFileLabel } from '$lib/services/contents/collection/files';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { prepareEntries } from '$lib/services/contents/file/process';
import { getOrCreateAsync } from '$lib/services/utils/cache';
import { matchArrayEntries } from '$lib/services/workflow/array-file-changes';
import { getFileCollections } from '$lib/services/workflow/change-set-stages';
import { getCompanionEntryLabel } from '$lib/services/workflow/companion-entries';
import { getAuthors } from '$lib/services/workflow/managed-values';
import { getWorkflowService } from '$lib/services/workflow/service';
import { getVersionChanges } from '$lib/services/workflow/undescribed-values';
import { classifyPath } from '$lib/services/workflow/verify';

/**
 * @import {
 * BaseEntryListItem,
 * Entry,
 * EntryFolderInfo,
 * InternalCollection,
 * InternalCollectionFile,
 * UnpublishedEntry,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 * @import { UndescribedChange } from '$lib/services/workflow/undescribed-values';
 */

/**
 * File as it was before the change set.
 * @typedef {object} BaseFile
 * @property {string} path Path it had.
 * @property {string | undefined} text Content, or `undefined` if there was no such file.
 */

/**
 * Maximum length of an entry’s name, as a title of any length would push the values out of view.
 */
const MAX_LABEL_LENGTH = 80;
/**
 * Texts of earlier files, which never change at a commit, keyed by commit and paths.
 * @type {Map<string, Promise<(string | undefined)[]>>}
 */
const baseTextCache = new Map();

/**
 * Read the entry files a change set adds or changes as they were where it branched off, so a change
 * made to the site since isn’t taken as one of the set.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {Promise<Map<string, BaseFile>>} Earlier files, keyed by their path in the set.
 * @throws {Error} When the set has been committed to since, isn’t listed in full, or can’t be read.
 */
const fetchBaseFiles = async (request) => {
  const { fetchFilesAtCommit, repository } = backend.current ?? {};

  if (!fetchFilesAtCommit) {
    throw new Error('The backend can’t read files at a commit.');
  }

  const workflow = getWorkflowService();
  const { headSHA, complete, files, mergeBaseSHA } = await workflow.fetchMergeState(request);

  if (headSHA !== request.headSHA) {
    throw createEntryChangedRefusal();
  }

  if (!complete) {
    throw new Error('The change set has too many files to be checked.');
  }

  const changed = files.filter(
    ({ path, status }) => status !== 'removed' && classifyPath(path)?.type === 'entry',
  );

  if (!changed.length) {
    return new Map();
  }

  const baseBranch = /** @type {string} */ (getBaseBranch(/** @type {any} */ (repository)));
  const baseSHA = mergeBaseSHA ?? (await workflow.fetchBranchHead(baseBranch));

  if (!baseSHA) {
    throw new Error('The commit the change set is based on is unknown.');
  }

  // A copied file can come with the path of the one it was copied from as well, but it’s a new file
  const basePaths = changed.map(({ path, previousPath, status }) =>
    status === 'renamed' ? /** @type {string} */ (previousPath) : path,
  );

  const texts = await getOrCreateAsync(baseTextCache, JSON.stringify([baseSHA, basePaths]), () =>
    fetchFilesAtCommit(baseSHA, basePaths),
  );

  return new Map(
    changed.map(({ path }, index) => [path, { path: basePaths[index], text: texts[index] }]),
  );
};

/**
 * Parse an earlier file.
 * @param {BaseFile} file File.
 * @param {EntryFolderInfo} folder Folder of the collection it belongs to.
 * @returns {Promise<Entry[]>} Entries in the file. Empty if there was no such file, or it couldn’t
 * be parsed, so that everything in the new version is taken as added.
 */
const parseBaseFile = async ({ path, text }, folder) => {
  if (text === undefined) {
    return [];
  }

  const file = /** @type {BaseEntryListItem} */ ({
    ...toFileListItem(path, { text }),
    type: 'entry',
    folder,
  });

  // Detached, as this isn’t the file a save starts from
  return (await prepareEntries([file], { detached: true })).entries;
};

/**
 * Put together an entry as it was before the change set, from the files the set changes as they
 * were, and the others as they are.
 * @param {Entry} entry Entry in the set, not one sharing its file with others.
 * @param {Map<string, BaseFile>} baseFiles Earlier files.
 * @param {EntryFolderInfo} folder Folder of the collection the entry belongs to.
 * @returns {Promise<Entry | undefined>} Earlier version, or `undefined` if the entry is new.
 */
const getBaseEntry = async (entry, baseFiles, folder) => {
  const changedFiles = getEntryPaths(entry).flatMap((path) => baseFiles.get(path) ?? []);

  const parsed = (
    await Promise.all(changedFiles.map((file) => parseBaseFile(file, folder)))
  ).flat();

  const locales = {
    ...Object.fromEntries(
      Object.entries(entry.locales).filter(([, { path }]) => !baseFiles.has(path)),
    ),
    ...Object.assign({}, ...parsed.map((version) => version.locales)),
  };

  // Only a translation has been added if none of the files was there
  const { slug, subPath } = parsed[0] ?? entry;

  return Object.keys(locales).length ? { ...entry, slug, subPath, locales } : undefined;
};

/**
 * Get the name of an entry to tell its values by: the label of its collection and its title, along
 * with the label of the companion file if it’s one. A collection file is named as configured, as a
 * title in it could make it pass for an entry.
 * @param {Entry} entry Entry.
 * @param {EntryFolderInfo} folder Folder of its collection, which can be that of a companion file.
 * @returns {string} Label.
 */
const getLabel = (entry, { collectionName, fileName }) => {
  const baseName = getBaseCollectionName(collectionName);

  if (!isCompanionCollectionName(collectionName)) {
    const collection = /** @type {InternalCollection} */ (getCollection(collectionName));

    if (fileName) {
      const file = /** @type {InternalCollectionFile} */ (getCollectionFile(collection, fileName));

      return `${getCollectionLabel(collection)} › ${getCollectionFileLabel(file)}`;
    }

    return truncateText(getCompanionEntryLabel({ collectionName, entry }), MAX_LABEL_LENGTH);
  }

  const main = getMainEntry(collectionName, entry);

  const companion = getCollectionCompanions(baseName).find(
    (item) => item.collectionName === collectionName,
  );

  // Without the main entry, the file is only known by its path
  return main && companion
    ? `${getLabel(main, { collectionName: baseName })} › ${companion.label}`
    : getEntryPaths(entry)[0];
};

/**
 * Work out the changes of the values not fully shown.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {Promise<UndescribedChange[]>} Changes.
 * @throws {Error} See {@link fetchBaseFiles}.
 */
const collectChanges = async (request) => {
  const baseFiles = await fetchBaseFiles(request);

  const authors = getAuthors(
    /** @type {UnpublishedEntry} */ ({ workflow: { pullRequest: request } }),
  );

  const entries = allEntries.current.filter((entry) =>
    getEntryPaths(entry).some((path) => baseFiles.has(path)),
  );

  /**
   * Get the changes of an entry.
   * @param {Entry} entry Entry in the set.
   * @param {EntryFolderInfo} folder Folder of the collection the entry belongs to.
   * @param {Entry | undefined} publishedEntry Earlier version.
   * @returns {UndescribedChange[]} Changes.
   */
  const getChanges = (entry, folder, publishedEntry) => {
    const { collectionName } = folder;

    // An entry its collection’s filter leaves out can’t be opened, and neither can a companion file
    // without its main entry, so none of it is shown
    const listed = isCompanionCollectionName(collectionName)
      ? !!getMainEntry(collectionName, entry)
      : matchesCollectionFilter(
          /** @type {InternalCollection} */ (getCollection(collectionName)),
          entry,
        );

    return getVersionChanges(
      { collectionName: listed ? collectionName : '', entry, publishedEntry, authors },
      getLabel(entry, folder),
    );
  };

  // An entry always has a collection
  const items = entries.map((entry) => {
    const [path] = getEntryPaths(entry);

    return { entry, path, folder: getFileCollections(path, entry)[0].folder };
  });

  const changes = await Promise.all([
    ...items
      .filter(({ entry }) => entry.arrayIndex === undefined)
      .map(async ({ entry, folder }) =>
        getChanges(entry, folder, await getBaseEntry(entry, baseFiles, folder)),
      ),
    // Entries stored in one file share its path, so those changed are told by their content
    ...[...baseFiles].map(async ([path, baseFile]) => {
      const [{ folder }] = getFileCollections(path, undefined);
      const collection = getCollection(folder.collectionName);

      if (collection?._type !== 'entry' || !collection._file.arrayFile) {
        return [];
      }

      const { changed, unmatched } = matchArrayEntries(
        items.filter((item) => item.path === path).map(({ entry }) => entry),
        await parseBaseFile(baseFile, folder),
      );

      const earlier = new Map(unmatched.map((entry) => [entry.arrayIndex, entry]));

      // One edited in place is compared with what it was. Any other is as good as new
      const edited = changed.flatMap((entry) => {
        const publishedEntry = earlier.get(entry.arrayIndex);

        earlier.delete(entry.arrayIndex);

        return getChanges(entry, folder, publishedEntry);
      });

      // The file is still there, so nothing else on the page tells what has been removed from it
      const removed = [...earlier.values()].flatMap((publishedEntry) =>
        getVersionChanges(
          { collectionName: '', entry: undefined, publishedEntry, authors },
          getLabel(publishedEntry, folder),
        ),
      );

      return [...edited, ...removed];
    }),
  ]);

  return changes.flat();
};

/**
 * Get the changes of the values not fully shown that approving or publishing a change set would
 * take along.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {Promise<{ changes: UndescribedChange[], failed: boolean }>} Changes, and whether they
 * couldn’t be worked out, which is reported to the user as well, as there may be some.
 */
export const getChangeSetValues = async (request) => {
  try {
    return { changes: await collectChanges(request), failed: false };
  } catch (/** @type {any} */ ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return { changes: [], failed: true };
  }
};
