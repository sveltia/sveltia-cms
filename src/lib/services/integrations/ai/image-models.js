/**
 * Choice of the AI model that generates an image.
 */

import { getAiServices } from '$lib/services/integrations/ai';
import { findModel } from '$lib/services/integrations/ai/models';
import { getApiKey } from '$lib/services/user/api-keys';
import { prefs } from '$lib/services/user/prefs.svelte';

/**
 * @import { AiImageModel, AiService } from '$lib/types/private';
 */

/**
 * AI service that has models generating an image.
 * @typedef {AiService & { imageModels: AiImageModel[] }} AiImageService
 */

/**
 * Get the AI services that can generate an image.
 * @returns {AiImageService[]} Services.
 */
export const getAiImageServices = () =>
  /** @type {AiImageService[]} */ (
    Object.values(getAiServices()).filter(({ imageModels }) => !!imageModels?.length)
  );

/**
 * Get the model to generate an image with: the one picked last, or else the first one of a service
 * the user has an API key for, or else the very first one. A model that has been replaced by a
 * newer version gives way to it.
 * @returns {{ service: AiImageService, model: AiImageModel }} Model and its service.
 */
export const getSelectedImageModel = () => {
  const services = getAiImageServices();

  const service =
    services.find(({ serviceId }) => serviceId === prefs.defaultImageService) ??
    services.find(({ serviceId }) => !!getApiKey(serviceId)) ??
    services[0];

  const { imageModels } = service;

  return { service, model: findModel(imageModels, prefs.defaultImageModel) ?? imageModels[0] };
};

/**
 * Save the model to generate an image with in the user preferences.
 * @param {string} modelId Model ID.
 */
export const selectImageModel = (modelId) => {
  const service = getAiImageServices().find(({ imageModels }) =>
    imageModels.some(({ id }) => id === modelId),
  );

  if (service) {
    prefs.defaultImageService = service.serviceId;
    prefs.defaultImageModel = modelId;
  }
};
