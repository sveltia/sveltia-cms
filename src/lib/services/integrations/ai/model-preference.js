import {
  getModelOptionGroups,
  getModelOptionValue,
  getPreferredModel,
} from '$lib/services/integrations/ai/model-options';
import { getApiKey } from '$lib/services/user/api-keys';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createRawState, requestAnswer } from '$lib/services/utils/state.svelte';

/**
 * @import { AiModel, AiService, Preferences } from '$lib/types/private';
 * @import { ModelOptionGroup } from '$lib/services/integrations/ai/model-options';
 */

/**
 * Request for the API key of the selected service, which the UI turns into a dialog.
 * @typedef {object} ApiKeyRequest
 * @property {(apiKey: string | undefined) => void} respond Function to answer the request: the key,
 * which is empty for a service that takes none, or `undefined` to cancel.
 */

/**
 * Choice of the AI model for a task, saved in the user preferences.
 * @typedef {object} ModelPreference
 * @property {{ current: ApiKeyRequest | undefined }} apiKeyRequest The pending request for an API
 * key, which is `undefined` while no request is outstanding.
 * @property {() => { service: AiService, model: AiModel }} getSelected Function to get the model
 * to use. See {@link getPreferredModel}.
 * @property {() => ModelOptionGroup[]} getOptionGroups Function to get the options of the model
 * picker, one group for each service.
 * @property {() => string} getSelectedOptionValue Function to get the value of the option of the
 * selected model.
 * @property {(value: string) => void} select Function to save the model of a picker option in the
 * user preferences.
 * @property {() => Promise<string | undefined>} requestApiKey Function to get the API key for the
 * selected model, asking the user for it if there’s none. The key is empty for a service that
 * takes none, and `undefined` if the user has cancelled. The user can select another model in the
 * meantime.
 */

/**
 * Create the choice of the AI model for a task.
 * @param {object} args Arguments.
 * @param {() => AiService[]} args.getServices Function to get the services with a model for the
 * task. At least one.
 * @param {(service: AiService) => AiModel[]} args.getModels Function to get the models of a
 * service for the task.
 * @param {keyof Preferences} args.serviceKey Name of the preference holding the service ID.
 * @param {keyof Preferences} args.modelKey Name of the preference holding the model ID.
 * @returns {ModelPreference} Choice.
 */
export const createModelPreference = ({ getServices, getModels, serviceKey, modelKey }) => {
  /** @type {ModelPreference['apiKeyRequest']} */
  const apiKeyRequest = createRawState();

  /**
   * Get the model to use.
   * @returns {{ service: AiService, model: AiModel }} Model and its service.
   */
  const getSelected = () =>
    getPreferredModel({
      services: getServices(),
      getModels,
      serviceId: /** @type {string | undefined} */ (prefs[serviceKey]),
      modelId: /** @type {string | undefined} */ (prefs[modelKey]),
    });

  /* eslint-disable jsdoc/require-jsdoc */
  return {
    apiKeyRequest,
    getSelected,
    getOptionGroups: () => getModelOptionGroups(getServices(), getModels),
    getSelectedOptionValue: () => {
      const { service, model } = getSelected();

      return getModelOptionValue(service.serviceId, model.id);
    },
    select: (value) => {
      const [serviceId, modelId] = JSON.parse(value);

      Object.assign(prefs, { [serviceKey]: serviceId, [modelKey]: modelId });
    },
    requestApiKey: async () => {
      const { serviceId, apiKeyRequired } = getSelected().service;

      return getApiKey(serviceId) || !apiKeyRequired
        ? getApiKey(serviceId)
        : requestAnswer(apiKeyRequest, {}, undefined);
    },
  };
  /* eslint-enable jsdoc/require-jsdoc */
};
