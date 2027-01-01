import { getPathInfo } from '@sveltia/utils/file';

import { backend } from '$lib/services/backends';
import { isArrayFileCollection } from '$lib/services/contents/collection/predicates';
import { getEarlierEntryPaths } from '$lib/services/contents/entry/earlier-paths';
import { getEntryPaths, getPublishedPaths } from '$lib/services/contents/entry/paths';
import { getEntrySummaryFromContent } from '$lib/services/contents/entry/summary';
import { adoptIntegerSources } from '$lib/services/contents/file/integers';
import { prepareEntries } from '$lib/services/contents/file/process';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';

/**
 * @import {
 * BaseEntryListItem,
 * Entry,
 * InternalCollection,
 * InternalEntryCollection,
 * } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * An entry as it was at a commit.
 * @typedef {object} Revision
 * @property {Entry} [entry] Entry parsed from the files it had then. Missing if the files were gone
 * at the commit, as with the commit that deleted the entry, or couldn’t be parsed, or if the file
 * of a single-file collection didn’t hold the entry.
 * @property {Record<string, string>} files Text of the entry’s files at the commit, keyed by path.
 * Shown as is when the files can’t be parsed, e.g. after the collection’s file format was changed.
 * @property {boolean} deleted Whether the entry didn’t exist at the commit.
 * @property {boolean} unparsable Whether the files couldn’t be parsed as an entry.
 * @property {boolean} [unsaved] Whether it’s the unsaved draft rather than a commit. See
 * {@link createDraftRevision}.
 */

/**
 * Revisions fetched so far, keyed by commit SHA and entry ID. A file at a given commit never
 * changes, so they are kept for the session.
 * @type {Map<string, Promise<Revision>>}
 */
const revisionCache = new Map();

/**
 * Clear {@link revisionCache}. Used in tests.
 */
export const _resetRevisionCache = () => {
  revisionCache.clear();
};

/**
 * List the sets of file paths the entry may have had at a commit.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry as it is now.
 * @param {InternalCollection} args.collection Collection of the entry.
 * @param {Field[]} [args.fields] Field list of the entry.
 * @returns {{ own: string[][], earlier: string[][] }} The entry’s current paths and, for a draft
 * that renamed it, the ones still published, followed by those it had before it was renamed outside
 * the CMS.
 */
export const getCandidatePathSets = ({ entry, collection, fields }) => {
  const publishedPaths = getPublishedPaths(entry);

  return {
    own: [getEntryPaths(entry), ...(publishedPaths.length ? [publishedPaths] : [])],
    earlier: getEarlierEntryPaths({ collection, fields, entry }).map(({ paths }) => paths),
  };
};

/**
 * Create an entry file list item for a file of the given collection.
 * @param {object} args Arguments.
 * @param {string} args.path File path.
 * @param {string} args.text File content.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.fallbackPath Current path of the entry, whose folder is taken if the given
 * path is in none of the collection’s folders.
 * @returns {BaseEntryListItem | undefined} File list item, or `undefined` if no folder is found.
 */
const toEntryFile = ({ path, text, collectionName, fallbackPath }) => {
  /**
   * Find the collection’s folder for the given path.
   * @param {string} _path Path.
   * @returns {BaseEntryListItem['folder'] | undefined} Folder.
   */
  const findFolder = (_path) =>
    getEntryFoldersByPath(_path).find((folder) => folder.collectionName === collectionName);

  const folder = findFolder(path) ?? findFolder(fallbackPath);

  return folder
    ? { type: 'entry', path, name: getPathInfo(path).basename, sha: '', size: 0, text, folder }
    : undefined;
};

/**
 * Find an entry of a single-file collection among the entries its file held at a commit. An item
 * has nothing but its position to tell it by, which changes as others are added, removed or
 * reordered, so it’s found by the value of the identifier field.
 * @param {object} args Arguments.
 * @param {Entry[]} args.entries Entries in the file at the commit.
 * @param {Entry} args.entry Entry as it is now.
 * @param {InternalEntryCollection} args.collection Collection of the entry.
 * @returns {Entry | undefined} Entry, or `undefined` unless exactly one has the same identifier, as
 * restoring the content of another entry is worse than restoring nothing.
 */
const findArrayFileEntry = ({ entries, entry, collection }) => {
  const {
    identifier_field: identifierField,
    _i18n: { defaultLocale },
  } = collection;

  /**
   * Get the value identifying an entry.
   * @param {Entry} item Entry.
   * @returns {string} Value, or an empty string if there is none.
   */
  const getIdentifier = ({ locales }) =>
    getEntrySummaryFromContent(locales[defaultLocale]?.content ?? {}, {
      identifierField,
      useBody: false,
    });

  const identifier = getIdentifier(entry);

  const matches = identifier
    ? entries.filter((candidate) => getIdentifier(candidate) === identifier)
    : [];

  return matches.length === 1 ? matches[0] : undefined;
};

/**
 * Merge the entries parsed from the files of an entry. Localized files with names of their own are
 * linked by their canonical slug, so they’re parsed as separate entries at a commit made before
 * they had it.
 * @param {Entry[]} entries Entries.
 * @returns {Entry | undefined} Entry with the locales of all of them, or `undefined` if there are
 * none.
 */
const mergeEntries = ([first, ...others]) =>
  others.length
    ? { ...first, locales: Object.assign({}, ...others.map((e) => e.locales), first.locales) }
    : first;

/**
 * Read an entry as it was at the given commit. The files are looked for at the entry’s current
 * paths, then at the paths it had before it was renamed outside the CMS, as its history includes
 * the commits made to those.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry as it is now.
 * @param {InternalCollection} args.collection Collection of the entry.
 * @param {Field[]} [args.fields] Field list of the entry.
 * @param {string} args.sha Commit SHA.
 * @param {string} [args.branch] Workflow branch the commit is on, for an unpublished one.
 * @returns {Promise<Revision>} Revision.
 * @throws {Error} When the backend can’t read files at a commit, or the files can’t be fetched.
 */
export const fetchRevision = ({ entry, collection, fields, sha, branch }) => {
  const cacheKey = `${sha}:${entry.id}`;
  const cached = revisionCache.get(cacheKey);

  if (cached) {
    return cached;
  }

  const promise = (async () => {
    const fetchFilesAtCommit = backend.current?.fetchFilesAtCommit;

    if (!fetchFilesAtCommit) {
      throw new Error('The backend can’t read files at a commit.');
    }

    const { own, earlier } = getCandidatePathSets({ entry, collection, fields });
    const paths = [...new Set([...own, ...earlier].flat())];
    const texts = await fetchFilesAtCommit(sha, paths, ...(branch ? [{ branch }] : []));

    /** @type {Record<string, string>} */
    const found = Object.fromEntries(
      paths.flatMap((path, index) => {
        const text = texts[index];

        return text === undefined ? [] : [[path, text]];
      }),
    );

    /**
     * Count the files of a path set found at the commit.
     * @param {string[]} set Paths.
     * @returns {number} Count.
     */
    const countFound = (set) => set.filter((path) => path in found).length;
    // A draft can rename or remove only some of its files, so of its current paths and those it had
    // before, the set with more files then is taken, or the current one on a tie
    const ownByCount = own.toSorted((a, b) => countFound(b) - countFound(a));
    // The first set of paths that had a file then: an own one unless renamed outside the CMS
    const pathSet = [...ownByCount, ...earlier].find((set) => countFound(set));

    if (!pathSet) {
      return { files: {}, deleted: true, unparsable: false };
    }

    const files = Object.fromEntries(
      pathSet.filter((path) => path in found).map((path) => [path, found[path]]),
    );

    const [fallbackPath] = getEntryPaths(entry);

    const entryFiles = Object.entries(files)
      .map(([path, text]) =>
        toEntryFile({ path, text, collectionName: collection.name, fallbackPath }),
      )
      .filter((file) => !!file);

    // Detached, as these aren’t the files a save starts from. The revision can be restored, though,
    // so a save has to be able to write its integers
    const integerSources = new Map();

    const { entries, errors } = entryFiles.length
      ? await prepareEntries(entryFiles, { detached: true, integerSources })
      : { entries: [], errors: [new Error('The entry folder could not be found.')] };

    adoptIntegerSources(integerSources);

    const isArrayFile = isArrayFileCollection(collection);

    const revisionEntry = isArrayFile
      ? findArrayFileEntry({
          entries,
          entry,
          collection: /** @type {InternalEntryCollection} */ (collection),
        })
      : mergeEntries(entries);

    // The file of a single-file collection can be there without the entry, which is then missing
    const missing = isArrayFile && !revisionEntry && !errors.length;

    return {
      entry: revisionEntry,
      files: missing ? {} : files,
      deleted: missing,
      unparsable: !revisionEntry && !missing,
    };
  })();

  revisionCache.set(cacheKey, promise);

  // A failure isn’t remembered, so the revision can be fetched again
  promise.catch(() => {
    revisionCache.delete(cacheKey);
  });

  return promise;
};
