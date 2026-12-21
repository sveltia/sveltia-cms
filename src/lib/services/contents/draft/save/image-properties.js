import {
  getImageReplacements,
  isImageSource,
  resolveImageReplacements,
  updateImageReferences,
} from '$lib/services/assets/data/image-references';
import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';
import { getAssetReferences } from '$lib/services/assets/references';
import { GLOBAL_IMAGE_TAG_REGEX } from '$lib/services/contents/fields/rich-text/constants';

/**
 * @import { Asset, AssetReference, Entry, EntryDraft, FileChange } from '$lib/types/private';
 * @import { ImageReplacement } from '$lib/services/assets/data/image-references';
 */

/**
 * Update the size and other properties of the images in an entry about to be saved whose files are
 * replaced in the same commit, as they still describe the previous files.
 * @param {object} args Arguments.
 * @param {ImageReplacement[]} args.replacements Images being replaced.
 * @param {Entry} args.entry Entry to be saved.
 * @param {string} args.collectionName Name of the collection the entry is saved under.
 * @param {string} [args.fileName] Name of the collection file, for a file/singleton collection.
 * @param {(reference: AssetReference, index?: number) => boolean} [args.isNewImage] Function to
 * check whether an image already has the properties of the new file. See
 * {@link updateImageReferences}.
 * @returns {Promise<Entry>} Updated copy, or the same entry if there’s nothing to update.
 */
export const updateImagesInSavingEntry = async ({
  replacements: _replacements,
  entry: savingEntry,
  collectionName,
  fileName,
  isNewImage,
}) => {
  const replacements = resolveImageReplacements(_replacements);

  if (!replacements.length) {
    return savingEntry;
  }

  // A locale turned off has no content
  const entry = {
    ...savingEntry,
    locales: Object.fromEntries(
      Object.entries(savingEntry.locales).filter(([, { content }]) => !!content),
    ),
  };

  const references = (
    await getAssetReferences(
      replacements.map(({ asset }) => getAssetReferenceTarget(asset)),
      { entries: [entry] },
    )
  ).filter(
    (reference) =>
      // An entry can belong to several collections
      reference.collection.name === collectionName &&
      reference.collectionFile?.name === fileName &&
      isImageSource(reference),
  );

  const [updatedEntry] = await updateImageReferences({ replacements, references, isNewImage });

  return updatedEntry
    ? { ...savingEntry, locales: { ...savingEntry.locales, ...updatedEntry.locales } }
    : savingEntry;
};

/**
 * Update the size and other properties of the images in the entry being saved whose file is
 * replaced with one selected elsewhere in the same entry, or in another entry saved along with it,
 * as they still describe the previous file.
 * The image the file was selected for has its properties filled in already, which the user may have
 * changed since, so it’s left alone. It’s told by the blob URL it has in the draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft being saved.
 * @param {EntryDraft['currentValues']} args.draftValues Values of the draft when the save started,
 * as the user can go on editing it in the meantime.
 * @param {Entry} args.savingEntry Entry to be saved.
 * @param {FileChange[]} args.changes Changes to the assets, to be committed along with the entry.
 * @param {Asset[]} args.savingAssets Assets to be saved.
 * @param {ImageReplacement[]} [args.otherReplacements] Images replaced in the entries saved along
 * with the entry.
 * @returns {Promise<Entry>} Updated copy, or the same entry if there’s nothing to update.
 */
export const updateReplacedImages = async ({
  draft,
  draftValues,
  savingEntry,
  changes,
  savingAssets,
  otherReplacements = [],
}) =>
  updateImagesInSavingEntry({
    replacements: [...getImageReplacements({ changes, savingAssets }), ...otherReplacements],
    entry: savingEntry,
    collectionName: draft.collectionName,
    fileName: draft.fileName,
    /**
     * Check whether an image is the one the new file was selected for.
     * @param {AssetReference} reference Field holding the image.
     * @param {number} [index] Position among the `<img>` elements if the field holds a body, which
     * is the same in the draft.
     * @returns {boolean} Result.
     */
    isNewImage: ({ locale, keyPath }, index) => {
      const value = draftValues[locale][keyPath];

      const image =
        index === undefined ? value : [...value.matchAll(GLOBAL_IMAGE_TAG_REGEX)][index][0];

      return image.includes('blob:');
    },
  });
