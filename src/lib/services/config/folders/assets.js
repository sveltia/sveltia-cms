import { getPathInfo } from '@sveltia/utils/file';
import { compare, stripSlashes } from '@sveltia/utils/string';

import { ASSET_COLLECTION_FOLDER_KEY_PREFIX } from '$lib/services/assets/folder-keys';
import { hasTemplateTags } from '$lib/services/common/template/tags';
import { isConfigReadonly } from '$lib/services/config/readonly';
import { getValidCollections } from '$lib/services/contents/collection';
import { getBaseCollectionName } from '$lib/services/contents/collection/companion-names';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import { getValidCollectionFiles } from '$lib/services/contents/collection/predicates';
import { I18N_STRUCTURES } from '$lib/services/contents/i18n/config/constants';
import { mergeI18nConfigs } from '$lib/services/contents/i18n/config/merge';
import { hasLocalePlaceholder } from '$lib/services/contents/i18n/placeholder';
import { normalizeFolderPath, stripLeadingDotSlash } from '$lib/services/utils/file';

/**
 * @import {
 * AssetFolderInfo,
 * CollectedMediaField,
 * InternalCmsConfig,
 * InternalSingletonCollection,
 * TypedFieldKeyPath,
 * } from '$lib/types/private';
 * @import {
 * AssetCollection,
 * Collection,
 * CollectionDivider,
 * CollectionFile,
 * } from '$lib/types/public';
 */

/**
 * @typedef {object} NormalizeAssetFolderArgs
 * @property {string | undefined} collectionName Collection name or `undefined` for the All Assets
 * and Global Assets folders as well as field-level asset folders in custom editor components.
 * @property {string} [fileName] Collection file name. File/singleton collection only.
 * @property {string} [componentName] Custom editor component name for a field-level asset folder.
 * @property {TypedFieldKeyPath} [typedKeyPath] Key path to the field.
 * @property {boolean} [isIndexFile] Whether the field is part of an index file entry.
 * @property {string} mediaFolder Raw `media_folder` option of the collection or collection file.
 * @property {string | undefined} publicFolder Raw `public_folder` option of the collection or
 * collection file.
 * @property {string | undefined} [baseFolder] `folder` option for the collection or base directory
 * of the collection file.
 * @property {GlobalFolders | undefined} globalFolders Global folders information.
 * @property {string} [label] Label for the asset folder. Asset collections only.
 * @property {string} [icon] Icon for the asset folder. Asset collections only.
 * @property {boolean} [isAssetCollection] Whether the asset folder is for an asset collection.
 */

/**
 * @typedef {object} GlobalFolders
 * @property {string} globalMediaFolder Normalized global `media_folder` option.
 * @property {string} globalPublicFolder Normalized global `public_folder` option.
 */

/**
 * Check if a folder string contains template tags.
 * @param {string} folder Folder string.
 * @returns {boolean} `true` if the folder contains template tags.
 */
export const hasTags = (folder) =>
  folder.includes('{{media_folder}}') || folder.includes('{{public_folder}}');

/**
 * Remove the leading slash from a public folder starting with `@`, like `/@assets/images`. Some
 * frameworks expect asset paths starting with `@`, like `@assets/images/...`.
 * @param {string} folder Folder path.
 * @returns {string} Folder path without the extra leading slash.
 */
const removeSlashBeforeAtSign = (folder) => folder.replace(/^\/@/, '@');

/**
 * Replace `{{media_folder}}` and `{{public_folder}}` template tags.
 * @param {string} folder Original folder path.
 * @param {object} context Context for replacement.
 * @param {string} context.globalMediaFolder Normalized global `media_folder` option.
 * @param {string} context.globalPublicFolder Normalized global `public_folder` option.
 * @returns {string} Replaced folder path with a leading slash so it won’t be treated as relative.
 */
export const replaceTags = (folder, { globalMediaFolder, globalPublicFolder }) =>
  folder
    .trim()
    .replace('{{media_folder}}', `/${globalMediaFolder}`)
    .replace('{{public_folder}}', `/${globalPublicFolder}`)
    .replace('//', '/');

/**
 * Replace the `{{media_folder}}` and `{{public_folder}}` tags in a `media_folder` or
 * `public_folder` option, e.g. `{{media_folder}}/blog`, with the global folders.
 * @param {string} folder Folder option.
 * @param {GlobalFolders | undefined} globalFolders Global folders, as returned by
 * {@link resolveGlobalFolders}.
 * @param {object} [options] Options.
 * @param {boolean} [options.isPublicFolder] Whether the option is `public_folder`.
 * @returns {string | undefined} Folder with the tags replaced, the given folder as is if it has no
 * such tags, or `undefined` if it has some but the global folders are not available.
 */
export const replaceFolderTags = (folder, globalFolders, { isPublicFolder = false } = {}) => {
  if (!hasTags(folder)) {
    return folder;
  }

  if (!globalFolders) {
    return undefined;
  }

  const replaced = replaceTags(folder, globalFolders);

  // The tag is replaced with a leading slash, which has to be removed again from a global public
  // folder starting with `@`, like `@assets/images`, the same way as the global folder itself
  return isPublicFolder ? removeSlashBeforeAtSign(replaced) : replaced;
};

/**
 * Get the folder that a relative `media_folder` option of an entry collection is relative to: the
 * collection folder, e.g. `content/posts`, or the folder of the file storing all the entries.
 * @param {Collection | InternalSingletonCollection} collection Collection.
 * @returns {string | undefined} Folder path. `undefined` for a file/singleton collection.
 */
export const getCollectionBaseFolder = (collection) => {
  if ('folder' in collection && typeof collection.folder === 'string') {
    return collection.folder;
  }

  if ('file' in collection && typeof collection.file === 'string') {
    return getPathInfo(collection.file).dirname;
  }

  return undefined;
};

/**
 * Get a normalized asset folder information given the arguments.
 * @param {NormalizeAssetFolderArgs} args Arguments.
 * @returns {AssetFolderInfo | undefined} Normalized asset folder information or `undefined` if
 * template tags are used but global folder information is not available.
 */
export const normalizeAssetFolder = ({
  collectionName,
  fileName,
  componentName,
  typedKeyPath,
  isIndexFile = false,
  mediaFolder,
  publicFolder,
  baseFolder,
  globalFolders,
  label,
  icon,
  isAssetCollection = false,
}) => {
  const _mediaFolder = replaceFolderTags(mediaFolder, globalFolders);

  const _publicFolder =
    publicFolder === undefined
      ? _mediaFolder
      : replaceFolderTags(publicFolder, globalFolders, { isPublicFolder: true });

  // Cannot substitute tags without global folder info
  if (_mediaFolder === undefined || _publicFolder === undefined) {
    return undefined;
  }

  mediaFolder = _mediaFolder;
  publicFolder = _publicFolder;

  // Normalize `./` prefix: `./images` → `images`, `./` → ``, `.` → ``
  // This must happen after publicFolder defaulting so that `publicPath` preserves the `./` prefix
  // needed to match stored values like `./images/photo.jpg`.
  mediaFolder = stripLeadingDotSlash(mediaFolder);

  const entryRelative = !mediaFolder.startsWith('/');

  return {
    collectionName,
    fileName,
    componentName,
    typedKeyPath,
    isIndexFile,
    internalPath: entryRelative
      ? // A root collection folder can be written as `.`, `./` or `/`, and any other folder can
        // start with `./`. The configuration passed to the parser still holds the raw value, which
        // field-level folders are resolved against
        normalizeFolderPath(baseFolder ?? '')
      : stripSlashes(mediaFolder),
    internalSubPath: entryRelative ? stripSlashes(mediaFolder) : undefined,
    publicPath:
      // Prefix the public path with `/` unless it’s empty or starting with `.` (entry-relative
      // setting) or starting with `@` (framework-specific), or it’s the public path of an
      // entry-relative folder that doesn’t start with `/`, like `images`, which is relative to the
      // entry as well, so the value stored is `images/photo.jpg`. A trailing slash is removed
      // either way, like the global public folder’s, so a path can be joined with `/` and a file
      // name; `./` becomes `.`, which stores the same `./photo.jpg` value
      /^($|[.@])/.test(publicFolder) || (entryRelative && !publicFolder.startsWith('/'))
        ? publicFolder.replace(/(?<=.)\/+$/, '')
        : `/${stripSlashes(publicFolder)}`,
    entryRelative,
    hasTemplateTags: hasTemplateTags(mediaFolder),
    label,
    icon,
    isAssetCollection,
  };
};

/**
 * Add an asset folder for a collection or collection file if it’s not the same as the global
 * asset folder.
 * @param {AssetFolderInfo[]} folders List to add the folder to.
 * @param {NormalizeAssetFolderArgs} args Arguments for {@link normalizeAssetFolder}.
 */
export const addFolderIfNeeded = (folders, args) => {
  if (args.mediaFolder === undefined) {
    return;
  }

  const folder = normalizeAssetFolder(args);

  if (!folder) {
    return;
  }

  const { globalMediaFolder, globalPublicFolder } = args.globalFolders ?? {};

  if (
    !folder.entryRelative &&
    folder.internalPath === globalMediaFolder &&
    folder.publicPath === globalPublicFolder
  ) {
    return;
  }

  folders.push(folder);
};

/**
 * Iterate through files in a file/singleton collection and add their folders.
 * @param {AssetFolderInfo[]} folders List to add the folders to.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {(CollectionFile | CollectionDivider)[]} args.files Collection files. May include
 * dividers.
 * @param {GlobalFolders | undefined} args.globalFolders Global folders information.
 * @param {string} [args.mediaFolder] Relative `media_folder` option of the file collection, which
 * applies to each file without its own `media_folder`, relative to that file.
 * @param {string} [args.publicFolder] `public_folder` option of the file collection, which goes
 * along with `args.mediaFolder`.
 */
export const iterateFiles = (
  folders,
  { collectionName, files, globalFolders, mediaFolder, publicFolder },
) => {
  getValidCollectionFiles(files).forEach((file) => {
    const {
      name: fileName,
      file: filePath,
      media_folder: fileMediaFolder,
      public_folder: filePublicFolder,
    } = file;

    // A file without its own `media_folder` inherits the collection’s relative one along with its
    // `public_folder`, while its own `media_folder` defaults its `public_folder` to itself
    const inherits = fileMediaFolder === undefined;

    addFolderIfNeeded(folders, {
      collectionName,
      fileName,
      // @ts-ignore
      mediaFolder: inherits ? mediaFolder : fileMediaFolder,
      publicFolder: inherits ? publicFolder : filePublicFolder,
      baseFolder: getPathInfo(filePath).dirname,
      globalFolders,
    });
  });
};

/**
 * Handle field-level media folders and add them if needed.
 * @param {AssetFolderInfo[]} folders List to add the folders to.
 * @param {object} args Arguments.
 * @param {CollectedMediaField[]} args.fieldMediaFolders Collected field-level media folders.
 * @param {Collection[]} args.validCollections Valid collections.
 * @param {GlobalFolders | undefined} args.globalFolders Global folders information.
 */
export const handleFieldMediaFolders = (
  folders,
  { fieldMediaFolders, validCollections, globalFolders },
) => {
  fieldMediaFolders.forEach(({ fieldConfig, context }) => {
    const { collection, collectionFile, componentName, typedKeyPath, isIndexFile } = context;

    const isValidCollection =
      !!collection &&
      (collection.name === SINGLETONS_COLLECTION_NAME ||
        // A companion file’s fields belong to its parent collection
        validCollections.some((c) => c.name === getBaseCollectionName(collection.name)));

    if (!isValidCollection && !componentName) {
      return;
    }

    addFolderIfNeeded(folders, {
      collectionName: collection?.name,
      fileName: collectionFile?.name,
      componentName,
      typedKeyPath,
      isIndexFile,
      mediaFolder: /** @type {string} */ (fieldConfig.media_folder),
      publicFolder: fieldConfig.public_folder,
      // A relative folder is relative to the collection file, the same as a file-level folder, or
      // else to the collection folder, or the folder of the file storing all the entries
      baseFolder: collectionFile
        ? getPathInfo(collectionFile.file).dirname
        : collection
          ? getCollectionBaseFolder(collection)
          : undefined,
      globalFolders,
    });
  });
};

/**
 * Add asset folders for asset collections.
 * @param {AssetFolderInfo[]} folders List to add the folders to.
 * @param {object} args Arguments.
 * @param {AssetCollection[]} args.assetCollections Asset collections from the CMS configuration.
 * @param {GlobalFolders | undefined} args.globalFolders Global folders information.
 */
const addAssetCollections = (folders, { assetCollections, globalFolders }) => {
  assetCollections.forEach((assetCollection) => {
    const {
      name,
      label = name,
      icon,
      media_folder: _mediaFolder,
      public_folder: _publicFolder,
    } = assetCollection;

    if (_mediaFolder === undefined) {
      return;
    }

    addFolderIfNeeded(folders, {
      collectionName: `${ASSET_COLLECTION_FOLDER_KEY_PREFIX}${name}`,
      // The folder is always relative to the repository root, so a leading `./` changes nothing
      mediaFolder: `/${normalizeFolderPath(_mediaFolder)}`,
      publicFolder: _publicFolder,
      globalFolders,
      label,
      icon,
      isAssetCollection: true,
    });
  });
};

/**
 * Check whether an asset folder is read-only, which is when the collection or collection file it
 * belongs to is, or the whole CMS is. A folder that belongs to neither, like the global folder or a
 * custom editor component’s folder, is only read-only along with the whole CMS.
 * @param {object} args Arguments.
 * @param {InternalCmsConfig} args.config CMS configuration.
 * @param {AssetFolderInfo} args.folder Asset folder.
 * @param {Collection[]} args.validCollections Valid collections.
 * @returns {boolean} Result.
 */
const isAssetFolderReadonly = ({ config, folder, validCollections }) => {
  const { collectionName, fileName, isAssetCollection } = folder;

  if (isAssetCollection) {
    // An asset collection folder is always named after its asset collection, e.g. `assets:icons`
    const name = /** @type {string} */ (collectionName).slice(
      ASSET_COLLECTION_FOLDER_KEY_PREFIX.length,
    );

    const collection = config.asset_collections?.find(
      (assetCollection) => assetCollection.name === name,
    );

    return isConfigReadonly({ config, collection });
  }

  const collection = validCollections.find(
    ({ name }) => name === getBaseCollectionName(collectionName),
  );

  const files =
    collectionName === SINGLETONS_COLLECTION_NAME
      ? config.singletons
      : collection && 'files' in collection
        ? collection.files
        : undefined;

  const collectionFile =
    fileName && files
      ? getValidCollectionFiles(files).find(({ name }) => name === fileName)
      : undefined;

  return isConfigReadonly({ config, collection, collectionFile });
};

/**
 * Resolve the global `media_folder` and `public_folder` options.
 * @param {InternalCmsConfig} config CMS configuration.
 * @returns {GlobalFolders | undefined} Normalized global folders, or `undefined` if the global
 * `media_folder` option is not configured.
 */
export const resolveGlobalFolders = (config) => {
  const { media_folder: _globalMediaFolder, public_folder: _globalPublicFolder } = config;

  if (_globalMediaFolder === undefined) {
    return undefined;
  }

  // Normalize the media folder: an empty string, `/`, `.` and `./` are all considered as the root
  // folder, and a leading `./` is removed from any other folder, e.g. `./static/images`
  const globalMediaFolder = normalizeFolderPath(_globalMediaFolder);

  // Some frameworks expect asset paths starting with `@`, like `@assets/images/...`. Remove an
  // extra leading slash in that case. A trailing slash should always be removed internally.
  const globalPublicFolder = _globalPublicFolder
    ? removeSlashBeforeAtSign(`/${stripSlashes(_globalPublicFolder)}`)
    : `/${globalMediaFolder}`;

  return { globalMediaFolder, globalPublicFolder };
};

/**
 * Add the collection-level and file-level asset folders of the given collections, as well as the
 * file-level asset folders of the singletons.
 * @param {AssetFolderInfo[]} folders List to add the folders to.
 * @param {object} args Arguments.
 * @param {Collection[]} args.validCollections Valid collections.
 * @param {InternalCmsConfig['singletons']} [args.singletons] Singletons.
 * @param {GlobalFolders | undefined} args.globalFolders Global folders information.
 */
export const collectCollectionAssetFolders = (
  folders,
  { validCollections, singletons, globalFolders },
) => {
  const isGlobalFolderConfigured = globalFolders !== undefined;

  validCollections.forEach((collection) => {
    const {
      name: collectionName,
      // @ts-ignore
      files: collectionFiles,
      // @ts-ignore
      // e.g. `{{slug}}/index`
      path: entryPath,
      // relative path, e.g. `` (an empty string), `./` (same as an empty string),
      // `{{media_folder}}/posts`, etc. or absolute path, e.g. `/static/images/posts`, etc.
      media_folder: _mediaFolder,
      // `undefined`, `` (an empty string), `{{public_folder}}`, etc. or relative/absolute path
      public_folder: publicFolder,
    } = collection;

    // When specifying a `path` on an entry collection, `media_folder` defaults to an empty string
    const mediaFolder =
      isGlobalFolderConfigured && _mediaFolder === undefined && entryPath !== undefined
        ? ''
        : _mediaFolder;

    // A relative `media_folder` of a file collection is relative to each file, so it’s added for
    // every file instead of the collection, which has no folder of its own to be relative to
    const isRelativeFileCollectionFolder =
      'files' in collection &&
      typeof mediaFolder === 'string' &&
      !hasTags(mediaFolder) &&
      !mediaFolder.startsWith('/');

    if (!isRelativeFileCollectionFolder) {
      addFolderIfNeeded(folders, {
        collectionName,
        // @ts-ignore
        mediaFolder,
        publicFolder,
        baseFolder: getCollectionBaseFolder(collection),
        entryPath,
        globalFolders,
      });
    }

    if (collectionFiles?.length) {
      iterateFiles(folders, {
        collectionName,
        files: collectionFiles,
        globalFolders,
        ...(isRelativeFileCollectionFolder ? { mediaFolder, publicFolder } : {}),
      });
    }
  });

  if (singletons?.length) {
    // Singleton collection is always at the end
    iterateFiles(folders, {
      collectionName: SINGLETONS_COLLECTION_NAME,
      files: singletons,
      globalFolders,
    });
  }
};

/**
 * Get the names of the locale folders an entry-relative asset folder of each collection can sit in.
 * The `multiple_root_folders` i18n structure stores each locale’s copy of the whole site below a
 * folder named after it, so an entry-relative folder’s own files can sit one level deeper than the
 * collection `folder` option says. The same goes for a `folder` with the `{{locale}}` placeholder,
 * which names the locale folder in the middle of the path. Record the locale names so the asset
 * paths can be matched there too; the entry folders already carry the same information in their
 * `folderPathMap`. The locales are read per collection rather than from the site configuration,
 * because a collection can define its own, and only the structures that put the locale in front
 * matter.
 * @param {InternalCmsConfig} config CMS configuration.
 * @param {Collection[]} validCollections Valid collections.
 * @returns {Map<string, string[]>} Map of collection names to locale folder names, which is empty
 * for a collection without locale folders.
 */
export const getLocaleFolderNameMap = (config, validCollections) =>
  new Map(
    validCollections.map((collection) => {
      const i18n = mergeI18nConfigs({ cmsConfig: config, collection });

      const hasLocaleFolder =
        ('folder' in collection &&
          typeof collection.folder === 'string' &&
          hasLocalePlaceholder(collection.folder)) ||
        // This structure stores each locale’s copy of the whole site below a folder named after
        // it, so a locale name comes in front of the collection’s own folder
        i18n?.structure === I18N_STRUCTURES.MULTIPLE_ROOT_FOLDERS;

      return [collection.name, hasLocaleFolder ? (i18n?.locales ?? []) : []];
    }),
  );

/**
 * Get all asset folders.
 * @param {InternalCmsConfig} config CMS configuration.
 * @param {CollectedMediaField[]} [fieldMediaFolders] Collected field-level media folders.
 * @returns {AssetFolderInfo[]} Asset folders.
 */
export const getAllAssetFolders = (config, fieldMediaFolders = []) => {
  /**
   * Collection-level and file-level asset folders.
   * @type {AssetFolderInfo[]}
   * @see https://decapcms.org/docs/collection-folder/#media-and-public-folder
   * @see https://sveltiacms.app/docs/media/internal
   */
  const assetFolders = [];
  const { collections, singletons, asset_collections: assetCollections } = config;
  const globalFolders = resolveGlobalFolders(config);

  /** @type {AssetFolderInfo} */
  const allAssetsFolder = {
    collectionName: undefined,
    internalPath: undefined,
    internalSubPath: undefined,
    publicPath: undefined,
    entryRelative: false,
    hasTemplateTags: false,
    label: undefined,
    icon: undefined,
    isAssetCollection: false,
  };

  /** @type {AssetFolderInfo | undefined} */
  const globalAssetFolder = globalFolders
    ? {
        ...allAssetsFolder,
        internalPath: globalFolders.globalMediaFolder,
        publicPath: globalFolders.globalPublicFolder,
      }
    : undefined;

  const validCollections = getValidCollections({ collections });

  collectCollectionAssetFolders(assetFolders, { validCollections, singletons, globalFolders });
  handleFieldMediaFolders(assetFolders, { fieldMediaFolders, validCollections, globalFolders });

  // `internalPath` is always set to a string via `stripSlashes()` in the folder construction above.
  assetFolders.sort((a, b) =>
    compare(/** @type {string} */ (a.internalPath), /** @type {string} */ (b.internalPath)),
  );

  const allFolders = [];

  if (globalAssetFolder) {
    allFolders.push(globalAssetFolder);
  }

  if (assetCollections?.length) {
    addAssetCollections(assetFolders, { assetCollections, globalFolders });
  }

  allFolders.push(...assetFolders);

  if (allFolders.length) {
    allFolders.unshift(allAssetsFolder);
  }

  const localeFolderNameMap = getLocaleFolderNameMap(config, validCollections);

  return allFolders.map((folder) => {
    const localeFolderNames = folder.entryRelative
      ? localeFolderNameMap.get(/** @type {string} */ (folder.collectionName))
      : undefined;

    // Both properties are only added when they apply, like the other optional ones
    return {
      ...folder,
      ...(localeFolderNames?.length ? { localeFolderNames } : {}),
      ...(isAssetFolderReadonly({ config, folder, validCollections }) ? { readonly: true } : {}),
    };
  });
};
