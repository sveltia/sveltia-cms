/*
 * Content of the entry files in a change set that the CMS doesn’t show. The review page lists the
 * entries a set changes by title, and a reviewer opens them in the editor, so what the editor
 * leaves out would be published without having been seen. The same checks apply as for the pull
 * request of an entry, except that the files have to be read first: the contents of a pull request
 * aren’t loaded while a set is open.
 */

import equal from 'fast-deep-equal';

import { backend } from '$lib/services/backends';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { allEntries } from '$lib/services/contents';
import { resolveCollectionAndFile } from '$lib/services/contents/collection/files';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { parseDetachedFile } from '$lib/services/contents/file/parse';
import { getOrCreateAsync } from '$lib/services/utils/cache';
import { getFileCollections } from '$lib/services/workflow/change-set-stages';
import { hasHiddenText, leavesOutContent } from '$lib/services/workflow/hidden-text';
import { hasUnshownContent, hasUnshownItem } from '$lib/services/workflow/unshown-content';
import { classifyPath } from '$lib/services/workflow/verify';

/**
 * @import {
 * BaseEntryListItem,
 * Entry,
 * InternalEntryCollection,
 * WorkflowMergeState,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

/**
 * Parse the items of a file holding all the entries of an entry collection.
 * @param {BaseEntryListItem} file Entry file.
 * @returns {Promise<any[] | undefined>} Items, or `undefined` if the file isn’t a list of them.
 */
const parseItems = async (file) => {
  try {
    const { content } = await parseDetachedFile(file);

    return Array.isArray(content) ? content : undefined;
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return undefined;
  }
};

/**
 * Check whether a file holding all the entries of an entry collection has an item the CMS doesn’t
 * show in full. A save keeps the items that make no entry, so those the base branch already has are
 * let through, each one of which accounts for only one item.
 * @param {BaseEntryListItem} file Entry file.
 * @param {InternalEntryCollection} collection Collection.
 * @returns {Promise<boolean>} Result.
 * @throws {Error} When the file can’t be read from the base branch.
 */
const hasUnshownArrayItem = async (file, collection) => {
  const { path } = file;
  const items = await parseItems(file);

  if (!items) {
    return true;
  }

  const unshownItems = items.filter(
    (item) => hasUnshownItem({ collection, path, items: [item] }) || leavesOutContent(file, item),
  );

  if (!unshownItems.length) {
    return false;
  }

  // With a change set open, the branch being worked on is taken to be its base branch
  const baseText = await backend.current?.fetchFileText?.(path, { working: true });
  const baseItems = baseText ? ((await parseItems({ ...file, text: baseText })) ?? []) : [];

  return unshownItems.some((item) => {
    const index = baseItems.findIndex((baseItem) => equal(baseItem, item));

    if (index === -1) {
      return true;
    }

    baseItems.splice(index, 1);

    return false;
  });
};

/**
 * Check whether the CMS doesn’t show all of the given entry file.
 * @param {string} path File path.
 * @param {string | undefined} text File content. `undefined` if it isn’t text.
 * @param {Entry | undefined} entry Entry the file is part of, as loaded from the branch of the set.
 * @returns {Promise<boolean>} Result.
 */
const isUnshown = async (path, text, entry) => {
  if (text === undefined) {
    return true;
  }

  // Nothing to show, and no entry is made of it
  if (!text.trim()) {
    return false;
  }

  // An entry file always has a collection
  const [{ folder }] = getFileCollections(path, entry);
  const file = /** @type {BaseEntryListItem} */ ({ ...toFileListItem(path, { text }), folder });
  const resolved = resolveCollectionAndFile(folder.collectionName, folder.fileName);
  const { collection } = /** @type {NonNullable<typeof resolved>} */ (resolved);

  if (!folder.fileName && collection._type === 'entry' && collection._file.arrayFile) {
    return hasUnshownArrayItem(file, collection);
  }

  // A file that makes no entry, e.g. as it can’t be parsed, is only listed by its name
  return !entry || (await hasHiddenText(file)) || hasUnshownContent({ path, text, folder });
};

/**
 * Files of change sets, keyed by branch, commit and paths. A set is checked more than once on the
 * way to being published, a file never changes at a commit, and some backends read each one with a
 * request of its own.
 * @type {Map<string, Promise<(string | undefined)[]>>}
 */
const fileCache = new Map();

/**
 * Find the entry files a change set adds or changes that the CMS doesn’t show in full. They’re read
 * at the commit the set is merged at.
 * @param {WorkflowPullRequest} request Pull request, whose head has been checked against the state.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @returns {Promise<string[]>} Paths.
 * @throws {Error} When the files can’t be read.
 */
export const findUnshownFilePaths = async ({ branch, headSHA }, { files }) => {
  const paths = files
    .filter(({ path, status }) => status !== 'removed' && classifyPath(path)?.type === 'entry')
    .map(({ path }) => path);

  if (!paths.length) {
    return [];
  }

  const fetchFilesAtCommit = backend.current?.fetchFilesAtCommit;

  if (!fetchFilesAtCommit) {
    throw new Error('The backend can’t read files at a commit.');
  }

  const texts = await getOrCreateAsync(fileCache, JSON.stringify([branch, headSHA, paths]), () =>
    // The head is known once checked against the state
    fetchFilesAtCommit(/** @type {string} */ (headSHA), paths, { branch }),
  );

  const entryMap = new Map(
    allEntries.current.flatMap((entry) => getEntryPaths(entry).map((path) => [path, entry])),
  );

  const results = await Promise.all(
    paths.map((path, index) => isUnshown(path, texts[index], entryMap.get(path))),
  );

  return paths.filter((_path, index) => results[index]);
};
