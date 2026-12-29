import { getPathInfo } from '@sveltia/utils/file';
import { escapeRegExp } from '@sveltia/utils/string';

import { isInCmsFolder } from '$lib/services/assets/reserved';
import { lockedBranch } from '$lib/services/backends/branch-access';
import { hasTemplateTags } from '$lib/services/common/template/tags';
import { getTemplatePattern } from '$lib/services/common/template/utils';
import { isAssetLibraryReadonly, isReadonly, isViewer } from '$lib/services/config/readonly';
import { getBaseCollectionName } from '$lib/services/contents/collection/companion-names';
import { getCustomComponentName } from '$lib/services/contents/fields/rich-text/components/definitions';
import {
  getLocaleFolderPattern,
  hasLocalePlaceholder,
} from '$lib/services/contents/i18n/placeholder';
import { memoizeOnSource } from '$lib/services/utils/cache';
import { createDerivedState, createRawState } from '$lib/services/utils/state.svelte';
import { hasPendingChange, isAwaitingReview } from '$lib/services/workflow/asset-branch';
import { isContributorRestricted } from '$lib/services/workflow/write-access';

/**
 * @import { Asset, AssetFolderInfo, TypedFieldKeyPath } from '$lib/types/private';
 */

/**
 * List of all asset folders.
 * @type {{ current: AssetFolderInfo[] }}
 */
export const allAssetFolders = createRawState([]);

/**
 * Global asset folder. A field-level folder in a custom editor component doesn’t belong to a
 * collection either, and comes first when the global `media_folder` option isn’t configured.
 */
export const globalAssetFolder = createDerivedState(
  () =>
    /** @type {AssetFolderInfo | undefined} */ (
      allAssetFolders.current.find(
        ({ collectionName, componentName, typedKeyPath, internalPath }) =>
          collectionName === undefined &&
          componentName === undefined &&
          typedKeyPath === undefined &&
          internalPath !== undefined,
      )
    ),
);

/**
 * Selected asset folder.
 * @type {{ current: AssetFolderInfo | undefined }}
 */
export const selectedAssetFolder = createRawState();

/**
 * Upload target asset folder.
 */
export const targetAssetFolder = createDerivedState(() => {
  const { current: _selectedAssetFolder } = selectedAssetFolder;

  // When selecting All Assets folder, the `internalPath` will be `undefined`
  return _selectedAssetFolder?.internalPath !== undefined
    ? _selectedAssetFolder
    : globalAssetFolder.current;
});

/**
 * Get an asset folder that matches the given conditions.
 * @param {object} cond Conditions.
 * @param {string} [cond.collectionName] Collection name.
 * @param {string} [cond.fileName] Collection file name. File/singleton collection only.
 * @param {string} [cond.componentName] Custom editor component name for a field-level asset folder.
 * @param {TypedFieldKeyPath} [cond.typedKeyPath] Field key path. Required for field-level media
 * folders.
 * @param {boolean} [cond.isIndexFile] Whether the asset folder is for the special index file used
 * specifically in Hugo. It works only for field-level media folders in an entry collection.
 * @returns {AssetFolderInfo | undefined} Asset folder information if found.
 */
export const getAssetFolder = (cond) => {
  const typedKeyPath =
    'typedKeyPath' in cond
      ? // Extract the actual key path, e.g. `body:c55:content` -> `content`
        cond.typedKeyPath?.match(/[^:]+$/)?.[0]
      : cond.typedKeyPath;

  // A companion file has the folders of its parent collection, apart from its field-level ones
  const collectionName =
    'typedKeyPath' in cond ? cond.collectionName : getBaseCollectionName(cond.collectionName);

  return allAssetFolders.current.find((folder) => {
    if (!('typedKeyPath' in cond ? folder.typedKeyPath === typedKeyPath : !folder.typedKeyPath)) {
      return false;
    }

    // If the condition has a `componentName`, it is a field-level media folder for a custom editor
    // component. In that case, the `collectionName` and `fileName` are not relevant for the match.
    // The folder is registered with the component name, while the fields within the component get
    // the prefixed component ID, e.g. `x-youtube`, so resolve it first. Callers pass the key even
    // when there is no component, so check the value rather than the key
    if (cond.componentName) {
      return (
        folder.componentName === (getCustomComponentName(cond.componentName) ?? cond.componentName)
      );
    }

    // A field-level folder stores `isIndexFile: false`, while callers may pass `undefined`
    return (
      folder.collectionName === collectionName &&
      folder.fileName === cond.fileName &&
      !!folder.isIndexFile === !!cond.isIndexFile
    );
  });
};

/**
 * Build a regular expression matching the paths below an entry-relative folder, which are the
 * collection’s own files and the assets stored alongside them. With the `multiple_root_folders`
 * i18n structure the collection folder sits below a folder named after the locale, so a locale name
 * is allowed in front of it — optionally, because `omit_default_locale_from_file_path` leaves the
 * default locale’s files where they would be without i18n. A collection `folder` with the
 * `{{locale}}` placeholder says where the locale name goes instead.
 * @param {AssetFolderInfo} folder Asset folder.
 * @returns {RegExp} Regular expression.
 */
const getEntryRelativePathRegEx = ({ internalPath, internalSubPath, localeFolderNames }) => {
  const localeMatcher = localeFolderNames?.length
    ? `(?:(?:${localeFolderNames.map(escapeRegExp).join('|')})\\/)?`
    : '';

  const folderPath = /** @type {string} */ (internalPath);

  if (hasLocalePlaceholder(folderPath)) {
    return new RegExp(`^${getLocaleFolderPattern(folderPath, localeMatcher)}`);
  }

  if (folderPath) {
    return new RegExp(`^${localeMatcher}${escapeRegExp(folderPath)}\\/`);
  }

  // A collection at the repository root, e.g. `folder: .`, has an empty folder path, below which
  // every file in the repository would count as its asset. Limit the folder to its media subfolder
  // instead, e.g. `images/` and the folders below it for `media_folder: images`. An entry in a
  // subfolder of a collection with nested entries keeps its own `images` folder there, which is
  // left out, since any folder named like that would match. Media stored next to the entries (no
  // subfolder), out of the repository (`../`) or in a folder named after each entry (a leading tag
  // like `{{slug}}`) can’t be told apart from the other files in the repository, so the folder
  // matches nothing then
  const subPath = /** @type {string} */ (internalSubPath);
  const [firstSegment] = subPath.split('/');

  if (!firstSegment || firstSegment === '..' || hasTemplateTags(firstSegment)) {
    return /(?!)/;
  }

  // A template tag further down matches one folder name, e.g. `images/{{slug}}`
  const subPathPattern = getTemplatePattern(subPath, '[^/]+');

  return new RegExp(`^${localeMatcher}${subPathPattern}\\/`);
};

/**
 * Index of `allAssetFolders` for {@link getAssetFoldersByPath} to avoid recreating regexes on every
 * call, rebuilt when the store is replaced.
 * `items`: non-entry-relative folders with both regex variants pre-compiled.
 * `entryRelative`: folders whose paths are relative to their parent entry.
 * `matchesByDir`: the `items` folders matching a directory, keyed by whether subfolders are
 * matched, then by the directory. Thousands of files share a few hundred directories, and every
 * file is looked up on each load, so the regexes are only tested once per directory.
 * @type {() => {
 * items: Array<{ folder: AssetFolderInfo, regexSub: RegExp, regexExact: RegExp }>,
 * entryRelative: Array<{ folder: AssetFolderInfo, regex: RegExp }>,
 * matchesByDir: { sub: Map<string, AssetFolderInfo[]>, exact: Map<string, AssetFolderInfo[]> },
 * }}
 */
const getAssetFolderPathCache = memoizeOnSource(
  () => allAssetFolders.current,
  (_allAssetFolders) => {
    /** @type {Array<{ folder: AssetFolderInfo, regexSub: RegExp, regexExact: RegExp }>} */
    const items = [];
    /** @type {Array<{ folder: AssetFolderInfo, regex: RegExp }>} */
    const entryRelative = [];

    _allAssetFolders.forEach((folder) => {
      const { internalPath, entryRelative: isRelative } = folder;

      if (internalPath === undefined) {
        return;
      }

      if (isRelative) {
        entryRelative.push({ folder, regex: getEntryRelativePathRegEx(folder) });
      } else {
        // Pre-compile both regex variants so we don’t recreate them on every path lookup.
        // The internal path can contain template tags like `{{slug}}`, which we normalize to `.+?`.
        const normalizedPath = getTemplatePattern(internalPath, '.+?');

        items.push({
          folder,
          // Match the end of the folder segment for sub-folder matching.
          regexSub: new RegExp(`^${normalizedPath}${internalPath ? '(?=\\/|$)' : '$'}`),
          regexExact: new RegExp(`^${normalizedPath}$`),
        });
      }
    });

    return { items, entryRelative, matchesByDir: { sub: new Map(), exact: new Map() } };
  },
);

/**
 * Get collection asset folders that match the given path.
 * @param {string} path Asset path.
 * @param {object} [options] Options.
 * @param {boolean} [options.matchSubFolders] Whether to match assets stored in the subfolders of a
 * global/collection internal path. Default: `true`. If `false`, for example, if the given `path` is
 * `images/products/image.jpg`, it matches the `images/products` folder but not `images`.
 * @returns {AssetFolderInfo[]} Asset folders.
 */
export const getAssetFoldersByPath = (path, { matchSubFolders = true } = {}) => {
  const { filename, dirname } = getPathInfo(path);

  // Exclude files with a leading `+` sign, which are Svelte page/layout files
  if (filename.startsWith('+')) {
    return [];
  }

  const { items, entryRelative, matchesByDir } = getAssetFolderPathCache();
  const dir = dirname ?? '';
  const dirMatches = matchSubFolders ? matchesByDir.sub : matchesByDir.exact;
  let itemMatches = dirMatches.get(dir);

  if (!itemMatches) {
    // Compare that the enclosing directory is exactly the same as the internal path, and ignore
    // any subdirectories, unless the `matchSubFolders` option is specified.
    itemMatches = items
      .filter(({ regexSub, regexExact }) => (matchSubFolders ? regexSub : regexExact).test(dir))
      .map(({ folder }) => folder);
    dirMatches.set(dir, itemMatches);
  }

  const results = [
    ...entryRelative.filter(({ regex }) => regex.test(path)).map(({ folder }) => folder),
    ...itemMatches,
  ];

  // `internalPath` is always a string for items in results (entry-relative items are filtered to
  // those with defined `internalPath`, and global-folder items always have `internalPath` set).
  return results.sort((a, b) =>
    /** @type {string} */ (b.internalPath).localeCompare(/** @type {string} */ (a.internalPath)),
  );
};

/**
 * Get a key that identifies an asset folder in a list. The All Assets folder has no internal path,
 * while the Global Assets folder has an empty one when the global `media_folder` is the root
 * folder, so the values are serialized as JSON, which tells `undefined` and `''` apart. Every
 * property that can tell two folders apart is included, e.g. a custom editor component’s folder
 * can share the internal path of the Global Assets folder with a different public path.
 * @param {AssetFolderInfo} assetFolder Asset folder.
 * @returns {string} Key.
 * @see https://github.com/sveltia/sveltia-cms/issues/1078
 */
export const getAssetFolderKey = ({
  collectionName,
  fileName,
  componentName,
  typedKeyPath,
  isIndexFile,
  internalPath,
  internalSubPath,
  publicPath,
}) =>
  JSON.stringify([
    collectionName,
    fileName,
    componentName,
    typedKeyPath,
    isIndexFile,
    internalPath,
    internalSubPath,
    publicPath,
  ]);

/**
 * Check if asset creation is allowed in the folder. Can’t upload assets if collection assets are
 * saved at entry-relative paths, the asset folder contains template tags, or the folder is
 * read-only.
 * @param {AssetFolderInfo | undefined} assetFolder Asset folder.
 * @returns {boolean} Result.
 */
export const canCreateAsset = (assetFolder) =>
  !!assetFolder &&
  !assetFolder.entryRelative &&
  !assetFolder.hasTemplateTags &&
  !assetFolder.readonly;

/**
 * Whether the media library can’t be changed. Uploading, replacing, renaming, moving and deleting
 * assets, and creating folders, commit straight to the configured branch rather than going through
 * review, which neither an Open Authoring contributor without a change set open nor a user who
 * can’t push to the branch can do. An asset attached to an entry is committed with that entry, so
 * it’s unaffected. That’s also what the `asset_library.readonly` option leaves to every user. A
 * viewer can’t change anything at all.
 */
export const assetsLocked = createDerivedState(
  () =>
    isContributorRestricted() || !!lockedBranch.current || isViewer() || isAssetLibraryReadonly(),
);

/**
 * Whether the files on the cloud storage services can’t be changed in the Asset Library: the whole
 * CMS or the Asset Library is read-only, or the user is a viewer. Unlike {@link assetsLocked}, this
 * leaves out an Open Authoring contributor and a user who can’t push to the branch, as the files
 * are changed on the service itself rather than with a commit.
 */
export const externalAssetsLocked = createDerivedState(
  () => isReadonly() || isAssetLibraryReadonly(),
);

/**
 * Paths of the read-only asset folders with a fixed path, rebuilt when the store is replaced.
 * @type {() => Set<string>}
 */
const getReadonlyFolderPaths = memoizeOnSource(
  () => allAssetFolders.current,
  (_allAssetFolders) =>
    new Set(
      _allAssetFolders
        .filter(({ readonly, entryRelative }) => readonly && !entryRelative)
        .map(({ internalPath }) => /** @type {string} */ (internalPath)),
    ),
);

/**
 * Check if any of the given assets is stored in a read-only folder, in which case none of them can
 * be changed, renamed, replaced or deleted along with the others. An asset is assigned to one
 * folder only, but it’s also listed in the other folders with the same path, so it’s read-only when
 * any of them is, e.g. a read-only asset collection sharing a collection’s folder. A file in a
 * folder the CMS itself is served from, such as `admin`, is read-only as well, wherever the media
 * folder is.
 * @param {Asset[]} assets Assets.
 * @returns {boolean} Result.
 */
export const hasReadonlyAsset = (assets) =>
  assets.some((asset) => {
    const { folder, path } = asset;

    // A file or a change awaiting review can only be published or discarded
    return (
      isAwaitingReview(asset) ||
      hasPendingChange(asset) ||
      !!folder?.readonly ||
      (!folder?.entryRelative &&
        getReadonlyFolderPaths().has(/** @type {string} */ (folder?.internalPath))) ||
      isInCmsFolder(path)
    );
  });
