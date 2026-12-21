import { getAssetsByDirName, getTakenNamesInDir } from '$lib/services/assets';
import { assetUpdatesToast, refreshFocusedAssets } from '$lib/services/assets/data';
import { collectImagePropertyChanges } from '$lib/services/assets/data/image-properties';
import { getImageReplacements } from '$lib/services/assets/data/image-references';
import { formatFileName } from '$lib/services/assets/file-name';
import { getAssetKind } from '$lib/services/assets/kinds';
import { getAssetMetadataFile } from '$lib/services/assets/metadata';
import { createMetadataDeleteChange } from '$lib/services/assets/metadata-changes';
import { assertOutsideCmsFolders } from '$lib/services/assets/reserved';
import { getUploadDirPath } from '$lib/services/assets/subfolders';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { isPublishingCommit } from '$lib/services/backends/git/shared/integration';
import { saveChanges } from '$lib/services/backends/save';
import { UPDATE_TOAST_DEFAULT_STATE } from '$lib/services/contents/collection/data';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import { createPath, foldFileName } from '$lib/services/utils/file';
import { hasPendingEdit } from '$lib/services/workflow/asset-branch';
import { isAssetReviewRequired } from '$lib/services/workflow/asset-review';
import { saveAssetRequest } from '$lib/services/workflow/operations';

/**
 * @import {
 * Asset,
 * CommitAction,
 * CommitOptions,
 * Entry,
 * FileChange,
 * UploadingAssets,
 * } from '$lib/types/private';
 */

/**
 * Create a list of file objects to be uploaded, ensuring that names are unique and sanitized. A
 * file that overwrites an existing asset — because the user picked that asset to be replaced, or
 * because they chose to overwrite a same-named file — takes over the asset’s name and path.
 * @param {UploadingAssets} uploadingAssets Assets to be uploaded.
 * @returns {{
 * action: CommitAction, name: string, path: string, previousSha?: string, file: File
 * }[]} An array of objects representing the files to be uploaded, each containing the action type,
 * name, path, the blob SHA of the replaced asset if any, and file object.
 */
export const createFileList = (uploadingAssets) => {
  const { files, originalAssets, replaceDuplicates = false } = uploadingAssets;
  const { slugify_filename: slugificationEnabled = false } = getDefaultMediaLibraryOptions().config;
  const dirPath = getUploadDirPath(uploadingAssets);
  const assetsInSameFolder = dirPath !== undefined ? getAssetsByDirName(dirPath) : [];
  // A file is never named after an entry file or a subfolder there either
  const assetNamesInSameFolder = dirPath !== undefined ? getTakenNamesInDir(dirPath) : [];
  // Folded names, so each file is checked against the folder without folding every name again
  const foldedNamesInSameFolder = new Set(assetNamesInSameFolder.map(foldFileName));
  /** @type {Map<string, Asset>} */
  const assetsByFoldedName = new Map();
  /** @type {Set<string>} */
  const namesInBatch = new Set();

  assetsInSameFolder.forEach((asset) => {
    const name = foldFileName(asset.name);

    if (!assetsByFoldedName.has(name)) {
      assetsByFoldedName.set(name, asset);
    }
  });

  return files.map((file, index) => {
    // The user picked this asset to be replaced, so the file takes over its name and path even
    // when it’s called something else. Failing that, an ordinary upload overwrites an existing
    // file of the same name when the user chose to replace it — but only the first of the files
    // with that name in the batch, e.g. two `photo.png` files from different subfolders of a
    // dropped folder; another one gets a name of its own, or it would overwrite the first one.
    const foldedFileName = foldFileName(file.name);

    const replacedAsset =
      originalAssets?.[index] ??
      (replaceDuplicates && !namesInBatch.has(foldedFileName)
        ? assetsByFoldedName.get(foldedFileName)
        : undefined);

    const fileName =
      replacedAsset?.name ??
      formatFileName(file.name, {
        slugificationEnabled,
        assetNamesInSameFolder,
        foldedNamesInSameFolder,
      });

    const foldedName = foldFileName(fileName);

    if (!foldedNamesInSameFolder.has(foldedName)) {
      assetNamesInSameFolder.push(fileName);
      foldedNamesInSameFolder.add(foldedName);
    }

    namesInBatch.add(foldedName);

    return {
      action: /** @type {CommitAction} */ (replacedAsset ? 'update' : 'create'),
      name: fileName,
      path: replacedAsset?.path ?? createPath([dirPath, fileName]),
      // The SHA of the replaced asset spares a backend looking it up, e.g. Gitea, which needs it
      previousSha: replacedAsset?.sha,
      file,
    };
  });
};

/**
 * Update the asset stores with new assets, ensuring that focused and overlaid assets are refreshed,
 * and displays a toast notification about the asset updates.
 * @param {object} args Arguments.
 * @param {number} args.count The number of files that were updated.
 * @param {CommitOptions} args.options Options the files were committed with.
 * @param {boolean} [args.submitted] Whether the files were saved to a pull request to be reviewed
 * rather than committed to the configured branch.
 */
export const updateStores = ({ count, options, submitted = false }) => {
  refreshFocusedAssets((asset) => asset.path);

  assetUpdatesToast.current = {
    ...UPDATE_TOAST_DEFAULT_STATE,
    saved: !submitted,
    submitted,
    published: !submitted && isPublishingCommit(options),
    count,
  };
};

/**
 * Prepare files to be saved to a repository folder, named as {@link createFileList} names them:
 * the assets they become and the changes that commit them.
 * @param {UploadingAssets} uploadingAssets Files to be saved.
 * @returns {{ savingAssets: Asset[], changes: FileChange[] }} Assets and changes, in the same
 * order as the files.
 * @throws {Error} When a file would be saved in a folder the CMS is served from.
 */
export const prepareAssetChanges = (uploadingAssets) => {
  const { folder } = uploadingAssets;
  const fileList = createFileList(uploadingAssets);

  assertOutsideCmsFolders(fileList.map(({ path }) => path));

  // The metadata of a replaced asset is kept, as a replacement is often the same photo cropped or
  // optimized, unless the user chose to clear it
  const metadataChanges = uploadingAssets.clearMetadata
    ? fileList.flatMap(({ action, path }) => {
        const file = action === 'update' ? getAssetMetadataFile(path) : undefined;

        return file ? [createMetadataDeleteChange(file)] : [];
      })
    : (uploadingAssets.metadataChanges ?? []);

  return {
    savingAssets: fileList.map(
      ({ name, path, file }) =>
        /** @type {Asset} */ ({ name, path, size: file.size, kind: getAssetKind(name), folder }),
    ),
    changes: [
      ...fileList.map(({ action, path, previousSha, file }) => ({
        action,
        path,
        previousSha,
        data: file,
      })),
      ...metadataChanges,
    ],
  };
};

/**
 * Commit the given changes to the configured branch, or save them to a pull request to be reviewed
 * when the target folder requires it. The entries rewritten along with a replaced image would have
 * to be reviewed with it, which a pull request of assets alone can’t hold yet, so they aren’t
 * committed unreviewed instead.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes Changes to the assets.
 * @param {Asset[]} args.savingAssets Assets being saved.
 * @param {FileChange[]} args.entryChanges Changes to the entries holding the properties of an
 * image being replaced.
 * @param {Entry[]} args.savingEntries Entries being saved.
 * @param {UploadingAssets} args.uploadingAssets Assets to be uploaded.
 * @param {CommitOptions} args.options Options for the backend handler.
 * @returns {Promise<boolean>} Whether the changes were saved for review rather than committed.
 * @throws {Error} When a review is required but the entries have to change as well.
 */
const commitAssets = async ({
  changes,
  savingAssets,
  entryChanges,
  savingEntries,
  uploadingAssets,
  options,
}) => {
  if (!isAssetReviewRequired(uploadingAssets.folder)) {
    await saveChanges({
      changes: [...changes, ...entryChanges],
      savingAssets,
      ...(savingEntries.length ? { savingEntries } : {}),
      options,
    });

    return false;
  }

  // A file with a deletion or a metadata edit waiting for review isn’t replaced before that is
  // published or discarded, or the same pull request would hold both
  if (savingAssets.some(hasPendingEdit)) {
    throw createLocalizedError('The file has changes waiting for review.', 'assets_pending_change');
  }

  if (entryChanges.length) {
    throw createLocalizedError(
      'The replacement changes entries, which cannot be reviewed from the Asset Library yet.',
      'assets_replacement_needs_direct_changes',
    );
  }

  await saveAssetRequest({ changes, savingAssets, options });

  return true;
};

/**
 * Upload/save the given assets to the backend, along with the entries holding the size and other
 * properties of an image being replaced. Under Editorial Workflow, the assets are saved to a pull
 * request of their own unless the `direct_asset_changes` option says otherwise.
 * @param {UploadingAssets} uploadingAssets Assets to be uploaded.
 * @param {CommitOptions} options Options for the backend handler.
 */
export const saveAssets = async (uploadingAssets, options) => {
  const { savingAssets, changes } = prepareAssetChanges(uploadingAssets);
  const { imageEdit: edit, clearMetadata } = uploadingAssets;

  const { changes: entryChanges, savingEntries } = await collectImagePropertyChanges(
    getImageReplacements({ changes, savingAssets }),
    { edit, clearMetadata },
  );

  const submitted = await commitAssets({
    changes,
    savingAssets,
    entryChanges,
    savingEntries,
    uploadingAssets,
    options,
  });

  updateStores({ count: uploadingAssets.files.length, options, submitted });
};
