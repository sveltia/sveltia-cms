import { getAssetBlob } from '$lib/services/assets/info';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { backend } from '$lib/services/backends';
import { changeSet } from '$lib/services/backends/branch-selection';
import { gitConfigFiles } from '$lib/services/backends/git/shared/config';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { fromRepoPath, isInRootDir, toRepoPath } from '$lib/services/backends/root-dir';
import { allEntries } from '$lib/services/contents';
import { getEntryFields } from '$lib/services/contents/collection/entries/field-holder';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getCollectionFilesByEntry } from '$lib/services/contents/collection/files';
import { formatEntryData } from '$lib/services/contents/draft/save/entry-file';
import { isSingleFileEntry } from '$lib/services/contents/draft/save/file-changes';
import { getPathInMovedFolder } from '$lib/services/contents/draft/save/moved-folders';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import { resolveFileConfig } from '$lib/services/contents/file/config';
import { getSavedFileConfig } from '$lib/services/contents/file/detected-formats';
import { fileStates } from '$lib/services/contents/file/state';
import { entryTemplateFiles } from '$lib/services/contents/templates';
import { getRepositoryDatabase, readCacheEntries } from '$lib/services/utils/database';
import { FILE_READ_CONCURRENCY, mapConcurrently } from '$lib/services/utils/scheduling';
import { getEntryAssetVersion } from '$lib/services/workflow/assets';

/**
 * @import { Asset, Entry, InternalLocaleCode, RepositoryFileInfo } from '$lib/types/private';
 * @import { FileListing } from '$lib/services/contents/editor/live-preview/file-listing';
 * @import { PreviewFile } from '$lib/services/contents/editor/live-preview/draft-data';
 */

/**
 * @typedef {object} SavedFile
 * @property {Entry[]} entries Entries stored in the file.
 * @property {InternalLocaleCode} locale Locale of the file.
 */

/**
 * @typedef {object} SavedText
 * @property {string} path File path.
 * @property {string | undefined} content Text of the file, or `undefined` if it exists but its text
 * can’t be worked out at the moment.
 */

/**
 * Check whether a path a renderer asks for is within the repository. The paths come from a script
 * that’s given file contents, so nothing that could reach elsewhere is read.
 * @param {unknown} path Path.
 * @returns {boolean} Result.
 */
export const isRepositoryPath = (path) =>
  typeof path === 'string' &&
  !/[\\\0]/.test(path) &&
  path.split('/').every((segment) => !['', '.', '..', '.git'].includes(segment.toLowerCase()));

/**
 * Get the path the CMS knows a file a renderer asks for by, which is relative to the `root_dir`
 * the CMS works in rather than the repository root.
 * @param {string} path Path from the repository root.
 * @returns {string | undefined} Path, or `undefined` if it isn’t one the CMS can read.
 */
const toCMSPath = (path) => {
  if (!isRepositoryPath(path)) {
    return undefined;
  }

  const cmsPath = fromRepoPath(path);

  return isInRootDir(cmsPath) ? cmsPath : undefined;
};

/**
 * Get the text of the files the backend has cached. Only a Git backend keeps a cache of the text,
 * which reflects the branch being worked on; a local repository is read from disk.
 * @returns {Promise<Map<string, RepositoryFileInfo>>} Records keyed by path.
 */
const getCachedFiles = async () =>
  backend.current?.isGit
    ? readCacheEntries(getRepositoryDatabase(backend.current.repository, 'file-cache'))
    : new Map();

/**
 * Format a saved entry the way a save would, for a file whose text isn’t at hand.
 * @param {Entry} entry Entry.
 * @param {InternalLocaleCode} locale Locale of the file.
 * @returns {Promise<string | undefined>} File content, or `undefined` if it can’t be worked out.
 */
export const serializeSavedEntry = async (entry, locale) => {
  const [collection] = getAssociatedCollections(entry);

  if (!collection) {
    return undefined;
  }

  const [collectionFile] = getCollectionFilesByEntry(collection, entry);
  const isIndexFile = isCollectionIndexFile(collection, entry);
  const config = collectionFile ?? collection;
  const _file = resolveFileConfig({ collection, collectionFile, isIndexFile });

  // The entries stored together in one file can’t be formatted one by one
  if (/** @type {any} */ (_file).arrayFile) {
    return undefined;
  }

  const state = fileStates.get(entry.locales[locale].path);

  try {
    return await formatEntryData({
      draft: {
        collection,
        collectionName: collection.name,
        collectionFile,
        fields: getEntryFields({ collection, collectionFile, isIndexFile }),
        isIndexFile,
      },
      config,
      // An existing file keeps the front matter format it was read in
      _file: getSavedFileConfig({ _file, format: state?.format }),
      entry,
      locale: isSingleFileEntry(config._i18n) ? undefined : locale,
      state,
    });
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return undefined;
  }
};

/**
 * Note a file that can’t be read, unless it simply doesn’t exist, as a failure would otherwise look
 * the same to the renderer.
 * @param {any} error Error.
 */
const logReadError = (error) => {
  // A local path can also lead to a directory
  const missing =
    error?.cause?.status === 404 || ['NotFoundError', 'TypeMismatchError'].includes(error?.name);

  if (!missing) {
    // eslint-disable-next-line no-console
    console.error(error);
  }
};

/**
 * Read the text of a file from the backend, if it can be.
 * @param {string} path File path.
 * @returns {Promise<string | undefined>} Text, or `undefined` if the file doesn’t exist or can’t be
 * read.
 */
const fetchText = async (path) => {
  try {
    // From the branch being worked on, like the cached files. With a change set, `fetchFileText()`
    // reads the base branch instead, so the file is read the way a binary file is
    if (backend.current?.isGit && changeSet.current) {
      const blob = await backend.current.fetchBlob?.(/** @type {Asset} */ ({ path }));

      return await blob?.text();
    }

    return await backend.current?.fetchFileText?.(path, { working: true });
  } catch (ex) {
    logReadError(ex);

    return undefined;
  }
};

/**
 * Get the entries in the stores, keyed by the files they’re stored in.
 * @returns {Map<string, SavedFile>} Entries keyed by file path.
 */
const getEntriesByPath = () => {
  /** @type {Map<string, SavedFile>} */
  const paths = new Map();

  allEntries.current.forEach((entry) => {
    Object.entries(entry.locales).forEach(([locale, { path }]) => {
      const file = paths.get(path);

      if (file) {
        // All the entries of an entry collection can be stored in one file
        file.entries.push(entry);
      } else {
        paths.set(path, { entries: [entry], locale });
      }
    });
  });

  return paths;
};

/**
 * Check whether a cached text is of the file as the entries in the stores have it. Not every change
 * to the stores is written to the cache right away, e.g. publishing an Editorial Workflow entry
 * isn’t, and the stores are updated before the cache after a fetch. The entries don’t keep the blob
 * SHA of their files, so the date of the commit they’re from is compared.
 * @param {RepositoryFileInfo} record Cache record.
 * @param {Entry[]} entries Entries stored in the file.
 * @returns {boolean} Result.
 */
const isCurrentText = ({ meta }, entries) => {
  const time = meta?.commitDate?.getTime();

  return time !== undefined && entries.every((entry) => entry.commitDate?.getTime() === time);
};

/**
 * Get the saved text of an entry file, never an outdated one: the cached text is used only if it’s
 * current, or else it’s worked out from the entry, or read from the backend.
 * @param {string} path File path.
 * @param {SavedFile} file Entries stored in the file.
 * @param {Map<string, RepositoryFileInfo>} cachedFiles Cached files.
 * @returns {Promise<string | undefined>} Text, or `undefined` if it can’t be worked out.
 */
const getEntryText = async (path, { entries, locale }, cachedFiles) => {
  const record = cachedFiles.get(path);

  if (record?.text !== undefined && isCurrentText(record, entries)) {
    return record.text;
  }

  // A local repository is read from disk, which is as current as it gets
  if (!backend.current?.isGit) {
    return (await fetchText(path)) ?? (await serializeSavedEntry(entries[0], locale));
  }

  return (await serializeSavedEntry(entries[0], locale)) ?? (await fetchText(path));
};

/**
 * Get the saved text of all the entry files the CMS manages.
 * @returns {Promise<SavedText[]>} Files. A file not listed, e.g. of a deleted entry, doesn’t exist.
 */
export const getSavedEntryFiles = async () => {
  const paths = getEntriesByPath();
  const cachedFiles = await getCachedFiles();

  return mapConcurrently(
    [...paths],
    async ([path, file]) => ({
      path: toRepoPath(path),
      content: await getEntryText(path, file, cachedFiles),
    }),
    { concurrency: FILE_READ_CONCURRENCY },
  );
};

/**
 * Get the assets as an entry has them: one committed to the branch of another Editorial Workflow
 * entry is left out, or given as the published version it shadows.
 * @param {Entry | undefined} entry Entry being previewed, published or not.
 * @returns {Map<string, Asset>} Assets keyed by path.
 */
const getEntryAssets = (entry) =>
  new Map(
    allAssets.current.flatMap((asset) => {
      const version = getEntryAssetVersion(asset, entry);

      return version ? [[asset.path, version]] : [];
    }),
  );

/**
 * Read an asset as text.
 * @param {Asset} asset Asset.
 * @returns {Promise<string | undefined>} Text, or `undefined` if it can’t be read.
 */
const readAssetText = async (asset) => {
  try {
    return await (await getAssetBlob(asset)).text();
  } catch (ex) {
    logReadError(ex);

    return undefined;
  }
};

/**
 * Get the text of the files a renderer asks for.
 * @param {string[]} paths File paths from the repository root.
 * @param {Entry} [entry] Entry being previewed, published or not.
 * @returns {Promise<PreviewFile[]>} Files, with `null` content for one that can’t be read.
 */
export const readRepositoryFiles = async (paths, entry) => {
  const entriesByPath = getEntriesByPath();
  const assets = getEntryAssets(entry);
  const cachedFiles = await getCachedFiles();

  return mapConcurrently(
    paths,
    async (path) => {
      const cmsPath = toCMSPath(path);

      if (cmsPath === undefined) {
        return { path, content: null };
      }

      const file = entriesByPath.get(cmsPath);
      const asset = assets.get(cmsPath);

      // A text file on the entry’s own branch is only there. Only the entry files can be checked
      // against the stores
      const content = file
        ? await getEntryText(cmsPath, file, cachedFiles)
        : asset?.workflow
          ? await readAssetText(asset)
          : (cachedFiles.get(cmsPath)?.text ?? (await fetchText(cmsPath)));

      return { path, content: content ?? null };
    },
    { concurrency: FILE_READ_CONCURRENCY },
  );
};

/**
 * Get what the file list is read from.
 * @returns {unknown[]} Values replaced when the list can have changed.
 */
export const getFileListState = () => [
  allEntries.current,
  allAssets.current,
  gitConfigFiles.current,
  assetMetadataFiles.current,
  entryTemplateFiles.current,
  // Files the CMS doesn’t manage can have changed, when every file has been listed
  repositoryHead.current,
];

/**
 * Get the paths of the files the stores have, apart from the entries’ and assets’ own.
 * @param {Asset[]} assets Assets.
 * @returns {string[]} Paths as the CMS has them.
 */
const getKnownPaths = (assets) => [
  ...allEntries.current.flatMap(({ locales }) => Object.values(locales).map(({ path }) => path)),
  ...[
    ...assets,
    ...gitConfigFiles.current,
    ...assetMetadataFiles.current,
    ...entryTemplateFiles.current,
  ].map(({ path }) => path),
];

/**
 * Get the paths of all the files the stores know, whichever entry’s they are.
 * @returns {Set<string>} Paths as the CMS has them.
 */
export const getStorePaths = () => new Set(getKnownPaths(allAssets.current));

/**
 * Get the paths of the files in the repository. The CMS only loads the files it manages, so without
 * a listing of every file, the list isn’t complete.
 * @param {Entry} [entry] Entry being previewed, published or not, which decides which Editorial
 * Workflow assets exist.
 * @param {FileListing} [listing] Every file in the repository, if it has been listed. What the
 * stores know can be newer.
 * @returns {{ paths: string[], complete: boolean, revision: string }} Sorted paths from the
 * repository root, and a value that changes when an asset is replaced at the same path, e.g. by an
 * Editorial Workflow entry’s own version of a published file, as the paths don’t tell.
 */
export const getRepositoryFileList = (entry, listing) => {
  const assets = [...getEntryAssets(entry).values()];
  const paths = new Set(getKnownPaths(assets).map((path) => toRepoPath(path)));

  if (listing) {
    // Deleted since the files were listed
    const current = getStorePaths();

    const deleted = new Set(
      [...listing.known].filter((path) => !current.has(path)).map((path) => toRepoPath(path)),
    );

    listing.paths.forEach((path) => {
      if (!deleted.has(path)) {
        paths.add(path);
      }
    });
  }

  return {
    paths: [...paths].sort(),
    complete: !!listing?.complete,
    revision: assets
      .map(({ path, sha }) => `${path} ${sha}`)
      .sort()
      .join('\n'),
  };
};

/**
 * Read the binary files a renderer asks for. A file the CMS doesn’t list as an asset, e.g. an image
 * only the site’s code uses, is read from the backend by its path. An asset on the branch of the
 * previewed Editorial Workflow entry is read from there, as the draft can refer to it.
 * @param {string[]} paths File paths from the repository root.
 * @param {Map<string, string>} [movedFolders] Folders the entry being previewed is leaving, keyed
 * by the old path. A file asked for in a new folder is still in the old one.
 * @param {Entry} [entry] Entry being previewed, published or not.
 * @returns {Promise<{ path: string, file: Blob | null }[]>} Files, with `null` for one that can’t
 * be read.
 */
export const readRepositoryAssets = async (paths, movedFolders = new Map(), entry = undefined) => {
  const assets = getEntryAssets(entry);

  return mapConcurrently(
    paths,
    async (path) => {
      const cmsPath = toCMSPath(path);

      if (cmsPath === undefined) {
        return { path, file: null };
      }

      const oldPath = [...movedFolders]
        .map(([oldFolder, newFolder]) =>
          // A file renamed on the way is listed by itself, before the folders
          newFolder === cmsPath ? oldFolder : getPathInMovedFolder(cmsPath, newFolder, oldFolder),
        )
        .find(Boolean);

      const asset = assets.get(cmsPath) ?? (oldPath ? assets.get(oldPath) : undefined);

      try {
        const file = asset
          ? await getAssetBlob(asset)
          : await backend.current?.fetchBlob?.(/** @type {Asset} */ ({ path: cmsPath }));

        return { path, file: file ?? null };
      } catch (ex) {
        logReadError(ex);

        return { path, file: null };
      }
    },
    { concurrency: FILE_READ_CONCURRENCY },
  );
};
