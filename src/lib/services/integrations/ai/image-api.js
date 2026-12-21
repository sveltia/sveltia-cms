/**
 * Requests to the AI services to generate an image.
 * @see https://developers.openai.com/api/reference/resources/images/methods/generate
 * @see https://aistudio.google.com/docs/image-generation?generate-content=true
 */

import { isObject } from '@sveltia/utils/object';

import { postJSON } from '$lib/services/integrations/ai/api';
import { postToGemini } from '$lib/services/integrations/ai/google-api';

/**
 * @import { GeneratedImageFormat } from '$lib/services/assets/image-creation/format';
 * @import { ApiErrorCause } from '$lib/services/integrations/ai/api';
 */

/**
 * Why an image couldn’t be generated: `blocked` if the service’s safety filter has rejected the
 * description or the image, `invalid_key` if the API key isn’t accepted, `quota` if the account has
 * reached a limit or run out of credits, `no_image` if the model has only answered in text, or
 * `failed` for anything else.
 * @typedef {'blocked' | 'invalid_key' | 'quota' | 'no_image' | 'failed'} AiImageErrorType
 */

/**
 * Image generated, or why it couldn’t be. The message comes from the service, in English, and tells
 * the user what to do when it’s something the CMS doesn’t know, e.g. to verify the organization.
 * @typedef {{ blob: Blob, error?: undefined, message?: undefined } | { blob?: undefined, error:
 * AiImageErrorType, message?: string }} AiImageResult
 */

/**
 * Options of a request to generate an image.
 * @typedef {object} AiImageOptions
 * @property {string} serviceId ID of the AI service.
 * @property {string} modelId Model ID.
 * @property {string} apiKey API key.
 * @property {string} prompt Description of the image.
 * @property {GeneratedImageFormat} format Preferred image format. Gemini doesn’t take one.
 * @property {AbortSignal} [signal] Signal to cancel the request.
 */

/**
 * Image formats taken from a service. Others aren’t expected, and an SVG image, which can contain a
 * script, mustn’t be taken as is.
 */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// cspell:ignore SPII
/**
 * Reasons the Gemini API gives for blocking a description or an image.
 * @see https://ai.google.dev/api/generate-content#FinishReason
 */
const GEMINI_BLOCK_REASONS = [
  'BLOCKLIST',
  'IMAGE_PROHIBITED_CONTENT',
  'IMAGE_RECITATION',
  'IMAGE_SAFETY',
  'PROHIBITED_CONTENT',
  'RECITATION',
  'SAFETY',
  'SPII',
];

/**
 * Create the result from a Base64-encoded image.
 * @param {unknown} data Encoded image.
 * @param {unknown} type Media type.
 * @returns {AiImageResult} Result.
 */
const createResult = (data, type) =>
  typeof data === 'string' && data && typeof type === 'string' && IMAGE_TYPES.includes(type)
    ? { blob: new Blob([Uint8Array.fromBase64(data)], { type }) }
    : { error: 'no_image' };

/**
 * Generate an image with OpenAI.
 * @param {AiImageOptions} options Options.
 * @returns {Promise<AiImageResult>} Result.
 * @throws {Error} When the API call fails.
 */
const generateWithOpenAI = async ({ modelId, apiKey, prompt, format, signal }) => {
  const { data } = await postJSON({
    endpoint: 'https://api.openai.com/v1/images/generations',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    apiLabel: 'Images',
    body: {
      model: modelId,
      prompt,
      output_format: format,
      // PNG is always lossless, and the API only takes the option for the others
      ...(format === 'png' ? {} : { output_compression: 90 }),
    },
    signal,
  });

  return createResult(Array.isArray(data) ? data[0]?.b64_json : undefined, `image/${format}`);
};

/**
 * Generate an image with Google Gemini. The model picks the format, which is usually JPEG.
 * @param {AiImageOptions} options Options.
 * @returns {Promise<AiImageResult>} Result.
 * @throws {Error} When the API call fails.
 */
const generateWithGemini = async ({ modelId, apiKey, prompt, signal }) => {
  const { candidates, promptFeedback } = await postToGemini({
    apiKey,
    model: modelId,
    body: { contents: [{ parts: [{ text: prompt }] }] },
    signal,
  });

  const candidate = Array.isArray(candidates) ? candidates[0] : undefined;
  const parts = candidate?.content?.parts;

  // A thinking model can add the drafts it has made
  const image = Array.isArray(parts)
    ? parts.find((part) => isObject(part) && !part.thought && isObject(part.inlineData))
    : undefined;

  if (
    !image &&
    (promptFeedback?.blockReason || GEMINI_BLOCK_REASONS.includes(candidate?.finishReason))
  ) {
    return { error: 'blocked' };
  }

  return createResult(image?.inlineData.data, image?.inlineData.mimeType);
};

/**
 * Functions to generate an image, keyed by service ID.
 * @type {Record<string, (options: AiImageOptions) => Promise<AiImageResult>>}
 */
const GENERATORS = { openai: generateWithOpenAI, 'google-ai': generateWithGemini };

/**
 * Get the reason for a failed request.
 * @param {Partial<ApiErrorCause>} cause Details of the error. Empty if the service couldn’t be
 * reached.
 * @returns {AiImageErrorType} Reason.
 */
const getErrorType = ({ status, code, message = '' }) => {
  if (code === 'moderation_blocked') {
    return 'blocked';
  }

  // The Gemini API answers with 400 to a wrong key, which only the message tells
  if (status === 401 || /API key not valid/i.test(message)) {
    return 'invalid_key';
  }

  return status === 429 ? 'quota' : 'failed';
};

/**
 * Generate an image from a description.
 * @param {AiImageOptions} options Options.
 * @returns {Promise<AiImageResult>} Image, or why it couldn’t be generated.
 * @throws {DOMException} When the request is canceled.
 */
export const generateImage = async (options) => {
  try {
    return await GENERATORS[options.serviceId](options);
  } catch (ex) {
    options.signal?.throwIfAborted();
    // eslint-disable-next-line no-console
    console.error(ex);

    const cause = /** @type {Partial<ApiErrorCause>} */ (/** @type {Error} */ (ex).cause ?? {});

    return { error: getErrorType(cause), message: cause.message || undefined };
  }
};
