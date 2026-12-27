import { getAssetKind } from '$lib/services/assets/kinds';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { gitConfigFiles } from '$lib/services/backends/git/shared/config';
import { reconcileAssets, reconcileEntries } from '$lib/services/backends/git/shared/reconcile';
import { mergeEntries, planEntryReparse } from '$lib/services/backends/git/shared/reparse';
import { allEntries, dataLoaded, entryParseErrors } from '$lib/services/contents';
import { mergeLocalizedCompanionEntries } from '$lib/services/contents/collection/companion-merge';
import { prepareEntries } from '$lib/services/contents/file/process';
import { entryTemplateFiles } from '$lib/services/contents/templates';

/**
 * @import {
 * Asset,
 * BaseAssetListItem,
 * BaseAssetMetadataListItem,
 * BaseConfigListItem,
 * BaseEntryListItem,
 * BaseEntryTemplateListItem,
 * BaseFileList,
 * BaseFileListItem,
 * Entry,
 * RepositoryContentsMap,
 * RepositoryFileMetadata,
 * } from '$lib/types/private';
 * @import { RepositoryMetadataMap } from '$lib/services/backends/git/shared/fetch';
 * @import { ParsedFileMap } from '$lib/services/contents/file/process';
 */

/**
 * Complete file info with the size, text content and commit metadata fetched for the file.
 * @param {object} args Arguments.
 * @param {BaseFileListItem} args.fileInfo File info.
 * @param {RepositoryContentsMap} args.fetchedFileMap Map of fetched file metadata and content.
 * @returns {BaseFileListItem} Completed file info.
 */
export const parseFileInfo = ({ fileInfo, fetchedFileMap }) => {
  // The file list only has what the backend lists, plus what was restored from the cache. The
  // rest comes from `fetchFileContents`: some backends only provide the `size` there, and it’s
  // where the `text` of an uncached file comes from, as well as its `meta` unless the metadata is
  // fetched in a separate pass, which fills it in later with `applyFileMetadata`
  const { meta, size, text } = fetchedFileMap[fileInfo.path] ?? {};

  return {
    ...fileInfo,
    size: fileInfo.size ?? size,
    text: fileInfo.text ?? text,
    meta: fileInfo.meta ?? meta,
  };
};

/**
 * Parse a single asset file to create a complete, serialized asset.
 * @param {BaseAssetListItem} fileInfo Asset file info.
 * @returns {Asset} Parsed asset.
 */
export const parseAssetFileInfo = (fileInfo) => {
  const { name, meta = {}, ...rest } = fileInfo;
  const kind = getAssetKind(name);

  return { ...rest, ...meta, name, kind };
};

/**
 * List the paths of the files an entry or asset is made of.
 * @param {Entry | Asset} item Entry or asset.
 * @returns {string[]} Paths.
 */
const getFilePaths = (item) =>
  'locales' in item ? Object.values(item.locales).map(({ path }) => path) : [item.path];

/**
 * Update the stores with the latest entries, assets, config files, and errors. On a fetch made
 * after the initial load, the entries and assets already in the stores are carried over wherever
 * their files haven’t changed, so the rest of the app doesn’t lose track of them.
 * @param {object} args Arguments.
 * @param {Entry[]} args.entries List of entry files.
 * @param {Asset[]} args.assets List of asset files.
 * @param {BaseConfigListItem[]} args.configFiles List of Git config files.
 * @param {BaseAssetMetadataListItem[]} [args.metadataFiles] List of asset metadata files.
 * @param {BaseEntryTemplateListItem[]} [args.templateFiles] List of entry template files.
 * @param {Error[]} [args.errors] List of errors encountered while parsing entries.
 * @param {Set<string>} [args.changedPaths] Paths of the files whose content differs from what was
 * fetched last time. Every file counts as changed if omitted.
 */
export const updateStores = ({
  entries,
  assets,
  configFiles,
  metadataFiles = [],
  templateFiles = [],
  errors = [],
  changedPaths,
}) => {
  const changed = changedPaths ?? new Set([...entries, ...assets].flatMap(getFilePaths));

  allEntries.current = reconcileEntries({
    entries,
    previous: allEntries.current,
    changedPaths: changed,
  });
  allAssets.current = reconcileAssets({
    assets,
    previous: allAssets.current,
    changedPaths: changed,
  });
  gitConfigFiles.current = configFiles;
  assetMetadataFiles.current = metadataFiles;
  entryTemplateFiles.current = templateFiles;
  entryParseErrors.current = errors;
  dataLoaded.current = true;
};

/**
 * Complete an entry or asset with the looked-up commit metadata, if it adds anything. One that
 * already has both an author and a date — e.g. one saved while the metadata was on its way, whose
 * commit is newer than the one looked up — is left alone. So is one with a date if no author has
 * been found either, or it would be replaced on every fetch.
 * @template {Entry | Asset} T
 * @param {T} item Entry or asset.
 * @param {RepositoryFileMetadata | undefined} meta Looked-up commit metadata, if any.
 * @returns {T} Completed copy, or the given object if there’s nothing to add.
 */
const completeItem = (item, meta) =>
  meta && (!item.commitDate || (!item.commitAuthor && !!meta.commitAuthor))
    ? { ...item, ...meta }
    : item;

/**
 * Complete an asset with the looked-up commit metadata, which is that of the published file. An
 * Editorial Workflow draft shadowing the file keeps its own, and the published version kept aside
 * is completed instead.
 * @param {Asset} asset Asset.
 * @param {RepositoryFileMetadata | undefined} meta Looked-up commit metadata, if any.
 * @returns {Asset} Completed copy, or the given object if there’s nothing to add.
 */
const completeAsset = (asset, meta) => {
  if (!asset.workflow) {
    return completeItem(asset, meta);
  }

  const { replacedAsset } = asset.workflow;
  const completed = replacedAsset && completeItem(replacedAsset, meta);

  return completed === replacedAsset
    ? asset
    : { ...asset, workflow: { ...asset.workflow, replacedAsset: completed } };
};

/**
 * Fill in the commit metadata that was left out of the first fetch, once it has arrived. The
 * stores are only replaced if something actually changed.
 * @param {object} args Arguments.
 * @param {RepositoryContentsMap} args.fetchedFileMap Map of fetched file data, updated in place so
 * the metadata is cached along with the text.
 * @param {RepositoryMetadataMap} args.metadataMap Commit metadata of the fetched files.
 */
export const applyFileMetadata = ({ fetchedFileMap, metadataMap }) => {
  Object.entries(metadataMap).forEach(([path, meta]) => {
    if (fetchedFileMap[path]) {
      fetchedFileMap[path].meta = meta;
    }
  });

  const previousEntries = allEntries.current;
  const previousAssets = allAssets.current;

  // An entry takes its metadata from whichever of its files is known, as when it was parsed
  const entries = previousEntries.map((entry) =>
    completeItem(
      entry,
      Object.values(entry.locales)
        .map(({ path }) => metadataMap[path])
        .find(Boolean),
    ),
  );

  const assets = previousAssets.map((asset) => completeAsset(asset, metadataMap[asset.path]));

  if (entries.some((entry, index) => entry !== previousEntries[index])) {
    allEntries.current = entries;
  }

  if (assets.some((asset, index) => asset !== previousAssets[index])) {
    allAssets.current = assets;
  }
};

/**
 * Parse the entry files into entries. On a fetch made after the initial load, only the files that
 * have changed are parsed, and the entries already in the store are kept for the rest.
 * @param {object} args Arguments.
 * @param {BaseEntryListItem[]} args.entryFiles Entry files, completed with their text.
 * @param {Set<string>} [args.changedPaths] Paths of the files whose content differs from what was
 * fetched last time. Every file is parsed if omitted.
 * @param {ParsedFileMap} [args.parsedFileMap] Map to add the content parsed from each file to, so
 * it can be cached.
 * @returns {Promise<{ entries: Entry[], errors: Error[] }>} Parsed entries, and errors encountered
 * while parsing them.
 */
const parseEntryFiles = async ({ entryFiles, changedPaths, parsedFileMap }) => {
  const previous = allEntries.current;

  if (!changedPaths || !previous.length) {
    return prepareEntries(entryFiles, { parsedFileMap });
  }

  const { reusedEntries, dirtyFiles } = planEntryReparse({ entryFiles, previous, changedPaths });
  const { entries: parsedEntries, errors } = await prepareEntries(dirtyFiles, { parsedFileMap });

  return {
    // The main entry that tells which localized files of a companion belong together may be one of
    // those kept from before
    entries: mergeLocalizedCompanionEntries(
      mergeEntries({ entryFiles, reusedEntries, parsedEntries }),
    ),
    errors,
  };
};

/**
 * Parse the entry, asset and config files in the file list.
 * @param {object} args Arguments.
 * @param {BaseFileList} args.fileList Repository’s file list.
 * @param {RepositoryContentsMap} args.fetchedFileMap Map of fetched file metadata and content.
 * @param {Set<string>} [args.changedPaths] Paths of the files whose content differs from what was
 * fetched last time, given to parse only those entry files again. Every file is parsed if omitted.
 * @param {ParsedFileMap} [args.parsedFileMap] Map to add the content parsed from each entry file
 * to, so it can be cached. A file whose content comes from the cache isn’t added.
 * @returns {Promise<{ entries: Entry[], errors: Error[], assets: Asset[], configFiles:
 * BaseConfigListItem[], metadataFiles: BaseAssetMetadataListItem[], templateFiles:
 * BaseEntryTemplateListItem[] }>} Parsed entries, errors encountered while parsing them, assets,
 * config files, asset metadata files and entry template files.
 */
export const parseFiles = async ({
  fileList: {
    entryFiles,
    assetFiles,
    configFiles,
    assetMetadataFiles: metadataFileList,
    entryTemplateFiles: templateFileList,
  },
  fetchedFileMap,
  changedPaths,
  parsedFileMap,
}) => {
  const { entries, errors } = await parseEntryFiles({
    entryFiles: entryFiles.map(
      (fileInfo) => /** @type {BaseEntryListItem} */ (parseFileInfo({ fileInfo, fetchedFileMap })),
    ),
    changedPaths,
    parsedFileMap,
  });

  const assets = assetFiles.map((fileInfo) =>
    parseAssetFileInfo(
      /** @type {BaseAssetListItem} */ (parseFileInfo({ fileInfo, fetchedFileMap })),
    ),
  );

  const configFileItems = configFiles.map(
    (fileInfo) => /** @type {BaseConfigListItem} */ (parseFileInfo({ fileInfo, fetchedFileMap })),
  );

  const metadataFiles = metadataFileList.map(
    (fileInfo) =>
      /** @type {BaseAssetMetadataListItem} */ (parseFileInfo({ fileInfo, fetchedFileMap })),
  );

  const templateFiles = templateFileList.map(
    (fileInfo) =>
      /** @type {BaseEntryTemplateListItem} */ (parseFileInfo({ fileInfo, fetchedFileMap })),
  );

  return { entries, errors, assets, configFiles: configFileItems, metadataFiles, templateFiles };
};
