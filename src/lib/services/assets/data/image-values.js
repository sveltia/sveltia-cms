import { getFocalPointInRegion, parseFocalPoint } from '$lib/services/assets/focal-point';
import { getFilePropertyValue } from '$lib/services/contents/fields/image/info';
import {
  EXIF_IMAGE_PROPERTY_NAMES,
  getEmptyImagePropertyValue,
  getImageProperty,
} from '$lib/services/contents/fields/image/properties';

/**
 * @import { AssetFocalPoint, GeoCoordinates, MediaDimensions } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * What’s known about a new image file.
 * @typedef {object} NewImageInfo
 * @property {MediaDimensions} [dimensions] Size in pixels, if the file can be measured.
 * @property {number} [duration] Length of a video in whole seconds, if it’s known.
 * @property {Date} [createdDate] Date and time the photo was taken, if the file has it.
 * @property {GeoCoordinates} [coordinates] GPS coordinates of where the photo was taken, if the
 * file has them.
 * @property {AssetFocalPoint} [clearedFocus] Focal point in the metadata being deleted, if any.
 */

/**
 * Get the new value of a property saved along with an image whose file is being replaced.
 * @param {object} args Arguments.
 * @param {Field} args.subField Subfield holding the property.
 * @param {any} args.value Current value: an object for the focal point.
 * @param {string} args.locale Locale.
 * @param {NewImageInfo} args.info What’s known about the new file.
 * @param {ImageEdit} [args.edit] What has been done to the image, if it’s been edited.
 * @param {boolean} args.clearMetadata Whether the metadata of the asset is being deleted.
 * @returns {any} New value, or `undefined` to leave the property alone.
 */
export const getNewValue = ({ subField, value, locale, info, edit, clearMetadata }) => {
  const property = getImageProperty(subField);

  if (property === 'focus') {
    const { clearedFocus } = info;
    const focus = parseFocalPoint(value);

    if (focus && edit) {
      return getFocalPointInRegion(focus, edit) ?? null;
    }

    // A point the user has set in the entry is kept, like any text they have written
    return focus && focus.x === clearedFocus?.x && focus.y === clearedFocus.y ? null : undefined;
  }

  if (property && EXIF_IMAGE_PROPERTY_NAMES.includes(property)) {
    // An edited image is still the same photo, while the metadata is deleted when it’s replaced
    // with another photo, rather than an optimized copy
    if (edit) {
      return undefined;
    }

    return (
      getFilePropertyValue(subField, info, locale) ??
      (clearMetadata ? getEmptyImagePropertyValue(property) : undefined)
    );
  }

  return getFilePropertyValue(subField, info, locale);
};
