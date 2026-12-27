import { allEntryFolders } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import {
  isCompanionCollectionName,
  parseCompanionCollectionName,
} from '$lib/services/contents/collection/companion-names';
import { isCollectionIndexFilePath } from '$lib/services/contents/collection/entries/index-file';
import { getOrCreate, memoizeOnSource } from '$lib/services/utils/cache';

/**
 * @import { EntryFolderInfo, InternalEntryCollection } from '$lib/types/private';
 */

/**
 * Index of `allEntryFolders` for {@link getEntryFoldersByPath} to avoid rescanning it on every
 * call, rebuilt when the store is replaced.
 * `fileMap`: maps each locale-specific file path to the matching `EntryFolderInfo` objects
 * (file/singleton collections). Provides O(1) lookup instead of O(n×m) linear scan.
 * `regexFolders`: entry collections that use `fullPathRegEx`; regex is pre-fetched once.
 * @type {() => {
 * fileMap: Map<string, EntryFolderInfo[]>,
 * regexFolders: Array<[EntryFolderInfo, RegExp | undefined]>,
 * }}
 */
const getEntryFolderCache = memoizeOnSource(
  () => allEntryFolders.current,
  (_allEntryFolders) => {
    /** @type {Map<string, EntryFolderInfo[]>} */
    const fileMap = new Map();
    /** @type {Array<[EntryFolderInfo, RegExp | undefined]>} */
    const regexFolders = [];

    _allEntryFolders.forEach((folder) => {
      if (folder.filePathMap) {
        // Pre-index every locale-specific path so lookups are O(1).
        // Deduplicate paths first: multiple locales can share the same physical file path, and
        // we only want the folder to appear once per path in the results.
        [...new Set(Object.values(folder.filePathMap))].forEach((filePath) => {
          getOrCreate(fileMap, filePath, () => []).push(folder);
        });
      } else {
        // Pre-fetch the regex so we avoid calling getCollection() per path per call
        regexFolders.push([
          folder,
          /** @type {InternalEntryCollection} */ (getCollection(folder.collectionName))?._file
            ?.fullPathRegEx,
        ]);
      }
    });

    return { fileMap, regexFolders };
  },
);

/**
 * Apply the precedence of companion files to the entry collection folders matching a path: a file
 * that is a companion file of an entry is not a main file of that collection, or of another one
 * sharing the folder, even though the path matches. The collection’s index file is never a
 * companion file. If several companion files of a collection match, the one with the longest fixed
 * part of the path wins.
 * @param {string} path Entry path.
 * @param {EntryFolderInfo[]} folders Matching folders.
 * @returns {EntryFolderInfo[]} Folders.
 */
const preferCompanionFolders = (path, folders) => {
  if (!folders.some(({ collectionName }) => isCompanionCollectionName(collectionName))) {
    return folders;
  }

  /** @type {Map<string, { folder: EntryFolderInfo, specificity: number }>} */
  const winners = new Map();

  folders.forEach((folder) => {
    const names = parseCompanionCollectionName(folder.collectionName);

    if (!names) {
      return;
    }

    const parent = /** @type {InternalEntryCollection} */ (getCollection(names.parentName));

    if (isCollectionIndexFilePath(parent, path)) {
      return;
    }

    const { _file } = /** @type {InternalEntryCollection} */ (getCollection(folder.collectionName));
    const specificity = String(_file.subPath).replaceAll('{{slug}}', '').length;
    const current = winners.get(names.parentName);

    if (!current || specificity > current.specificity) {
      winners.set(names.parentName, { folder, specificity });
    }
  });

  const companions = new Set([...winners.values()].map(({ folder }) => folder));
  const claimedPaths = new Set([...companions].map(({ folderPath }) => folderPath));

  return folders.filter((folder) =>
    isCompanionCollectionName(folder.collectionName)
      ? companions.has(folder)
      : !claimedPaths.has(folder.folderPath),
  );
};

/**
 * Get collection entry folders that match the given path.
 * @param {string} path Entry path.
 * @returns {EntryFolderInfo[]} Entry folders. Sometimes it’s hard to find the right folder because
 * multiple collections can have the same folder or partially overlapping folder paths, but the
 * first one is most likely what you need. The ones declaring the exact path, if any, are returned
 * alone.
 */
export const getEntryFoldersByPath = (path) => {
  const { fileMap, regexFolders } = getEntryFolderCache();
  const fileFolders = fileMap.get(path);

  // A file/singleton collection declares the exact path, so it claims the file over an entry
  // collection, whose folder may happen to contain the same file. This notably applies to Hugo’s
  // special index file: `content/blog/_index.md` can be declared as a file collection item while
  // `content/blog` is also an entry collection’s folder. The entry collection doesn’t list the file
  // then, or it could be edited with the wrong fields or deleted from there
  if (fileFolders) {
    return fileFolders;
  }

  // Deeper folder paths are more specific, so sort them in descending order
  const matches = regexFolders
    .filter(([, regex]) => regex?.test(path))
    .map(([folder]) => folder)
    .sort((a, b) => (b.folderPath ?? '').localeCompare(a.folderPath ?? ''));

  return preferCompanionFolders(path, matches);
};
