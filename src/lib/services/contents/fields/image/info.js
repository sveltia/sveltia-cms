import { sleep } from '@sveltia/utils/misc';

import { getAssetBlob, getAssetBlobURL } from '$lib/services/assets/info';
import { getCurrentStorableValue } from '$lib/services/contents/fields/date-time/value';
import {
  EXIF_IMAGE_PROPERTY_NAMES,
  getImageProperty,
} from '$lib/services/contents/fields/image/properties';
import { getImageFile, getImageSubFields } from '$lib/services/contents/fields/image/target';
import { getOrCreate } from '$lib/services/utils/cache';
import { getSourceInfo } from '$lib/services/utils/media';
import { readExifData } from '$lib/services/utils/media/image/exif';
import { getSourceFile } from '$lib/services/utils/media/image/source-file';
import { getViewBoxSize } from '$lib/services/utils/media/image/svg';

/**
 * @import {
 * AssetMetadata,
 * EntryDraft,
 * GeoCoordinates,
 * InternalLocaleCode,
 * MediaDimensions,
 * } from '$lib/types/private';
 * @import { DateTimeField, Field } from '$lib/types/public';
 * @import { ImageFile, ImageTarget } from '$lib/services/contents/fields/image/target';
 */

/**
 * What’s known about an image that has just been selected.
 * @typedef {object} ImageInfo
 * @property {AssetMetadata} [metadata] Metadata of the asset, if any.
 * @property {AssetMetadata} [previousMetadata] Metadata of the image selected before, if any.
 * @property {string} [previousCredit] Credit the image selected before came with, if any.
 * @property {string} [credit] Credit of a stock photo.
 * @property {MediaDimensions} [dimensions] Size in pixels.
 * @property {Date} [createdDate] Date and time the photo was taken.
 * @property {GeoCoordinates} [coordinates] GPS coordinates of where the photo was taken.
 */

/**
 * Time to wait for an image to be measured, in milliseconds. An image on an external location may
 * never finish loading, and the field can’t be used, nor the entry saved, until then.
 */
const RETRIEVAL_TIMEOUT = 10_000;
/**
 * Credits of the stock photos selected in each draft, keyed by source, and by original file. The
 * credit isn’t kept with the file unless the `metadata` media library option is enabled, but it has
 * to be told apart from one the user has written when the photo is replaced, and still applies when
 * the photo is selected again, or a copy of it edited in the Edit Image dialog.
 * @type {WeakMap<EntryDraft, Map<unknown, string>>}
 */
const stockCredits = new WeakMap();

/**
 * Get the size of an image.
 * @param {ImageFile} image Image.
 * @returns {Promise<MediaDimensions | undefined>} Size, or `undefined` if the image can’t be
 * loaded.
 */
export const getImageDimensions = async ({ url, file, asset }) => {
  const blob = file ?? (asset ? await getAssetBlob(asset) : undefined);
  const src = asset ? await getAssetBlobURL(asset) : url;
  const viewBoxSize = blob?.type === 'image/svg+xml' ? await getViewBoxSize(blob) : undefined;

  const { width, height } =
    viewBoxSize ?? (src ? (await getSourceInfo(src, 'image')).dimensions : undefined) ?? {};

  return width && height ? { width: Math.round(width), height: Math.round(height) } : undefined;
};

/**
 * Collect what the properties of an image are filled in with. Only what the field asks for is
 * looked up, as the image may have to be downloaded for it. Anything that can’t be retrieved, e.g.
 * while offline, or in a reasonable time, is left out rather than failing the selection.
 * @param {ImageTarget} target Target, still holding the previous image or none.
 * @param {object} args Arguments.
 * @param {unknown} args.value New source.
 * @param {unknown} [args.previousValue] Source before the selection.
 * @param {File} [args.originalFile] File the user has selected, before any transformation, which
 * drops the Exif data.
 * @param {string} [args.credit] Credit of a stock photo.
 * @returns {Promise<ImageInfo>} Info.
 */
export const getImageInfo = async (target, { value, previousValue, originalFile, credit }) => {
  const properties = new Set(getImageSubFields(target).map(getImageProperty));
  const image = getImageFile(target, value);
  const file = originalFile ?? image.file;
  const sourceFile = file ? getSourceFile(file) : undefined;

  /**
   * Run a function, ignoring an error, and giving up on it after a while.
   * @template T
   * @param {boolean} needed Whether the result is needed.
   * @param {() => Promise<T>} func Function.
   * @returns {Promise<T | undefined>} Result, if any.
   */
  const retrieve = async (needed, func) => {
    if (!needed) {
      return undefined;
    }

    try {
      return await Promise.race([func(), sleep(RETRIEVAL_TIMEOUT).then(() => undefined)]);
    } catch {
      return undefined;
    }
  };

  const [dimensions, exif] = await Promise.all([
    retrieve(properties.has('width') || properties.has('height'), () => getImageDimensions(image)),
    retrieve(
      EXIF_IMAGE_PROPERTY_NAMES.some((name) => properties.has(name)),
      async () => {
        const blob = sourceFile ?? (image.asset ? await getAssetBlob(image.asset) : undefined);

        return blob ? readExifData(blob) : undefined;
      },
    ),
  ]);

  const credits = getOrCreate(stockCredits, target.draft, () => new Map());
  const stockCredit = credit || credits.get(value) || credits.get(sourceFile);

  if (stockCredit) {
    credits.set(value, stockCredit);

    if (sourceFile) {
      credits.set(sourceFile, stockCredit);
    }
  }

  return {
    metadata: image.metadata,
    previousMetadata: getImageFile(target, previousValue).metadata,
    previousCredit: credits.get(previousValue),
    credit: stockCredit,
    dimensions,
    createdDate: exif?.createdDate,
    coordinates: exif?.coordinates,
  };
};

/**
 * Get the value of a property that tells about the image file itself, in the form it’s saved.
 * @param {Field} subField Subfield holding the property.
 * @param {Pick<ImageInfo, 'dimensions' | 'createdDate' | 'coordinates'>} info What’s known about
 * the file.
 * @param {InternalLocaleCode} locale Locale the value is saved in.
 * @returns {number | string | undefined} Value, or `undefined` if it’s unknown, or for any other
 * property.
 */
export const getFilePropertyValue = (
  subField,
  { dimensions, createdDate, coordinates },
  locale,
) => {
  const property = getImageProperty(subField);

  if (property === 'width' || property === 'height') {
    return dimensions?.[property];
  }

  if (property === 'latitude' || property === 'longitude') {
    return coordinates?.[property];
  }

  if (property === 'created_date' && createdDate) {
    return getCurrentStorableValue(/** @type {DateTimeField} */ (subField), {
      date: createdDate,
      includeSeconds: true,
      locale,
    });
  }

  return undefined;
};
