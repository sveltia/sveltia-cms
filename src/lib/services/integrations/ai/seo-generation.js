import { aiServices } from '$lib/services/integrations/ai/chunk';
import { getLanguageName } from '$lib/services/integrations/ai/language';
import { getSelectedSeoModel, requestSeoApiKey } from '$lib/services/integrations/ai/seo-model';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 */

/**
 * What’s requested from an AI model for an SEO field.
 * @typedef {object} SeoGenerationRequest
 * @property {'title' | 'description'} property Property to write.
 * @property {InternalLocaleCode} locale Locale to write it in.
 * @property {string} title Title of the entry, i.e. The value of its identifier field.
 * @property {string} body Body of the entry, as Markdown.
 * @property {[number, number]} [length] Recommended minimum and maximum numbers of characters.
 */

/**
 * Maximum number of characters of the body sent to an AI service. The beginning of a page tells
 * what it is about, and there’s no point in paying for the rest.
 */
const MAX_BODY_LENGTH = 8000;

/**
 * Have the selected AI model write the title or description of an SEO field. The user is asked for
 * an API key if there’s none yet.
 * @param {SeoGenerationRequest} request What to write, from what.
 * @returns {Promise<string | undefined>} Text in the locale, or `undefined` if the user has
 * cancelled.
 * @throws {Error} If the request fails.
 */
export const generateSeoText = async (request) => {
  const apiKey = await requestSeoApiKey();

  if (apiKey === undefined) {
    return undefined;
  }

  // The user may have selected another model along with the key
  const { service, model } = getSelectedSeoModel();
  const { generateSeoTextWithAi } = await aiServices.load();

  return generateSeoTextWithAi({
    service,
    model,
    apiKey,
    request: { ...request, body: request.body.slice(0, MAX_BODY_LENGTH) },
    language: getLanguageName(request.locale),
  });
};
