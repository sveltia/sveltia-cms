import { getAiServices } from '$lib/services/integrations/ai';
import {
  findAiService,
  getModelOptionGroups,
  getModelOptionValue,
} from '$lib/services/integrations/ai/model-options';
import { pickModel } from '$lib/services/integrations/ai/models';
import { createAiTranslationService } from '$lib/services/integrations/translators/ai-translation';
import google from '$lib/services/integrations/translators/google';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import { AiModel, AiService, TranslationService } from '$lib/types/private';
 * @import { ModelOptionGroup } from '$lib/services/integrations/ai/model-options';
 */

/**
 * Dedicated machine translation services, whose API keys are managed on the Internationalization
 * settings panel. The others are backed by a generic AI service, whose API key is managed on the AI
 * settings panel.
 * @type {Record<string, TranslationService>}
 */
export const machineTranslationServices = { google };

/**
 * Translation services backed by an AI model, cached by the service and model, so the same object
 * is returned as long as the configuration stays the same.
 * @type {WeakMap<AiService, WeakMap<AiModel, TranslationService>>}
 */
const aiTranslationServiceCache = new WeakMap();

/**
 * Get a translation service backed by a model of an AI service.
 * @param {AiService} service AI service.
 * @param {AiModel} model Model.
 * @returns {TranslationService} Translation service.
 */
const getAiTranslationService = (service, model) => {
  let cache = aiTranslationServiceCache.get(service);

  if (!cache) {
    cache = new WeakMap();
    aiTranslationServiceCache.set(service, cache);
  }

  let translationService = cache.get(model);

  if (!translationService) {
    translationService = createAiTranslationService({ service, model });
    cache.set(model, translationService);
  }

  return translationService;
};

/**
 * Get a translation service.
 * @param {string} serviceId Service ID, e.g. `google` or `anthropic`.
 * @param {string} [modelId] Model ID of an AI service. If it isn’t available anymore, the newest
 * model of the same family is used, e.g. `claude-haiku-6-5` for `claude-haiku-5-5`. Default: the
 * service’s default model, or else its first model.
 * @returns {TranslationService} Translation service. Google Cloud Translation if the given service
 * isn’t available, e.g. a custom endpoint removed from the configuration.
 */
export const getTranslationService = (serviceId, modelId) => {
  if (Object.hasOwn(machineTranslationServices, serviceId)) {
    return machineTranslationServices[serviceId];
  }

  const service = findAiService(getAiServices(), serviceId);

  if (!service) {
    return google;
  }

  const { models, defaultModel } = service;
  // A preference saved before the model could be picked has the service only. A saved model that
  // has been replaced by a newer version gives way to the newest one of the same family, e.g.
  // `claude-haiku-6-5` for `claude-haiku-5-5`, and one that has been removed to the default

  return getAiTranslationService(service, pickModel(models, modelId, defaultModel));
};

/**
 * Translation service selected in the user preferences.
 * @type {{ readonly current: TranslationService }}
 */
export const translator = createDerivedState(() => {
  const { defaultTranslationService = 'google', defaultTranslationModel } = prefs;

  return getTranslationService(defaultTranslationService, defaultTranslationModel);
});

/**
 * Get the options of the translation service picker: the machine translation services, then each
 * AI service’s models.
 * @returns {ModelOptionGroup[]} Groups. The machine translation services come first, in a group
 * without a label.
 */
export const getTranslatorOptionGroups = () => [
  {
    options: Object.entries(machineTranslationServices).map(([serviceId, { serviceLabel }]) => ({
      label: serviceLabel,
      value: getModelOptionValue(serviceId),
    })),
  },
  ...getModelOptionGroups(Object.values(getAiServices())),
];

/**
 * Get the value of the option of the translation service selected in the user preferences.
 * @returns {string} Value.
 */
export const getSelectedTranslatorOptionValue = () => {
  const { serviceId, modelId } = translator.current;

  return getModelOptionValue(serviceId, modelId);
};

/**
 * Save the translation service of a picker option as the default in the user preferences.
 * @param {string} value Option value.
 */
export const selectTranslator = (value) => {
  const [serviceId, modelId] = JSON.parse(value);

  prefs.defaultTranslationService = serviceId;
  prefs.defaultTranslationModel = modelId;
};
