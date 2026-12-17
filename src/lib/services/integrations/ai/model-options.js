import { CUSTOM_VENDOR } from '$lib/services/integrations/ai';
import { pickModel } from '$lib/services/integrations/ai/models';
import { getApiKey } from '$lib/services/user/api-keys';

/**
 * @import { AiImageModel, AiModel, AiService } from '$lib/types/private';
 */

/**
 * Option of a picker of AI models or services.
 * @typedef {object} ModelOption
 * @property {string} label Label, e.g. `Claude Haiku 5.5`.
 * @property {string} value Value, which holds the service ID and the model ID, if any.
 */

/**
 * Group of options of a picker.
 * @typedef {object} ModelOptionGroup
 * @property {string} [label] Label, e.g. `Anthropic`.
 * @property {ModelOption[]} options Options.
 */

/**
 * Find the AI service saved in the user preferences.
 * @param {Record<string, AiService>} services Services, keyed by service ID.
 * @param {string} serviceId Service ID.
 * @returns {AiService | undefined} Service, if it’s still available.
 */
export const findAiService = (services, serviceId) =>
  Object.hasOwn(services, serviceId)
    ? services[serviceId]
    : // The ID of a custom endpoint changes when its URLs point to another host, so it’s found by
      // its name then, and its key has to be entered again for the new host
      Object.values(services).find(
        ({ custom, serviceLabel }) =>
          custom &&
          serviceId.startsWith(`${CUSTOM_VENDOR}:`) &&
          // The name ends at the last `@`, as an origin never contains one
          serviceId.slice(CUSTOM_VENDOR.length + 1, serviceId.lastIndexOf('@')) === serviceLabel,
      );

/**
 * Get the AI model to use for a task: the one saved in the user preferences, or else the default
 * model of the first service the user has an API key for, or else of the first service. A model
 * that has been replaced by a newer version gives way to it.
 * @template {AiService} S
 * @template {AiModel | AiImageModel} M
 * @param {object} args Arguments.
 * @param {S[]} args.services Services with a model for the task. At least one.
 * @param {(service: S) => M[]} args.getModels Function to get the models of a service for the task.
 * @param {string} [args.serviceId] ID of the saved service, if any.
 * @param {string} [args.modelId] ID of the saved model, if any.
 * @returns {{ service: S, model: M }} Model and its service.
 */
export const getPreferredModel = ({ services, getModels, serviceId = '', modelId }) => {
  const service =
    /** @type {S | undefined} */ (
      findAiService(Object.fromEntries(services.map((s) => [s.serviceId, s])), serviceId)
    ) ??
    services.find((s) => !!getApiKey(s.serviceId)) ??
    services[0];

  return { service, model: pickModel(getModels(service), modelId, service.defaultModel) };
};

/**
 * Get the value of an option. A JSON array is used, as an ID can contain any character, e.g. a
 * slash in a model ID.
 * @param {string} serviceId Service ID.
 * @param {string} [modelId] Model ID of an AI service.
 * @returns {string} Value.
 */
export const getModelOptionValue = (serviceId, modelId) =>
  JSON.stringify(modelId ? [serviceId, modelId] : [serviceId]);

/**
 * Get the options for the models of the given AI services, grouped by service.
 * @template {AiService} S
 * @param {S[]} services Services.
 * @param {(service: S) => (AiModel | AiImageModel)[]} [getModels] Function to get the models of a
 * service to list. Default: all those taking text.
 * @returns {ModelOptionGroup[]} Groups.
 */
export const getModelOptionGroups = (services, getModels = ({ models }) => models) =>
  services.map((service) => ({
    label: service.providerLabel ?? service.serviceLabel,
    options: getModels(service).map(({ id, name }) => ({
      label: name,
      value: getModelOptionValue(service.serviceId, id),
    })),
  }));
