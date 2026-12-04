import { getAssetBlobURL } from '$lib/services/assets/info';

/**
 * @import { Asset } from '$lib/types/private';
 */

/**
 * Get the URL of the image to set the focal point on in the Edit Metadata dialog: a repository
 * asset that’s an image, or an image file selected but not saved yet, whose blob URL is the value
 * of the field. A file that can’t be retrieved, e.g. while offline, gives nothing, so the metadata
 * can still be edited without it.
 * @param {object} args Arguments.
 * @param {Asset} [args.asset] Repository asset.
 * @param {File} [args.file] File selected but not saved yet.
 * @param {string} [args.value] Field value: the blob URL of an unsaved file.
 * @returns {Promise<string | undefined>} URL, or `undefined` if there’s no image.
 */
export const getFocalPointImageURL = async ({ asset, file, value }) => {
  if (asset) {
    if (asset.kind !== 'image') {
      return undefined;
    }

    try {
      return await getAssetBlobURL(asset);
    } catch {
      return undefined;
    }
  }

  return file?.type.startsWith('image/') ? value : undefined;
};
