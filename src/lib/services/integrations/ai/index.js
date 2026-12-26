import { isObject } from '@sveltia/utils/object';

import { cmsConfig } from '$lib/services/config/state';
import anthropic from '$lib/services/integrations/ai/anthropic';
import deepseek from '$lib/services/integrations/ai/deepseek';
import google from '$lib/services/integrations/ai/google';
import mistral from '$lib/services/integrations/ai/mistral';
import openai from '$lib/services/integrations/ai/openai';
import { prefs } from '$lib/services/user/prefs.svelte';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 * @import { AiModelConfig, AiProviderConfig } from '$lib/types/public';
 */

/**
 * `vendor` of a custom endpoint in the `ai_providers` option, as in VS Code.
 */
export const CUSTOM_VENDOR = 'customendpoint';

/**
 * Check the name of a custom endpoint provider in the `ai_providers` option, and record it. A
 * provider without a name, or with the name of an earlier one, is left out of the services, and
 * the configuration parser reports it, so both go by this check.
 * @param {unknown} name Provider name.
 * @param {Set<string>} names Names of the earlier custom endpoint providers. A valid name is added.
 * @returns {'missing' | 'duplicate' | undefined} Problem with the name, if any.
 */
export const checkCustomProviderName = (name, names) => {
  if (!isNonEmptyString(name)) {
    return 'missing';
  }

  if (names.has(name)) {
    return 'duplicate';
  }

  names.add(name);

  return undefined;
};

/**
 * Built-in AI services, keyed by service ID. Alphabetical order by service name.
 * @type {Record<string, AiService>}
 */
export const builtInAiServices = Object.fromEntries(
  [anthropic, deepseek, google, mistral, openai].map((service) => [service.serviceId, service]),
);

/**
 * IDs of the built-in services, keyed by their `vendor` in the `ai_providers` option, which
 * follows VS Code where it differs.
 * @type {Record<string, string>}
 */
export const VENDOR_SERVICE_IDS = {
  anthropic: 'anthropic',
  deepseek: 'deepseek',
  gemini: 'google-ai',
  mistral: 'mistral',
  openai: 'openai',
};

/**
 * Any API key a custom endpoint takes, whose format isn’t known.
 */
const ANY_API_KEY_PATTERN = /^\S+$/;

/**
 * Get the ID of a custom endpoint service, under which its API key is saved. It includes the
 * origins of the endpoints, so a key entered or shared for one server is never sent to another one
 * once the configured URLs change: the key has to be entered again instead.
 * @param {string} name Provider name.
 * @param {(string | undefined)[]} urls Endpoint URLs of the models.
 * @returns {string} Service ID, e.g. `customendpoint:Ollama@http://localhost:11434`.
 */
export const getCustomServiceId = (name, urls) => {
  const origins = new Set(
    urls.map((url) => {
      try {
        return new URL(/** @type {string} */ (url)).origin;
      } catch {
        // The configuration parser reports an invalid URL
        return '';
      }
    }),
  );

  return `${CUSTOM_VENDOR}:${name}@${[...origins].sort().join(',')}`;
};

/**
 * Options of a model added to a built-in provider that would change where or how its API key is
 * sent. They’re ignored, so that a configuration can’t send a user’s key for the provider to
 * another server.
 */
export const ENDPOINT_OPTIONS = ['url', 'apiType', 'reasoningEffortFormat', 'requestHeaders'];

/**
 * Normalize configured models: give each one a name, drop an empty URL, and leave out any that
 * isn’t an object or repeats the ID of an earlier one, which the model picker can’t tell apart.
 * @param {AiModelConfig[]} models Models.
 * @param {object} [options] Options.
 * @param {boolean} [options.builtIn] Whether the models are added to a built-in provider, in
 * which case the endpoint options are left out.
 * @returns {AiModel[]} Models.
 */
const normalizeModels = (models, { builtIn = false } = {}) => {
  /** @type {Set<string>} */
  const ids = new Set();

  return models
    .filter((model) => {
      if (!isObject(model) || !model.id || ids.has(model.id)) {
        return false;
      }

      ids.add(model.id);

      return true;
    })
    .map((model) => ({
      ...(builtIn
        ? Object.fromEntries(
            Object.entries(model).filter(([key]) => !ENDPOINT_OPTIONS.includes(key)),
          )
        : model),
      // An empty URL means none, as the configuration parser takes it, so the provider’s is used
      ...(!builtIn && model.url === '' ? { url: undefined } : {}),
      id: model.id,
      name: model.name || model.id,
    }));
};

/**
 * Get the ID of the service of a custom endpoint provider.
 * @param {Pick<AiProviderConfig, 'name' | 'url' | 'models'>} provider Provider.
 * @param {AiModel[]} [normalizedModels] Its models, normalized, if the caller has them already.
 * @returns {string} Service ID.
 */
export const getProviderServiceId = (
  { name = '', url, models = [] },
  normalizedModels = normalizeModels(models),
) =>
  getCustomServiceId(
    name,
    normalizedModels.map((model) => model.url ?? url),
  );

/**
 * Create a service for a custom endpoint in the `ai_providers` option.
 * @param {AiProviderConfig} provider Provider.
 * @returns {AiService} Service.
 */
const createCustomService = ({ name = '', apiKey, apiType, url, models = [] }) => {
  const normalizedModels = normalizeModels(models);

  return {
    serviceId: getProviderServiceId({ name, url, models }, normalizedModels),
    serviceLabel: name,
    apiLabel: name,
    apiKeyPattern: ANY_API_KEY_PATTERN,
    // An `apiKey` input variable means the user has to enter a key, as in VS Code
    apiKeyRequired: apiKey !== undefined,
    apiType,
    url,
    models: normalizedModels,
    custom: true,
  };
};

/**
 * Add the models a built-in provider in the `ai_providers` option lists to the built-in service.
 * A model with the same ID as a built-in one replaces it. The models use the service’s endpoint.
 * @param {AiService} service Built-in service.
 * @param {AiModelConfig[]} models Configured models.
 * @returns {AiService} New service.
 */
const addModels = (service, models) => {
  const added = normalizeModels(models, { builtIn: true });
  const ids = new Set(added.map(({ id }) => id));

  return { ...service, models: [...service.models.filter(({ id }) => !ids.has(id)), ...added] };
};

/**
 * Merge the providers of the `ai_providers` option, and the ones the user has defined, with the
 * built-in services.
 * @param {AiProviderConfig[]} providers Providers in the configuration.
 * @param {AiProviderConfig[]} userProviders Providers the user has defined in the browser. A custom
 * endpoint with the name of one in the configuration is left out.
 * @returns {Record<string, AiService>} Services, keyed by service ID: the built-in ones, then the
 * custom endpoints in the configured order, then the user’s. A custom endpoint without a model is
 * left out.
 */
const mergeAiServices = (providers, userProviders) => {
  /** @type {Record<string, AiService>} */
  const services = { ...builtInAiServices };
  /** @type {Set<string>} */
  const customNames = new Set();

  [...providers, ...userProviders].forEach((provider) => {
    const { vendor, name, models = [] } = provider;

    if (vendor === CUSTOM_VENDOR) {
      if (!checkCustomProviderName(name, customNames)) {
        const service = createCustomService(provider);

        // A provider without a valid model is left out
        if (service.models.length) {
          services[service.serviceId] = service;
        }
      }

      return;
    }

    const serviceId = Object.hasOwn(VENDOR_SERVICE_IDS, vendor) ? VENDOR_SERVICE_IDS[vendor] : '';

    if (serviceId && models.length) {
      services[serviceId] = addModels(services[serviceId], models);
    }
  });

  return services;
};

/**
 * Cache of the merged services, keyed by the CMS configuration they come from, then by the list of
 * the user’s providers, which is always replaced rather than changed in place.
 * @type {WeakMap<object, WeakMap<object, Record<string, AiService>>>}
 */
const cache = new WeakMap();
/**
 * Key of the cache without a configuration, or without a list of the user’s providers.
 */
const NONE = {};

/**
 * Get all the AI services: the built-in ones, with any model the `ai_providers` option or the user
 * adds, and the custom endpoints they define.
 * @returns {Record<string, AiService>} Services, keyed by service ID.
 */
export const getAiServices = () => {
  const config = cmsConfig.current;
  const userProviders = prefs.aiProviders;

  if (!config?.ai_providers?.length && !userProviders?.length) {
    return builtInAiServices;
  }

  const byUser = cache.get(config ?? NONE) ?? new WeakMap();
  let services = byUser.get(userProviders ?? NONE);

  if (!services) {
    services = mergeAiServices(config?.ai_providers ?? [], userProviders ?? []);
    byUser.set(userProviders ?? NONE, services);
    cache.set(config ?? NONE, byUser);
  }

  return services;
};
