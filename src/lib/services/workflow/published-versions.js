/**
 * Read earlier published versions of an entry, along with what a save would remember about their
 * files, so the CMS’s rewrite of a version can be reproduced byte for byte.
 */

import { backend } from '$lib/services/backends';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { createFileList } from '$lib/services/backends/process';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import { parseEntryFile } from '$lib/services/contents/file/parse';
import { prepareEntries } from '$lib/services/contents/file/process';
import { fileStates } from '$lib/services/contents/file/state';

/**
 * @import { Entry, FileState } from '$lib/types/private';
 */

/**
 * Published version of an entry.
 * @typedef {object} EntryVersion
 * @property {Entry} entry Entry as it was, with the ID it has now.
 * @property {Map<string, string>} texts Text of each of its files, keyed by path.
 * @property {Map<string, FileState>} fileStates What a save would remember about the files, keyed
 * by path.
 * @property {(collectionName: string) => Entry[]} getEntries Function listing the version as the
 * only entry of the collections it’s in.
 */

/**
 * Number of commits to look into for a version published since the pull request was opened.
 */
const MAX_VERSION_COMMITS = 20;

/**
 * Read files of the configured branch as they were at a commit.
 * @param {string} sha Commit SHA.
 * @param {string[]} paths File paths.
 * @returns {Promise<Map<string, string>>} Text of each file that existed, keyed by path.
 * @throws {Error} When the backend can’t read files at a commit.
 */
const fetchTexts = async (sha, paths) => {
  if (!backend.current?.fetchFilesAtCommit) {
    throw new Error('The backend can’t read files at a commit.');
  }

  const texts = await backend.current.fetchFilesAtCommit(sha, paths);

  return new Map(
    paths.flatMap((path, index) => (texts[index] === undefined ? [] : [[path, texts[index]]])),
  );
};

/**
 * Check whether two versions have the same files.
 * @param {Map<string, string>} a Text of each file, keyed by path.
 * @param {Map<string, string>} b Another version.
 * @returns {boolean} Result.
 */
const isSameVersion = (a, b) =>
  a.size === b.size && [...a].every(([path, text]) => b.get(path) === text);

/**
 * Parse a version of an entry, without changing anything remembered about its files.
 * @param {Map<string, string>} texts Text of each file, keyed by path.
 * @param {string} id ID to give the entry.
 * @returns {Promise<EntryVersion | undefined>} Version, or `undefined` if the files don’t hold
 * exactly one entry with files of its own.
 */
export const parseVersion = async (texts, id) => {
  const { entryFiles } = createFileList(
    [...texts].map(([path, text]) => toFileListItem(path, { text })),
  );

  const { entries, errors } = await prepareEntries(entryFiles, { detached: true });
  const [entry] = entries;

  // An entry sharing its file with others can’t be written on its own
  if (entries.length !== 1 || errors.length || entry.arrayIndex !== undefined) {
    return undefined;
  }

  /** @type {Map<string, FileState>} */
  const states = new Map();

  await Promise.all(
    entryFiles.map(async (file) => {
      const statePath = `${crypto.randomUUID()}:${file.path}`;

      await parseEntryFile(file, { detached: true, statePath });
      states.set(file.path, /** @type {FileState} */ (fileStates.get(statePath)));
      fileStates.delete(statePath);
    }),
  );

  const version = { ...entry, id };

  const collectionNames = new Set(
    getAssociatedCollections(version)
      .filter((collection) => matchesCollectionFilter(collection, version))
      .map(({ name }) => name),
  );

  return {
    entry: version,
    texts,
    fileStates: states,
    /**
     * List the entries in a collection.
     * @param {string} name Collection name.
     * @returns {Entry[]} Entries.
     */
    getEntries: (name) => (collectionNames.has(name) ? [version] : []),
  };
};

/**
 * Read files as they’re published now.
 * @param {string[]} paths File paths.
 * @returns {Promise<Map<string, string>>} Text of each file that exists, keyed by path.
 * @throws {Error} When the head of the configured branch can’t be read.
 */
export const fetchPublishedTexts = async (paths) => {
  const sha = await backend.current?.fetchBranchHeadSHA?.();

  if (!sha) {
    throw new Error('The head of the configured branch is unknown.');
  }

  return fetchTexts(sha, paths);
};

/**
 * Go through the versions of files a pull request can have been saved from: the one at its merge
 * base, then those in the history of the configured branch, the latest first, until the files are
 * the way they were at the merge base. Only the first one is certain to have been published: the
 * history includes the commits of the branches merged since, which can be anyone’s, and their dates
 * can be made up. So any other version only tells that a file is safe to replace, as its text is
 * kept in the history anyway, and never that it’s safe to merge.
 * @param {string} mergeBaseSHA Merge base of the pull request.
 * @param {string[]} paths File paths.
 * @yields {{ texts: Map<string, string>, isMergeBase: boolean }} Text of each file, and whether the
 * version is the one at the merge base.
 */
export const iterateVersions = async function* iterateVersions(mergeBaseSHA, paths) {
  const baseTexts = await fetchTexts(mergeBaseSHA, paths);

  yield { texts: baseTexts, isMergeBase: true };

  const commits = (await backend.current?.fetchFileCommits?.(paths)) ?? [];

  // eslint-disable-next-line no-restricted-syntax
  for (const { sha } of commits.slice(0, MAX_VERSION_COMMITS)) {
    // One after the other, as the version is most likely among the first
    // eslint-disable-next-line no-await-in-loop
    const texts = await fetchTexts(sha, paths);

    if (isSameVersion(texts, baseTexts)) {
      return;
    }

    yield { texts, isMergeBase: false };
  }
};
