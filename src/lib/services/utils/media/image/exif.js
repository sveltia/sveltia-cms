import { loadModule } from '$lib/services/app/dependencies';
import { getAssetBlob } from '$lib/services/assets/info';
import { toFixed } from '$lib/services/utils/number';

/**
 * @import { Asset, AssetKind, GeoCoordinates } from '$lib/types/private';
 */

/**
 * Data extracted from EXIF.
 * @typedef {object} ExifData
 * @property {Date | undefined} createdDate Date and time the photo was taken.
 * @property {GeoCoordinates | undefined} coordinates GPS coordinates.
 */

/**
 * Read the timestamp and coordinates (latitude/longitude) from EXIF data of an image file.
 * @param {Blob} blob Image file.
 * @returns {Promise<ExifData>} Data. Each property is `undefined` if the file doesn’t have it.
 * @see https://github.com/MikeKovarik/exifr
 * @todo Extract more EXIF metadata, such as camera model, exposure time, etc.
 */
export const readExifData = async (blob) => {
  /** @type {Record<string, any>} */
  let exif = {};

  try {
    /** @type {import('exifr')} */
    const { parse } = await loadModule('exifr', 'dist/lite.esm.mjs');

    exif = (await parse(blob)) ?? {};
  } catch {
    // EXIF is optional metadata, so a failed CDN load — due to a network issue or an ad blocker —
    // or an unparsable file shouldn’t block the caller
  }

  const { latitude, longitude, DateTimeOriginal, CreateDate: timestamp = DateTimeOriginal } = exif;

  return {
    // A device without a clock writes zeros, which are read as a date in 1899
    createdDate:
      timestamp instanceof Date && timestamp.getFullYear() >= 1900 ? timestamp : undefined,
    // Likewise, a device without a GPS fix may write zeros, which are a point in the ocean
    coordinates:
      Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude || longitude)
        ? { latitude: toFixed(latitude, 7), longitude: toFixed(longitude, 7) }
        : undefined,
  };
};

/**
 * Extract the timestamp and coordinates (latitude/longitude) from EXIF data of an image asset.
 * @param {Asset} asset Asset object.
 * @param {AssetKind} kind Media type: `image`, `video` or `audio`.
 * @returns {Promise<ExifData>} Data. Each property is `undefined` if the asset is not an image or
 * does not have EXIF data.
 */
export const extractExifData = async (asset, kind) => {
  const blob = kind === 'image' ? await getAssetBlob(asset) : null;

  return blob ? readExifData(blob) : { createdDate: undefined, coordinates: undefined };
};
