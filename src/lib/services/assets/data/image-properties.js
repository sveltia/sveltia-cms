import {
  isImageSource,
  resolveImageReplacements,
  updateImageReferences,
} from '$lib/services/assets/data/image-references';
import { collectEntryChanges } from '$lib/services/assets/data/move';
import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';
import { getAssetReferences } from '$lib/services/assets/references';
import { isEntryReadonly } from '$lib/services/contents/entry/readonly';
import { getOrCreate } from '$lib/services/utils/cache';
import { getEntryIdsInPullRequests } from '$lib/services/workflow';

/**
 * @import { AssetReference, Entry, FileChange } from '$lib/types/private';
 * @import { ImageReplacement } from '$lib/services/assets/data/image-references';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Find the fields holding the source of any of the given images along with its other properties, in
 * the entries that can be updated. A read-only entry is skipped rather than blocking the change, as
 * nothing breaks in it. So is an entry being edited in a pull request, which could otherwise no
 * longer be merged because of a conflict.
 * @param {ImageReplacement[]} replacements Images being replaced.
 * @param {Entry[]} savingEntries Entries saved in the same commit, which are left alone.
 * @returns {Promise<AssetReference[]>} Fields. One in an entry that belongs to several collections
 * is listed once.
 */
const findImageSources = async (replacements, savingEntries) => {
  const savingEntryIds = new Set(savingEntries.map(({ id }) => id));

  const references = (
    await getAssetReferences(replacements.map(({ asset }) => getAssetReferenceTarget(asset)))
  ).filter(
    (reference) =>
      isImageSource(reference) &&
      !savingEntryIds.has(reference.entry.id) &&
      !isEntryReadonly(reference.entry),
  );

  // Most sites don’t have any, so there’s no need to wait for the pull requests
  if (!references.length) {
    return [];
  }

  const entryIdsInPullRequests = await getEntryIdsInPullRequests();
  /** @type {Map<string, AssetReference>} */
  const sources = new Map();

  references.forEach((reference) => {
    const { entry, locale, keyPath } = reference;

    if (!entryIdsInPullRequests.has(entry.id)) {
      getOrCreate(sources, [entry.id, locale, keyPath].join('\0'), () => reference);
    }
  });

  return [...sources.values()];
};

/**
 * Collect the changes to the entries using some images whose files are being replaced, e.g. with a
 * cropped copy, so the properties saved along with the image, with the `fields` option of the Image
 * field, still describe it. The size follows the new file, and the focal point stays over the same
 * spot of an edited image, also for the images in a Markdown or RichText body, with the
 * `image_fields` option. The text is left alone. See {@link findImageSources} for the entries that
 * are skipped.
 * @param {ImageReplacement[]} _replacements Images being replaced.
 * @param {object} [options] Options.
 * @param {ImageEdit} [options.edit] What has been done to the image, if it’s been edited.
 * @param {boolean} [options.clearMetadata] Whether the metadata of the assets is being deleted.
 * @param {Entry[]} [options.savingEntries] Entries saved in the same commit, which are left alone.
 * @returns {Promise<{ changes: FileChange[], savingEntries: Entry[] }>} Changes to the entries’
 * files, and the entries to be saved. Both are empty if there’s nothing to update.
 */
export const collectImagePropertyChanges = async (
  _replacements,
  { edit, clearMetadata, savingEntries = [] } = {},
) => {
  const replacements = resolveImageReplacements(_replacements);

  if (!replacements.length) {
    return { changes: [], savingEntries: [] };
  }

  const references = await findImageSources(replacements, savingEntries);

  return collectEntryChanges(
    await updateImageReferences({ replacements, references, edit, clearMetadata }),
  );
};
