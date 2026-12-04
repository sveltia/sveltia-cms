import { postJSON } from '$lib/services/integrations/ai/api';
import { resolveLanguages } from '$lib/services/integrations/translators/google';
import { splitIntoSizedChunks } from '$lib/services/utils/array';
import { getByteSize } from '$lib/services/utils/file';

/**
 * @import { TranslationOptions } from '$lib/types/private';
 */

/**
 * Maximum number of text segments the Cloud Translation API v2 accepts in a request.
 */
const MAX_SEGMENTS_PER_REQUEST = 128;
/**
 * Maximum total size of the texts in a request, in UTF-8 bytes. The API rejects a request larger
 * than 100K bytes, so this leaves room for the rest of the JSON body.
 * @see https://cloud.google.com/translate/quotas
 */
const MAX_BYTES_PER_REQUEST = 90_000;

/**
 * Split the given texts into chunks that each fit in a single API request: at most
 * {@link MAX_SEGMENTS_PER_REQUEST} texts and {@link MAX_BYTES_PER_REQUEST} bytes. A text larger
 * than the byte budget is given a chunk of its own, as a single text can’t be split.
 * @param {string[]} texts Texts.
 * @returns {string[][]} Chunks of texts in the original order.
 */
export const chunkTexts = (texts) =>
  splitIntoSizedChunks(texts, {
    maxItems: MAX_SEGMENTS_PER_REQUEST,
    maxSize: MAX_BYTES_PER_REQUEST,
    getSize: getByteSize,
  });

/**
 * Translate the given text with Google Cloud Translation API using the basic model and HTML format.
 * The texts are sent in as many requests as the API limits require, one after another.
 * @param {string[]} texts Array of original texts.
 * @param {TranslationOptions} options Options.
 * @returns {Promise<string[]>} Translated strings in the original order.
 * @throws {Error} When the source or target locale is not supported or API call fails.
 * @see https://cloud.google.com/translate/docs/basic/translating-text
 * @see https://cloud.google.com/translate/docs/reference/rest/v2/translate
 * @see https://cloud.google.com/docs/authentication/api-keys-use
 */
export const translateWithGoogle = async (texts, { sourceLanguage, targetLanguage, apiKey }) => {
  [sourceLanguage, targetLanguage] = resolveLanguages(sourceLanguage, targetLanguage);

  // Cloud Translation API v2 endpoint
  const url = 'https://translation.googleapis.com/language/translate/v2';
  /** @type {string[]} */
  const results = [];

  // Send the requests one after another rather than at once, not to burst the per-minute quota
  // eslint-disable-next-line no-restricted-syntax
  for (const chunk of chunkTexts(texts)) {
    const requestBody = {
      q: chunk,
      source: sourceLanguage,
      target: targetLanguage,
      format: 'html',
    };

    const { data } = /** @type {{ data: { translations: { translatedText: string }[] } }} */ (
      // eslint-disable-next-line no-await-in-loop
      await postJSON({
        endpoint: url,
        headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
        apiLabel: 'Google Translate',
        body: requestBody,
      })
    );

    // cspell:disable-next-line
    // Decode apostrophes in translated text (e.g., "Aujourd&#39;hui" → "Aujourd'hui")
    results.push(...data.translations.map((t) => t.translatedText.replace(/&#39;/g, "'")));
  }

  return results;
};
