import { encodeBase64 } from '@sveltia/utils/file';

import { aiServices } from '$lib/services/integrations/ai/chunk';
import { getLanguageName } from '$lib/services/integrations/ai/language';
import { visionModelPreference } from '$lib/services/integrations/ai/vision';
import { transformImage } from '$lib/services/utils/media/image/transform';

/**
 * @import { AiImageInput, AssetFocalPoint, InternalLocaleCode } from '$lib/types/private';
 * @import { InternalImageTransformationOptions, MediaDimensions } from '$lib/types/private';
 */

/**
 * A single thing to get from an image.
 * - `alt` and `description`: text in each of the given locales.
 * - `tags`: tags, with those to choose from, whose label can tell more than the value, e.g. an ID.
 * Others are only given if they’re not `restricted`.
 * - `focus`: focal point.
 * @typedef {{ property: 'alt' | 'description', locales: InternalLocaleCode[] } |
 * { property: 'tags', choices: { label: string, value: string }[], restricted: boolean } |
 * { property: 'focus' }} SingleImageAnalysisRequest
 */

/**
 * What to get from an image: a single thing, or several of them at once, each a different one, so
 * the image is only sent once.
 * @typedef {SingleImageAnalysisRequest |
 * { property: 'all', requests: SingleImageAnalysisRequest[] }} ImageAnalysisRequest
 */

/**
 * Results of several requests at once. Anything the model has failed to give is left out.
 * @typedef {object} CombinedImageAnalysisResult
 * @property {Record<InternalLocaleCode, string>} [alt] Alternative text keyed by locale.
 * @property {Record<InternalLocaleCode, string>} [description] Description keyed by locale.
 * @property {string[]} [tags] Tags.
 * @property {AssetFocalPoint} [focus] Focal point.
 */

/**
 * Result of an image analysis: text keyed by locale, tags, a focal point, or several of them keyed
 * by property, depending on the request.
 * @typedef {Record<InternalLocaleCode, string> | string[] | AssetFocalPoint |
 * CombinedImageAnalysisResult} ImageAnalysisResult
 */

/**
 * Image being analyzed.
 * @typedef {AiImageInput & MediaDimensions} AnalyzedImage
 */

/**
 * Options to convert an image before it’s sent. WebP keeps the transparency of a logo, which would
 * otherwise be drawn on black.
 * @type {InternalImageTransformationOptions}
 */
const IMAGE_OPTIONS = { format: 'webp', quality: 85, nativeOnly: true };

/**
 * Convert an image to what’s sent to an AI service. The metadata of the file, such as the location
 * of a photo, isn’t included.
 * @param {Blob} blob Image.
 * @param {object} [options] Options.
 * @param {number} [options.maxSize] Maximum width and height in pixels. The default is plenty to
 * tell what’s in the image, and small enough for no service to scale it down further, which would
 * shift the coordinates a model gives in pixels.
 * @returns {Promise<AnalyzedImage>} Image.
 * @throws {Error} If the browser can’t decode the image.
 * @see https://platform.claude.com/docs/en/build-with-claude/vision-coordinates
 */
export const prepareImage = async (blob, { maxSize = 1024 } = {}) => {
  const newBlob = await transformImage(blob, {
    ...IMAGE_OPTIONS,
    width: maxSize,
    height: maxSize,
  });

  const bitmap = await createImageBitmap(newBlob);
  const { width, height } = bitmap;

  bitmap.close();

  return { type: newBlob.type, data: await encodeBase64(newBlob), width, height };
};

/**
 * Have the selected AI model describe an image, or find its subject. The user is asked for an API
 * key if there’s none yet. The image is only retrieved after that.
 * @param {() => Promise<Blob>} getImage Function to get the image.
 * @param {ImageAnalysisRequest} request What to get from it.
 * @returns {Promise<ImageAnalysisResult | undefined>} Result, or `undefined` if the user has
 * cancelled.
 * @throws {Error} If the image can’t be retrieved or the request fails.
 */
export const analyzeImage = async (getImage, request) => {
  const selection = await visionModelPreference.request();

  if (!selection) {
    return undefined;
  }

  const locales = (request.property === 'all' ? request.requests : [request]).flatMap((r) =>
    'locales' in r ? r.locales : [],
  );

  const [image, { analyzeImageWithAi }] = await Promise.all([
    getImage().then(prepareImage),
    aiServices.load(),
  ]);

  return analyzeImageWithAi({
    ...selection,
    image,
    request,
    languages: Object.fromEntries(locales.map((locale) => [locale, getLanguageName(locale)])),
  });
};
