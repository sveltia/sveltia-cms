/**
 * Choice of the AI model that writes the title and description of an SEO field: any model that
 * takes text.
 */

import { getAiServices } from '$lib/services/integrations/ai';
import { createModelPreference } from '$lib/services/integrations/ai/model-preference';

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 */

/**
 * Get the models of a service, all of which take text.
 * @param {AiService} service Service.
 * @returns {AiModel[]} Models.
 */
const getTextModels = ({ models }) => models;
/**
 * Get the AI services, all of which take text.
 * @returns {AiService[]} Services.
 */
const getTextServices = () => Object.values(getAiServices());

/**
 * Choice of the model to write the text with. All the AI services are offered, and there’s always
 * one, as the built-in services can’t be removed.
 */
export const seoModelPreference = createModelPreference({
  getServices: getTextServices,
  getModels: getTextModels,
  serviceKey: 'defaultSeoService',
  modelKey: 'defaultSeoModel',
});

export const seoApiKeyRequest = seoModelPreference.apiKeyRequest;
export const getSelectedSeoModel = seoModelPreference.getSelected;
export const getSeoModelOptionGroups = seoModelPreference.getOptionGroups;
export const getSelectedSeoModelOptionValue = seoModelPreference.getSelectedOptionValue;
export const selectSeoModel = seoModelPreference.select;
export const requestSeoApiKey = seoModelPreference.requestApiKey;
