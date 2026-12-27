import equal from 'fast-deep-equal';

import { getAssetsByDirName, getTakenNamesInDir } from '$lib/services/assets';
import {
  getEntryAssetFolderPath,
  getOwnedEntryFolderPath,
} from '$lib/services/assets/entry-folder';
import { formatFileName, isSameFileName } from '$lib/services/assets/file-name';
import { getAssetKind } from '$lib/services/assets/kinds';
import {
  getAssetMetadataPath,
  getBranchAssetMetadataFile,
  serializeAssetMetadata,
} from '$lib/services/assets/metadata';
import { createMetadataWriteChanges } from '$lib/services/assets/metadata-changes';
import { getPendingFileName } from '$lib/services/assets/name';
import { assertOutsideCmsFolders } from '$lib/services/assets/reserved';
import { advancePreparing } from '$lib/services/backends/commit-progress';
import { fillTemplate } from '$lib/services/common/template';
import { createEntryPath } from '$lib/services/contents/draft/save/entry-path';
import { getFillSlugOptions } from '$lib/services/contents/draft/slugs';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import {
  createPath,
  encodeFilePath,
  foldFileName,
  getDirName,
  getGitHash,
  resolvePath,
} from '$lib/services/utils/file';
import { getUnpublishedEntryByDraft } from '$lib/services/workflow';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * AssetMetadata,
 * AssetNameTemplate,
 * EntryDraft,
 * FileChange,
 * FillTemplateOptions,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Resolved paths for entry assets.
 * @typedef {object} ResolvedAssetFolderPaths
 * @property {string} resolvedInternalPath Resolved `internalPath` with any template tags replaced.
 * May contain a sub path when assets are entry-relative.
 * @property {string} resolvedPublicPath Resolved `publicPath` with any template tags replaced.
 */

/**
 * Properties for a saving asset.
 * @typedef {object} SavingAsset
 * @property {string} collectionName Collection name.
 * @property {string} [text] Raw text for a plaintext file, like HTML or Markdown.
 * @property {AssetFolderInfo} folder Folder info.
 */

/**
 * Fill a template string if it contains template tags, otherwise return as-is.
 * @param {string} pathString Path string that may contain template tags.
 * @param {FillTemplateOptions} fillSlugOptions Arguments for {@link fillTemplate}.
 * @returns {string} Resolved path.
 */
const fillTemplateIfNeeded = (pathString, fillSlugOptions) =>
  pathString.includes('{{') ? fillTemplate(pathString, fillSlugOptions) : pathString;

/**
 * Resolve the internal asset path for entry-relative assets.
 * @param {object} args Arguments.
 * @param {string | undefined} args.internalSubPath Internal sub-path from folder config.
 * @param {string} args.assetFolderPath Folder holding the entry’s relative assets.
 * @param {FillTemplateOptions} args.fillSlugOptions Arguments for template filling.
 * @returns {string} Resolved internal path.
 */
const resolveInternalPath = ({ internalSubPath, assetFolderPath, fillSlugOptions }) => {
  // We already know the entry file path, so we can resolve the internal path to the asset folder
  // even when it’s entry-relative. We should use the folder path extracted from entryFilePath
  // rather than reconstructing the path from templates, because when date-related template tags are
  // used in subPath (e.g., `{{year}}-{{month}}-{{day}}-{{slug}}/index`), the resolved path would be
  // different from the original entry path if we filled the template again. This would cause assets
  // saved at a later date to be stored in a different folder than the entry itself.
  const internalPathString = createPath([
    assetFolderPath,
    internalSubPath, // subfolder, e.g. `images` or an empty string
  ]);

  return resolvePath(fillTemplateIfNeeded(internalPathString, fillSlugOptions));
};

/**
 * Resolve the public asset path for entry-relative assets, which is the path the field value is
 * built from. The assets sit in the folder holding the entry, so the value is relative to the entry
 * itself and needs nothing but the configured `public_folder`, unless that starts with `/`, which
 * makes the value an absolute path, e.g. `/blog/hello/images/photo.jpg`.
 * @param {object} args Arguments.
 * @param {string} args.publicPath Public path from folder config.
 * @param {FillTemplateOptions} args.fillSlugOptions Arguments for template filling.
 * @returns {string} Resolved public path.
 */
const resolvePublicPath = ({ publicPath, fillSlugOptions }) => {
  // Dot-only public path is a special case; the final path stored as the field value will be
  // `./image.png` rather than `image.png`
  if (/^\.?$/.test(publicPath)) {
    return publicPath;
  }

  const resolvedPath = resolvePath(fillTemplateIfNeeded(publicPath, fillSlugOptions));

  // `resolvePath()` removes the leading slash, which an absolute public path has to keep
  return publicPath.startsWith('/') ? `/${resolvedPath}` : resolvedPath;
};

/**
 * Get the internal/public asset path configuration for the entry assets.
 * @param {object} args Arguments.
 * @param {AssetFolderInfo} args.folder Asset folder associated with a new file.
 * @param {FillTemplateOptions} args.fillSlugOptions Arguments for {@link fillTemplate}.
 * @returns {ResolvedAssetFolderPaths} Determined paths.
 */
export const resolveAssetFolderPaths = ({ folder, fillSlugOptions }) => {
  const { entryRelative, internalPath, internalSubPath, publicPath } = folder;

  if (internalPath === undefined || publicPath === undefined) {
    // This shouldn’t happen, but avoids type errors in the following code
    return { resolvedInternalPath: '', resolvedPublicPath: '' };
  }

  if (!entryRelative) {
    return {
      resolvedInternalPath: fillTemplate(internalPath, fillSlugOptions),
      resolvedPublicPath: fillTemplate(publicPath, fillSlugOptions),
    };
  }

  const { collection, entryFilePath } = fillSlugOptions;

  const resolvedInternalPath = resolveInternalPath({
    internalSubPath,
    assetFolderPath: getEntryAssetFolderPath({
      collection,
      entryFilePath: entryFilePath ?? '',
      internalPath,
    }),
    fillSlugOptions,
  });

  const resolvedPublicPath = resolvePublicPath({ publicPath, fillSlugOptions });

  return { resolvedInternalPath, resolvedPublicPath };
};

/**
 * Resolve the internal and public asset folder paths for a file being added to the given draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} [args.locale] Locale the file is being added to. Defaults to the
 * default locale, which is enough to resolve the public path, the same for every locale.
 * @param {string} [args.slug] Entry slug for that locale. Defaults to the default locale’s slug.
 * @param {string} args.defaultLocaleSlug Default locale’s entry slug.
 * @param {AssetFolderInfo} args.folder Asset folder associated with a new file.
 * @returns {ResolvedAssetFolderPaths} Determined paths.
 */
export const getAssetFolderPaths = ({ draft, locale, slug, defaultLocaleSlug, folder }) => {
  const { collection, collectionFile, isIndexFile } = draft;

  const {
    _i18n: { defaultLocale },
  } = collectionFile ?? collection;

  return resolveAssetFolderPaths({
    folder,
    fillSlugOptions: {
      ...getFillSlugOptions({ draft }),
      type: 'media_folder',
      // The date/time tags in a media folder stand for the time of the save, not the entry’s date
      dateTimeParts: undefined,
      currentSlug: defaultLocaleSlug,
      // Resolve against the locale being edited: with a `multiple_folders` or
      // `multiple_root_folders` i18n structure each locale has a folder of its own, and an asset
      // referenced from one locale’s entry has to sit beside that entry
      entryFilePath: createEntryPath({
        draft,
        locale: locale ?? defaultLocale,
        slug: slug ?? defaultLocaleSlug,
      }),
      isIndexFile,
    },
  });
};

/**
 * Join the resolved public path and file name to create the public URL to be stored as the field
 * value.
 * @param {string} publicPath Resolved public path.
 * @param {string} fileName File name.
 * @returns {string} Public URL.
 */
export const createPublicURL = (publicPath, fileName) =>
  publicPath ? `${publicPath === '/' ? '' : publicPath}/${fileName}` : fileName;

/**
 * Get the folder that the assets in the given folder are moved from, when the save takes the entry
 * to another folder of its own. The assets stored with an entry follow it to its new folder, which
 * is empty until then, so a file added in the same save has to be named against the assets that
 * are on their way there as well. Otherwise one of them would take the new file’s name, and the
 * move would then drop it as replaced, along with what the entry used it for. The move itself is
 * planned by `buildEntryAssetMoveChanges()` in `asset-move.js`.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale the file is being added to.
 * @param {string} args.entryFilePath Path the entry file is saved to in that locale.
 * @param {string} args.folderPath Folder the file is saved to.
 * @returns {string | undefined} Folder path, or `undefined` if no asset is moved to the folder.
 */
const getVacatedAssetFolderPath = ({ draft, locale, entryFilePath, folderPath }) => {
  const { collection, isNew, originalEntry } = draft;
  const previousPath = isNew ? undefined : originalEntry?.locales[locale]?.path;

  if (!previousPath) {
    return undefined;
  }

  const oldFolderPath = getOwnedEntryFolderPath(collection, previousPath);
  const newFolderPath = getOwnedEntryFolderPath(collection, entryFilePath);

  if (
    !oldFolderPath ||
    !newFolderPath ||
    oldFolderPath === newFolderPath ||
    !(folderPath === newFolderPath || folderPath.startsWith(`${newFolderPath}/`))
  ) {
    return undefined;
  }

  return `${oldFolderPath}${folderPath.slice(newFolderPath.length)}`;
};

/**
 * Get the information required to save an asset.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} [args.locale] Locale the file is being added to. See
 * {@link getAssetFolderPaths}.
 * @param {string} [args.slug] Entry slug for that locale.
 * @param {string} args.defaultLocaleSlug Default locale’s entry slug.
 * @param {AssetFolderInfo} args.folder Asset folder associated with a new file.
 * @param {string} [args.subfolderPath] Subfolder below the folder the file is saved to, picked
 * while browsing the folder in the asset picker.
 * @returns {{ assetFolderPaths: ResolvedAssetFolderPaths, assetNamesInSameFolder: string[],
 * takenNamesInSameFolder: string[], assetNamesMovingIn: string[], savingAssetProps: SavingAsset }}
 * Arguments. `takenNamesInSameFolder` adds the names of the other files and the subfolders there,
 * which a new file can’t take or replace. `assetNamesMovingIn` lists the assets moved to the folder
 * in the same save, which take their names with them. See {@link getVacatedAssetFolderPath}.
 */
export const getAssetSavingInfo = ({
  draft,
  locale,
  slug,
  defaultLocaleSlug,
  folder,
  subfolderPath = '',
}) => {
  const { collectionName } = draft;
  let assetFolderPaths = getAssetFolderPaths({ draft, locale, slug, defaultLocaleSlug, folder });

  if (subfolderPath) {
    const { resolvedInternalPath, resolvedPublicPath } = assetFolderPaths;

    assetFolderPaths = {
      ...assetFolderPaths,
      resolvedInternalPath: createPath([resolvedInternalPath, subfolderPath]),
      resolvedPublicPath: createPublicURL(resolvedPublicPath, subfolderPath),
    };
  }

  const { resolvedInternalPath } = assetFolderPaths;
  const _locale = locale ?? getDraftI18nConfig(draft).defaultLocale;

  const vacatedFolderPath = folder.entryRelative
    ? getVacatedAssetFolderPath({
        draft,
        locale: _locale,
        entryFilePath: createEntryPath({ draft, locale: _locale, slug: slug ?? defaultLocaleSlug }),
        folderPath: resolvedInternalPath,
      })
    : undefined;

  /**
   * Get the names of the assets stored in the given folder. A name is kept as it’s spelled in the
   * repository, which may be in another Unicode normalization form than a name typed in the
   * browser, e.g. a decomposed `café.jpg` saved on macOS, so a file replacing the asset is written
   * to the same path rather than next to it. Names are compared with `foldFileName()`.
   * @param {string} folderPath Folder path.
   * @returns {string[]} Asset names.
   */
  const getNames = (folderPath) => getAssetsByDirName(folderPath).map((a) => a.name);

  return {
    assetFolderPaths,
    assetNamesInSameFolder: getNames(resolvedInternalPath),
    takenNamesInSameFolder: getTakenNamesInDir(resolvedInternalPath),
    assetNamesMovingIn: vacatedFolderPath ? getNames(vacatedFolderPath) : [],
    savingAssetProps: { collectionName, folder },
  };
};

/**
 * Check if the given name is in the given list, ignoring case and the Unicode normalization form.
 * @param {string[]} names Names.
 * @param {string} name Name.
 * @returns {boolean} Result.
 */
const hasFileName = (names, name) => names.some((n) => foldFileName(n) === foldFileName(name));

/**
 * Replace a blob URL with the final path, and add the file to the changeset.
 * @param {object} args Arguments.
 * @param {File} args.file Raw file.
 * @param {AssetFolderInfo} args.folder Asset folder associated with the new file.
 * @param {string} [args.subfolderPath] Subfolder below the folder the file is saved to.
 * @param {boolean} args.replace Whether to replace an existing file.
 * @param {AssetNameTemplate} [args.nameTemplate] Template to name the file with.
 * @param {AssetMetadata} [args.metadata] Metadata to save along with the file.
 * @param {string} args.blobURL Blob URL of the file.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} [args.locale] Locale the file is being added to. See
 * {@link getAssetFolderPaths}.
 * @param {string} [args.slug] Entry slug for that locale.
 * @param {string} args.defaultLocaleSlug Default locale’s entry slug.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {FlattenedEntryContent} args.content Localized content.
 * @param {FileChange[]} args.changes Changeset.
 * @param {Asset[]} args.savingAssets List of assets to be saved.
 * @param {boolean} args.encodingEnabled Whether the file path encoding is enabled.
 * @param {boolean} [args.dryRun] Whether the file isn’t really being saved, so the save progress
 * isn’t advanced.
 * @param {Asset[]} [args.reusedAssets] List the stored asset referred to instead of saving the
 * file is added to, with the blob URL of the file.
 */
export const replaceBlobURL = async ({
  file,
  folder,
  subfolderPath,
  replace,
  nameTemplate,
  metadata,
  blobURL,
  draft,
  locale,
  slug,
  defaultLocaleSlug,
  keyPath,
  content,
  changes,
  savingAssets,
  encodingEnabled,
  dryRun = false,
  reusedAssets,
}) => {
  const sha = await getGitHash(file);

  if (!dryRun) {
    advancePreparing();
  }

  const {
    savingAssetProps,
    assetNamesInSameFolder,
    takenNamesInSameFolder,
    assetNamesMovingIn,
    assetFolderPaths: { resolvedInternalPath, resolvedPublicPath },
  } = getAssetSavingInfo({ draft, locale, slug, defaultLocaleSlug, folder, subfolderPath });

  // Files already being saved to the same folder in this save
  const savingAssetsInSameFolder = savingAssets.filter(
    (f) => getDirName(f.path) === resolvedInternalPath,
  );

  // The same file picked for another field or locale is saved once, as long as it goes to the same
  // place: the same folder, and the same subfolder in it. A file replacing an existing one must
  // keep its name, so an identical file saved under another name doesn’t count
  const dupFile = savingAssetsInSameFolder.find(
    (f) =>
      f.sha === sha &&
      (!folder.entryRelative || equal(f.folder, folder)) &&
      (!replace || isSameFileName(f.name, file.name)),
  );

  /**
   * Point the field at the file saved under the given name.
   * @param {string} fileName File name.
   */
  const replaceWithPublicURL = (fileName) => {
    let publicURL = createPublicURL(resolvedPublicPath, fileName);

    if (encodingEnabled) {
      publicURL = encodeFilePath(publicURL);
    }

    content[keyPath] = /** @type {string} */ (content[keyPath]).replaceAll(
      blobURL,
      () => publicURL,
    );
  };

  // Check if the file has already been added for other field or locale
  if (dupFile) {
    replaceWithPublicURL(dupFile.name);

    return;
  }

  // A different file with the same name, e.g. two images pasted from the clipboard as `image.png`,
  // may already be headed for this folder in the same save. It’s not in the asset store yet, so
  // take its name into account too, or one file would overwrite the other. The code below runs
  // without awaiting anything, so concurrent calls can’t pick the same name
  const item = { file, folder, replace, nameTemplate };
  const pendingFileName = getPendingFileName({ draft, item, defaultLocaleSlug });
  const namesInSave = savingAssetsInSameFolder.map((f) => f.name);
  const plainName = formatFileName(pendingFileName);

  // A file identical to the asset already stored under the name it would get is that asset, e.g.
  // one an earlier save committed before failing on a later commit, which the site data has been
  // reloaded with since. It’s referred to as is, rather than saved again under another name
  // @see https://github.com/sveltia/sveltia-cms/issues/1202
  const storedAsset = hasFileName(namesInSave, plainName)
    ? undefined
    : getAssetsByDirName(resolvedInternalPath).find(
        (asset) => asset.sha === sha && foldFileName(asset.name) === foldFileName(plainName),
      );

  if (storedAsset) {
    reusedAssets?.push({ ...storedAsset, blobURL });
    replaceWithPublicURL(storedAsset.name);

    return;
  }

  const ownName = replace ? plainName : undefined;

  // Only the first of the files with the same name in this save replaces the existing file;
  // another one gets a name of its own, or it would overwrite the first one. Nor can a file replace
  // anything but an asset, e.g. an entry file next to it
  const replacing =
    ownName !== undefined &&
    !hasFileName(namesInSave, ownName) &&
    (hasFileName(assetNamesInSameFolder, ownName) || !hasFileName(takenNamesInSameFolder, ownName));

  let fileName = replacing
    ? ownName
    : formatFileName(pendingFileName, {
        assetNamesInSameFolder: [...takenNamesInSameFolder, ...assetNamesMovingIn, ...namesInSave],
      });

  // A replacing file overwrites the existing asset whose name only differs in case or in the
  // Unicode normalization form, e.g. `Photo.jpg` and `photo.jpg`, rather than being added next to
  // it, as the two would clash on a case-insensitive file system
  const replacedAsset = replacing
    ? getAssetsByDirName(resolvedInternalPath).find(
        (asset) => foldFileName(asset.name) === foldFileName(fileName),
      )
    : undefined;

  if (replacedAsset) {
    fileName = replacedAsset.name;
  }

  const assetPath = resolvedInternalPath ? `${resolvedInternalPath}/${fileName}` : fileName;

  // A file picked in the editor can go to any subfolder the picker browsed to, but the files in a
  // folder the CMS itself is served from are read-only, like they are in the Asset Library
  assertOutsideCmsFolders([assetPath]);

  changes.push(
    replacedAsset
      ? // The SHA of the replaced asset spares a backend looking it up, e.g. Gitea, which needs it
        { action: 'update', path: assetPath, previousSha: replacedAsset.sha, data: file }
      : { action: 'create', path: assetPath, data: file },
  );

  // The metadata of the file, e.g. the credit of a stock photo, goes in a file of its own. It takes
  // the place of one left for the asset being replaced, or by an asset deleted outside the CMS,
  // which is looked up on the pull request branch the entry is saved to, if any, as the file may
  // have been added or changed there since the configured branch
  if (metadata) {
    changes.push(
      ...createMetadataWriteChanges(
        getBranchAssetMetadataFile(
          assetPath,
          getUnpublishedEntryByDraft(draft)?.workflow.pullRequest.files,
        ),
        getAssetMetadataPath(assetPath),
        serializeAssetMetadata(metadata),
      ),
    );
  }

  savingAssets.push({
    ...savingAssetProps,
    blobURL,
    name: fileName,
    path: assetPath,
    sha,
    size: file.size,
    kind: getAssetKind(fileName),
  });

  replaceWithPublicURL(fileName);
};
