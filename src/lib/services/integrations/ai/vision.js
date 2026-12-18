/**
 * Choice of the AI model that describes images: one that accepts images.
 */

import { getAiServices } from '$lib/services/integrations/ai';
import { createModelPreference } from '$lib/services/integrations/ai/model-preference';

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 */

/**
 * Get the models of a service that accept images.
 * @param {AiService} service Service.
 * @returns {AiModel[]} Models.
 */
const getVisionModels = ({ models }) => models.filter(({ vision }) => vision === true);

/**
 * Get the AI services with a model that accepts images.
 * @returns {AiService[]} Services.
 */
const getVisionServices = () =>
  Object.values(getAiServices()).filter((service) => getVisionModels(service).length > 0);

/**
 * Choice of the model to describe images with. Only services with a model that accepts images are
 * offered. There’s always one, as the built-in services can’t be removed.
 */
export const visionModelPreference = createModelPreference({
  getServices: getVisionServices,
  getModels: getVisionModels,
  serviceKey: 'defaultVisionService',
  modelKey: 'defaultVisionModel',
});

export const visionApiKeyRequest = visionModelPreference.apiKeyRequest;
export const getSelectedVisionModel = visionModelPreference.getSelected;
export const getVisionModelOptionGroups = visionModelPreference.getOptionGroups;
export const getSelectedVisionModelOptionValue = visionModelPreference.getSelectedOptionValue;
export const selectVisionModel = visionModelPreference.select;
export const requestVisionApiKey = visionModelPreference.requestApiKey;
