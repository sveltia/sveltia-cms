/**
 * Shared utilities for translation services.
 */

import { getLocaleLabel } from '$lib/services/contents/i18n';
import { aiServices } from '$lib/services/integrations/translators/chunk';

/**
 * @import {
 * AiModel,
 * AiService,
 * LanguagePair,
 * TranslationOptions,
 * TranslationService,
 * } from '$lib/types/private';
 */

/**
 * Normalize a locale code to a language label in English that AI services can understand.
 * @param {string} locale Locale code, e.g., 'en', 'fr-FR', 'zh-CN'.
 * @returns {string | undefined} Normalized language label, e.g., 'English', 'French', 'Chinese'.
 */
export const normalizeLanguage = (locale) => getLocaleLabel(locale, { displayLocale: 'en' });

/**
 * Create the functions to check and resolve the language pair of a translation service.
 * @param {(locale: string) => string | undefined} normalize Function to normalize a locale code to
 * what the service understands, which returns `undefined` for an unsupported locale.
 * @returns {{
 * availability: (languages: LanguagePair) => Promise<boolean>,
 * resolveLanguages: (sourceLanguage: string, targetLanguage: string) => [string, string],
 * }} `availability` checks if both the source and target languages are supported, and
 * `resolveLanguages` normalizes them, throwing when either is not supported.
 */
export const createLanguageResolver = (normalize) => ({
  /**
   * Check if the given source and target languages are supported.
   * @param {LanguagePair} languages Language pair.
   * @returns {Promise<boolean>} Result.
   */
  availability: async ({ sourceLanguage, targetLanguage }) =>
    !!normalize(sourceLanguage) && !!normalize(targetLanguage),
  /**
   * Normalize the given source and target languages.
   * @param {string} sourceLanguage Source locale code.
   * @param {string} targetLanguage Target locale code.
   * @returns {[string, string]} Normalized source and target languages.
   * @throws {Error} When the source or target locale is not supported.
   */
  resolveLanguages: (sourceLanguage, targetLanguage) => {
    const source = normalize(sourceLanguage);
    const target = normalize(targetLanguage);

    if (!source) {
      throw new Error('Source locale is not supported.');
    }

    if (!target) {
      throw new Error('Target locale is not supported.');
    }

    return [source, target];
  },
});

/**
 * Check if the given source and target languages are supported, or resolve their names, throwing
 * when either is not supported.
 */
export const { availability, resolveLanguages: resolveLanguageNames } =
  createLanguageResolver(normalizeLanguage);

/**
 * Create a translation service backed by a model of an AI service. Every AI model supports
 * Markdown content and preserves formatting. As a translation needs no reasoning, the model is
 * asked to reason as little as it can, and to answer in JSON where the API supports it.
 * @param {object} args Arguments.
 * @param {AiService} args.service AI service.
 * @param {AiModel} args.model Model to use for translation.
 * @returns {TranslationService} Translation service.
 */
export const createAiTranslationService = ({ service, model }) => {
  const {
    serviceId,
    serviceLabel,
    apiLabel,
    developerURL,
    apiKeyURL,
    apiKeyPattern,
    apiKeyRequired,
  } = service;

  return {
    serviceId,
    serviceLabel,
    apiLabel,
    developerURL,
    apiKeyURL,
    apiKeyPattern,
    apiKeyRequired,
    modelId: model.id,
    markdownSupported: true,
    availability,
    /**
     * Translate the given texts using the AI model. See `translateWithAi()` in
     * `ai-translation-api.js`.
     * @param {string[]} texts Original texts.
     * @param {TranslationOptions} options Options.
     * @returns {Promise<string[]>} Translated strings in the original order.
     */
    translate: async (texts, options) =>
      (await aiServices.load()).translateWithAi({ service, model }, texts, options),
  };
};
