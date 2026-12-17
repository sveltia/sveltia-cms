/**
 * Choice of the AI model that describes images: one that accepts images.
 */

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
 * @import { AiModel, AiService } from '$lib/types/private';
 * @import { ModelOptionGroup } from '$lib/services/integrations/ai/model-options';
 */

/**
 * Request for the API key of the selected service, which the UI turns into a dialog.
 * @typedef {object} VisionApiKeyRequest
 * @property {(apiKey: string | undefined) => void} respond Function to answer the request: the key,
 * which is empty for a service that takes none, or `undefined` to cancel.
 */

/**
 * The pending request for an API key. It’s `undefined` while no request is outstanding.
 * @type {{ current: VisionApiKeyRequest | undefined }}
 */
export const visionApiKeyRequest = createRawState();

/**
 * Get the models of a service that accept images.
 * @param {AiService} service Service.
 * @returns {AiModel[]} Models.
 */
const getVisionModels = ({ models }) => models.filter(({ vision }) => vision === true);

/**
 * Get the AI services with a model that accepts images. There’s always one, as the built-in
 * services can’t be removed.
 * @returns {AiService[]} Services.
 */
const getVisionServices = () =>
  Object.values(getAiServices()).filter((service) => getVisionModels(service).length > 0);

/**
 * Get the model to describe images with. See {@link getPreferredModel}.
 * @returns {{ service: AiService, model: AiModel }} Model and its service.
 */
export const getSelectedVisionModel = () =>
  getPreferredModel({
    services: getVisionServices(),
    getModels: getVisionModels,
    serviceId: prefs.defaultVisionService,
    modelId: prefs.defaultVisionModel,
  });

/**
 * Get the options of the model picker.
 * @returns {ModelOptionGroup[]} Groups, one for each service.
 */
export const getVisionModelOptionGroups = () =>
  getModelOptionGroups(getVisionServices(), getVisionModels);

/**
 * Get the value of the option of the selected model.
 * @returns {string} Value.
 */
export const getSelectedVisionModelOptionValue = () => {
  const { service, model } = getSelectedVisionModel();

  return getModelOptionValue(service.serviceId, model.id);
};

/**
 * Save the model of a picker option in the user preferences.
 * @param {string} value Option value.
 */
export const selectVisionModel = (value) => {
  [prefs.defaultVisionService, prefs.defaultVisionModel] = JSON.parse(value);
};

/**
 * Get the API key for the selected model, asking the user for it if there’s none. The user can
 * select another model in the meantime.
 * @returns {Promise<string | undefined>} Key, which is empty for a service that takes none, or
 * `undefined` if the user has cancelled.
 */
export const requestVisionApiKey = async () => {
  const { serviceId, apiKeyRequired } = getSelectedVisionModel().service;

  return getApiKey(serviceId) || !apiKeyRequired
    ? getApiKey(serviceId)
    : requestAnswer(visionApiKeyRequest, {}, undefined);
};
