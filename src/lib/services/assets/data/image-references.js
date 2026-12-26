import { getCustomImageComponent, updateBody } from '$lib/services/assets/data/image-bodies';
import { isImageFieldSource, updateImageField } from '$lib/services/assets/data/image-fields';
import { getAssetMetadata } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { getFileInfo } from '$lib/services/contents/fields/image/info';
import { getOrCreate } from '$lib/services/utils/cache';
import { readExifData } from '$lib/services/utils/media/image/exif';
import { getSourceFile } from '$lib/services/utils/media/image/source-file';

/**
 * @import {
 * Asset,
 * AssetReference,
 * Entry,
 * FileChange,
 * } from '$lib/types/private';
 * @import { NewImageInfo } from '$lib/services/assets/data/image-values';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Image or video file being replaced.
 * @typedef {object} ImageReplacement
 * @property {Asset} asset Asset.
 * @property {File} file New file.
 */

/**
 * Collect what the properties of a new image file are updated with.
 * @param {ImageReplacement} replacement Image being replaced.
 * @param {boolean} clearMetadata Whether the metadata of the asset is being deleted.
 * @returns {Promise<NewImageInfo>} Info.
 */
const getNewImageInfo = async ({ asset, file }, clearMetadata) => {
  const url = URL.createObjectURL(file);

  try {
    if (asset.kind === 'video') {
      return await getFileInfo({ url }, 'video');
    }

    const [{ dimensions }, { createdDate, coordinates }] = await Promise.all([
      getFileInfo({ url, file }, 'image'),
      // A converted image has no Exif data
      readExifData(getSourceFile(file)),
    ]);

    return {
      dimensions,
      createdDate,
      coordinates,
      clearedFocus: clearMetadata ? getAssetMetadata(asset)?.focus : undefined,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * Get the images and videos being replaced in a commit.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes Changes to be committed.
 * @param {Asset[]} args.savingAssets Assets to be saved.
 * @returns {ImageReplacement[]} Images.
 */
export const getImageReplacements = ({ changes, savingAssets }) => {
  const files = new Map(
    changes.flatMap(({ action, path, data }) =>
      action === 'update' && data instanceof File ? [[path, data]] : [],
    ),
  );

  return savingAssets.flatMap((asset) => {
    const file = ['image', 'video'].includes(asset.kind) ? files.get(asset.path) : undefined;

    return file ? [{ asset, file }] : [];
  });
};

/**
 * Get the images being replaced with the assets they’re stored as. A file can be uploaded through a
 * parent of the asset’s own folder, while the entries refer to the asset by the public path of its
 * own.
 * @param {ImageReplacement[]} replacements Images being replaced.
 * @returns {ImageReplacement[]} Images.
 */
export const resolveImageReplacements = (replacements) =>
  replacements.map(({ asset, file }) => ({
    asset: allAssets.current.find(({ path }) => path === asset.path) ?? asset,
    file,
  }));

/**
 * Check whether the given field holds the source of an image along with its other properties: an
 * Image field with the `fields` option, or a Markdown or RichText field with the `image_fields`
 * option.
 * @param {AssetReference} reference Reference to an asset.
 * @returns {boolean} Result.
 */
export const isImageSource = ({ fieldConfig }) =>
  isImageFieldSource(fieldConfig) || !!getCustomImageComponent(fieldConfig);

/**
 * Update the properties saved along with some images whose files are being replaced, in copies of
 * the entries using them.
 * @param {object} args Arguments.
 * @param {ImageReplacement[]} args.replacements Images being replaced.
 * @param {AssetReference[]} args.references Fields holding the source of any of them, which refer
 * to them by index.
 * @param {ImageEdit} [args.edit] What has been done to the image, if it’s been edited.
 * @param {boolean} [args.clearMetadata] Whether the metadata of the assets is being deleted.
 * @param {(reference: AssetReference, index?: number) => boolean} [args.isNewImage] Function to
 * check whether an image already has the properties of the new file, so it’s left alone. The index
 * is the position among the `<img>` elements if the field holds a body.
 * @returns {Promise<Entry[]>} Copies of the entries that have changed.
 */
export const updateImageReferences = async ({
  replacements,
  references: _references,
  edit,
  clearMetadata = false,
  isNewImage = () => false,
}) => {
  const references = _references.filter(
    (reference) => !(isImageFieldSource(reference.fieldConfig) && isNewImage(reference)),
  );

  // Only the images in use have to be loaded
  const infoMap = new Map(
    await Promise.all(
      [...new Set(references.flatMap(({ targetIndexes }) => targetIndexes))].map(
        async (index) =>
          /** @type {[number, NewImageInfo]} */ ([
            index,
            await getNewImageInfo(replacements[index], clearMetadata),
          ]),
      ),
    ),
  );

  /** @type {Map<Entry, Entry>} */
  const copies = new Map();
  /** @type {Set<Entry>} */
  const changedEntries = new Set();

  references.forEach((reference) => {
    const { entry, targetIndexes, fieldConfig } = reference;
    const copy = getOrCreate(copies, entry, () => structuredClone(entry));
    const args = { reference, entry: copy, edit, clearMetadata };

    const changed = isImageFieldSource(fieldConfig)
      ? // The source of an image refers to a single file
        updateImageField({
          ...args,
          info: /** @type {NewImageInfo} */ (infoMap.get(targetIndexes[0])),
        })
      : updateBody({
          ...args,
          // eslint-disable-next-line jsdoc/require-jsdoc
          getInfo: (path, index) =>
            isNewImage(reference, index)
              ? undefined
              : infoMap.get(replacements.findIndex((r) => r.asset.path === path)),
        });

    if (changed) {
      changedEntries.add(copy);
    }
  });

  return [...changedEntries];
};
