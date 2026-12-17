/**
 * Choice of the AI model that generates an image.
 */

import { getAiServices } from '$lib/services/integrations/ai';
import {
  getModelOptionGroups,
  getModelOptionValue,
  getPreferredModel,
} from '$lib/services/integrations/ai/model-options';
import { prefs } from '$lib/services/user/prefs.svelte';

/**
 * @import { AiImageModel, AiService } from '$lib/types/private';
 * @import { ModelOptionGroup } from '$lib/services/integrations/ai/model-options';
 */

/**
 * AI service that has models generating an image.
 * @typedef {AiService & { imageModels: AiImageModel[] }} AiImageService
 */

/**
 * Get the models of a service that generate an image.
 * @param {AiImageService} service Service.
 * @returns {AiImageModel[]} Models.
 */
const getImageModels = ({ imageModels }) => imageModels;

/**
 * Get the AI services that can generate an image.
 * @returns {AiImageService[]} Services.
 */
export const getAiImageServices = () =>
  /** @type {AiImageService[]} */ (
    Object.values(getAiServices()).filter(({ imageModels }) => !!imageModels?.length)
  );

/**
 * Get the model to generate an image with, which is the one picked last. See
 * {@link getPreferredModel}.
 * @returns {{ service: AiImageService, model: AiImageModel }} Model and its service.
 */
export const getSelectedImageModel = () =>
  getPreferredModel({
    services: getAiImageServices(),
    getModels: getImageModels,
    serviceId: prefs.defaultImageService,
    modelId: prefs.defaultImageModel,
  });

/**
 * Get the options of the model picker.
 * @returns {ModelOptionGroup[]} Groups, one for each service.
 */
export const getImageModelOptionGroups = () =>
  getModelOptionGroups(getAiImageServices(), getImageModels);

/**
 * Get the value of the option of the selected model.
 * @returns {string} Value.
 */
export const getSelectedImageModelOptionValue = () => {
  const { service, model } = getSelectedImageModel();

  return getModelOptionValue(service.serviceId, model.id);
};

/**
 * Save the model of a picker option in the user preferences.
 * @param {string} value Option value.
 */
export const selectImageModel = (value) => {
  [prefs.defaultImageService, prefs.defaultImageModel] = JSON.parse(value);
};
