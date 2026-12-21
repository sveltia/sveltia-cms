import { getAiServices } from '$lib/services/integrations/ai';
import {
  getModelOptionGroups,
  getModelOptionValue,
  getPreferredModel,
} from '$lib/services/integrations/ai/model-options';
import { getApiKey } from '$lib/services/user/api-keys';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createRawState, requestAnswer } from '$lib/services/utils/state.svelte';

/**
 * @import { AiImageModel, AiModel, AiService, Preferences } from '$lib/types/private';
 * @import { ModelOptionGroup } from '$lib/services/integrations/ai/model-options';
 */

/**
 * Request for the API key of the selected service, which the UI turns into a dialog.
 * @typedef {object} ApiKeyRequest
 * @property {(apiKey: string | undefined) => void} respond Function to answer the request: the key,
 * which is empty for a service that takes none, or `undefined` to cancel.
 */

/**
 * Model and its service.
 * @template {AiModel | AiImageModel} [M=AiModel]
 * @typedef {{ service: AiService, model: M }} SelectedModel
 */

/**
 * What a request to a model takes: the model, its service and the API key, which is empty for a
 * service that takes none.
 * @template {AiModel | AiImageModel} [M=AiModel]
 * @typedef {SelectedModel<M> & { apiKey: string }} ModelRequest
 */

/**
 * Choice of the AI model for a task, saved in the user preferences.
 * @template {AiModel | AiImageModel} [M=AiModel]
 * @typedef {object} ModelPreference
 * @property {{ current: ApiKeyRequest | undefined }} apiKeyRequest The pending request for an API
 * key, which is `undefined` while no request is outstanding.
 * @property {() => SelectedModel<M>} getSelected Function to get the model to use. See
 * {@link getPreferredModel}.
 * @property {() => ModelOptionGroup[]} getOptionGroups Function to get the options of the model
 * picker, one group for each service.
 * @property {() => string} getSelectedOptionValue Function to get the value of the option of the
 * selected model.
 * @property {(value: string) => void} select Function to save the model of a picker option in the
 * user preferences.
 * @property {() => Promise<ModelRequest<M> | undefined>} request Function to get the model to use
 * along with the API key of its service, asking the user for the key if there’s none. The user can
 * select another model in the meantime, which is then the one given. It resolves to `undefined` if
 * the user has cancelled.
 */

/**
 * Create the choice of the AI model for a task. Only services with a model that can do it are
 * offered. There’s always one, as the built-in services can’t be removed.
 * @template {AiModel | AiImageModel} [M=AiModel]
 * @param {object} args Arguments.
 * @param {(service: AiService) => M[]} [args.getModels] Function to get the models of a service
 * that can do the task, e.g. those accepting images. Default: all the models taking text.
 * @param {keyof Preferences} args.serviceKey Name of the preference holding the service ID.
 * @param {keyof Preferences} args.modelKey Name of the preference holding the model ID.
 * @returns {ModelPreference<M>} Choice.
 */
export const createModelPreference = ({
  getModels = ({ models }) => /** @type {M[]} */ (models),
  serviceKey,
  modelKey,
}) => {
  /** @type {ModelPreference['apiKeyRequest']} */
  const apiKeyRequest = createRawState();

  /**
   * Get the services with a model for the task.
   * @returns {AiService[]} Services.
   */
  const getServices = () =>
    Object.values(getAiServices()).filter((service) => getModels(service).length > 0);

  /**
   * Get the model to use.
   * @returns {SelectedModel<M>} Model and its service.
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
    request: async () => {
      const { serviceId, apiKeyRequired } = getSelected().service;

      const apiKey =
        getApiKey(serviceId) || !apiKeyRequired
          ? getApiKey(serviceId)
          : await requestAnswer(apiKeyRequest, {}, undefined);

      // The user may have selected another model along with the key
      return apiKey === undefined ? undefined : { ...getSelected(), apiKey };
    },
  };
  /* eslint-enable jsdoc/require-jsdoc */
};
