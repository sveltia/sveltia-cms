import { CUSTOM_VENDOR, getAiServices } from '$lib/services/integrations/ai';
import { findModel } from '$lib/services/integrations/ai/models';
import { createAiTranslationService } from '$lib/services/integrations/translators/ai-translation';
import google from '$lib/services/integrations/translators/google';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import { AiModel, AiService, TranslationService } from '$lib/types/private';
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

  const services = getAiServices();

  // The ID of a custom endpoint changes when its URLs point to another host, so it’s found by its
  // name then, and its key has to be entered again for the new host
  const service = Object.hasOwn(services, serviceId)
    ? services[serviceId]
    : Object.values(services).find(
        ({ custom, serviceLabel }) =>
          custom &&
          serviceId.startsWith(`${CUSTOM_VENDOR}:`) &&
          // The name ends at the last `@`, as an origin never contains one
          serviceId.slice(CUSTOM_VENDOR.length + 1, serviceId.lastIndexOf('@')) === serviceLabel,
      );

  if (!service) {
    return google;
  }

  const { models, defaultModel } = service;
  // A preference saved before the model could be picked has the service only. A saved model that
  // has been replaced by a newer version gives way to the newest one of the same family, e.g.
  // `claude-haiku-6-5` for `claude-haiku-5-5`, and one that has been removed to the default
  const model = findModel(models, modelId) ?? findModel(models, defaultModel) ?? models[0];

  return getAiTranslationService(service, model);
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
 * Option of the translation service picker.
 * @typedef {object} TranslatorOption
 * @property {string} label Label, e.g. `Claude Haiku 5.5`.
 * @property {string} value Value, which holds the service ID and the model ID, if any.
 */

/**
 * Group of options of the translation service picker.
 * @typedef {object} TranslatorOptionGroup
 * @property {string} [label] Label, e.g. `Anthropic`. The machine translation services come
 * first, in a group without a label.
 * @property {TranslatorOption[]} options Options.
 */

/**
 * Get the value of an option of the translation service picker. A JSON array is used, as an ID can
 * contain any character, e.g. a slash in a model ID.
 * @param {string} serviceId Service ID.
 * @param {string} [modelId] Model ID of an AI service.
 * @returns {string} Value.
 */
export const getTranslatorOptionValue = (serviceId, modelId) =>
  JSON.stringify(modelId ? [serviceId, modelId] : [serviceId]);

/**
 * Get the options of the translation service picker: the machine translation services, then each
 * AI service’s models.
 * @returns {TranslatorOptionGroup[]} Groups.
 */
export const getTranslatorOptionGroups = () => [
  {
    options: Object.entries(machineTranslationServices).map(([serviceId, { serviceLabel }]) => ({
      label: serviceLabel,
      value: getTranslatorOptionValue(serviceId),
    })),
  },
  ...Object.values(getAiServices()).map(({ serviceId, serviceLabel, providerLabel, models }) => ({
    label: providerLabel ?? serviceLabel,
    options: models.map(({ id, name }) => ({
      label: name,
      value: getTranslatorOptionValue(serviceId, id),
    })),
  })),
];

/**
 * Get the value of the option of the translation service selected in the user preferences.
 * @returns {string} Value.
 */
export const getSelectedTranslatorOptionValue = () => {
  const { serviceId, modelId } = translator.current;

  return getTranslatorOptionValue(serviceId, modelId);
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
