import { cmsConfig } from '$lib/services/config/state';
import {
  builtInAiServices,
  CUSTOM_VENDOR,
  getProviderServiceId,
  VENDOR_SERVICE_IDS,
} from '$lib/services/integrations/ai';
import { MODEL_PREF_KEYS } from '$lib/services/integrations/ai/model-pref-keys';
import { prefs } from '$lib/services/user/prefs.svelte';
import { getSnapshot } from '$lib/services/utils/state.svelte';
import { isHttpURL, isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { AiModelConfig, AiProviderConfig } from '$lib/types/public';
 */

/**
 * Providers and models the user defines in the AI settings, saved in the user preferences in the
 * format of the `ai_providers` option.
 */

/**
 * `apiKey` of a provider that takes a key. The key itself is saved under the service ID, as the
 * ones of the built-in services are.
 */
// eslint-disable-next-line no-template-curly-in-string
const API_KEY_VARIABLE = '${input:apiKey}';
/**
 * Preferences holding the ID of an AI service.
 */
const SERVICE_PREF_KEYS = Object.values(MODEL_PREF_KEYS).map(({ serviceKey }) => serviceKey);

/**
 * Reference to a model of a provider the user has defined.
 * @typedef {object} ModelRef
 * @property {string} providerKey Key of the provider, see {@link getProviderKey}.
 * @property {string} modelId Model ID.
 */

/**
 * Provider being changed, with its service ID before the change.
 * @typedef {object} ProviderEntry
 * @property {AiProviderConfig} provider Copy of the provider.
 * @property {string} [oldId] Service ID before the change, which is `undefined` for a new
 * provider and for a built-in one.
 */

/**
 * Model of a provider, with the provider.
 * @typedef {object} UserModelEntry
 * @property {string} providerKey Key of the provider, see {@link getProviderKey}.
 * @property {string} providerLabel Name of the provider.
 * @property {string} label Name of the model to show: its display name, or else its ID.
 * @property {AiModelConfig} model Model.
 */

/**
 * Details of a provider as entered by the user. The options of a built-in provider are ignored.
 * @typedef {object} UserProviderDraft
 * @property {string} vendor `vendor` of the provider.
 * @property {string} [name] Name of a custom endpoint.
 * @property {string} [url] Default endpoint URL of a custom endpoint.
 * @property {AiProviderConfig['apiType']} [apiType] Default API type of a custom endpoint.
 * @property {string} [apiKey] API key of a custom endpoint, if it takes one.
 */

/**
 * Key of the choice to add a custom endpoint.
 */
export const NEW_PROVIDER_KEY = 'new';

/**
 * Get the models of a provider, which a stored one may lack.
 * @param {AiProviderConfig} provider Provider.
 * @returns {AiModelConfig[]} Models.
 */
const getModels = ({ models = [] }) => models;

/**
 * Get the providers the user has defined.
 * @returns {AiProviderConfig[]} Providers.
 */
export const getUserProviders = () => prefs.aiProviders ?? [];

/**
 * Get the key that identifies a provider among the user’s: the name of a custom endpoint, or the
 * vendor of a built-in provider.
 * @param {Pick<AiProviderConfig, 'vendor' | 'name'>} provider Provider.
 * @returns {string} Key.
 */
export const getProviderKey = ({ vendor, name }) =>
  vendor === CUSTOM_VENDOR ? `${CUSTOM_VENDOR}:${name}` : vendor;

/**
 * Get the name of a provider to show.
 * @param {AiProviderConfig} provider Provider.
 * @returns {string} Name.
 */
const getProviderLabel = ({ vendor, name }) =>
  vendor === CUSTOM_VENDOR
    ? (name ?? '')
    : (builtInAiServices[VENDOR_SERVICE_IDS[vendor]]?.serviceLabel ?? vendor);

/**
 * List the models the user has defined, with their providers.
 * @returns {UserModelEntry[]} Models, in the order they were added.
 */
export const getUserModels = () =>
  getUserProviders().flatMap((provider) =>
    getModels(provider).map((model) => ({
      providerKey: getProviderKey(provider),
      providerLabel: getProviderLabel(provider),
      label: model.name || model.id,
      model,
    })),
  );

/**
 * Find a provider the user has defined.
 * @param {string} providerKey Key of the provider.
 * @returns {AiProviderConfig | undefined} Provider, if any.
 */
export const findUserProvider = (providerKey) =>
  getUserProviders().find((provider) => getProviderKey(provider) === providerKey);

/**
 * Get the names of the custom endpoints in the CMS configuration.
 * @returns {string[]} Names.
 */
const getConfiguredNames = () =>
  (cmsConfig.current?.ai_providers ?? [])
    .filter(({ vendor }) => vendor === CUSTOM_VENDOR)
    .map(({ name }) => name)
    .filter(isNonEmptyString);

/**
 * Get the names of the built-in providers, in lowercase, which a custom endpoint can’t take as it
 * would be indistinguishable in the model pickers.
 * @returns {string[]} Names.
 */
const getBuiltInNames = () =>
  Object.values(builtInAiServices).flatMap(({ serviceLabel, providerLabel }) =>
    [serviceLabel, providerLabel].filter(isNonEmptyString).map((name) => name.toLowerCase()),
  );

/**
 * Check the details of a custom endpoint.
 * @param {UserProviderDraft} draft Details.
 * @param {string} [originalKey] Key of the provider being edited, whose name can be kept.
 * @param {string[]} [otherIds] IDs of the models of the provider other than the one being added or
 * edited, which may rely on the default URL.
 * @returns {'missing_name' | 'duplicate_name' | 'missing_url' | 'invalid_url' | undefined} Problem,
 * if any.
 */
export const validateProvider = ({ name, url }, originalKey = undefined, otherIds = []) => {
  if (!isNonEmptyString(name?.trim())) {
    return 'missing_name';
  }

  const key = getProviderKey({ vendor: CUSTOM_VENDOR, name: name.trim() });

  if (
    getConfiguredNames().includes(name.trim()) ||
    getBuiltInNames().includes(name.trim().toLowerCase()) ||
    (key !== originalKey && !!findUserProvider(key))
  ) {
    return 'duplicate_name';
  }

  if (isNonEmptyString(url?.trim())) {
    return isHttpURL(url) ? undefined : 'invalid_url';
  }

  const models = originalKey ? (findUserProvider(originalKey)?.models ?? []) : [];

  return models.some((model) => otherIds.includes(model.id) && !isNonEmptyString(model.url?.trim()))
    ? 'missing_url'
    : undefined;
};

/**
 * Check a model.
 * @param {object} args Arguments.
 * @param {AiModelConfig} args.model Model.
 * @param {string} [args.providerUrl] Default URL of the provider, if it’s a custom endpoint.
 * @param {boolean} args.custom Whether the provider is a custom endpoint.
 * @param {string[]} args.otherIds IDs of the other models of the provider.
 * @returns {'missing_id' | 'duplicate_id' | 'missing_url' | 'invalid_url' | undefined} Problem, if
 * any.
 */
export const validateModel = ({ model, providerUrl, custom, otherIds }) => {
  const id = model.id?.trim();
  const url = model.url?.trim();

  if (!id) {
    return 'missing_id';
  }

  if (otherIds.includes(id)) {
    return 'duplicate_id';
  }

  if (!custom) {
    return undefined;
  }

  if (!isNonEmptyString(url)) {
    return isNonEmptyString(providerUrl?.trim()) ? undefined : 'missing_url';
  }

  return isHttpURL(url) ? undefined : 'invalid_url';
};

/**
 * Get the ID of the service of a provider, which is also where its API key is saved.
 * @param {AiProviderConfig} provider Provider.
 * @returns {string | undefined} Service ID, or `undefined` for a built-in provider, whose ID never
 * changes.
 */
const getServiceId = (provider) =>
  provider.vendor === CUSTOM_VENDOR ? getProviderServiceId(provider) : undefined;

/**
 * Remove the preferences that point to an AI service, or point them to another ID.
 * @param {string} oldId Service ID.
 * @param {string} [newId] New service ID. Without it, the preferences are removed.
 */
const updateServicePrefs = (oldId, newId = undefined) => {
  SERVICE_PREF_KEYS.forEach((key) => {
    if (prefs[key] === oldId) {
      if (newId) {
        prefs[key] = newId;
      } else {
        delete prefs[key];
      }
    }
  });
};

/**
 * Save the providers in the user preferences, and follow the service IDs that have changed, e.g. as
 * a provider is renamed or its URL points to another host, so the API key and the model choices
 * stay with the provider.
 * @param {ProviderEntry[]} entries Providers with their service
 * IDs before the change, which are `undefined` for a new one. A provider without a model is
 * removed, along with its API key.
 * @param {string[]} [removedIds] Service IDs of providers that have been removed.
 */
const commit = (entries, removedIds = []) => {
  const kept = entries.filter(({ provider }) => provider.models?.length);

  entries.forEach(({ provider, oldId }) => {
    if (!oldId || kept.some((entry) => entry.provider === provider)) {
      return;
    }

    removedIds.push(oldId);
  });

  prefs.aiProviders = kept.map(({ provider }) => provider);

  removedIds.forEach((id) => {
    if (prefs.apiKeys) {
      delete prefs.apiKeys[id];
    }

    updateServicePrefs(id);
  });

  kept.forEach(({ provider, oldId }) => {
    const newId = getServiceId(provider);

    if (!oldId || !newId || oldId === newId) {
      return;
    }

    if (prefs.apiKeys?.[oldId]) {
      prefs.apiKeys[newId] = prefs.apiKeys[oldId];
    }

    if (prefs.apiKeys) {
      delete prefs.apiKeys[oldId];
    }

    updateServicePrefs(oldId, newId);
  });
};

/**
 * Find a provider among the ones being changed.
 * @param {ProviderEntry[]} entries Providers.
 * @param {string} providerKey Key of the provider.
 * @returns {ProviderEntry | undefined} Entry, if any.
 */
const findEntry = (entries, providerKey) =>
  entries.find((entry) => getProviderKey(entry.provider) === providerKey);

/**
 * Take the providers out of the preferences to change them, with their service IDs.
 * @returns {ProviderEntry[]} Copies of the providers.
 */
const startChange = () =>
  getSnapshot(getUserProviders()).map((provider) => ({ provider, oldId: getServiceId(provider) }));

/**
 * Drop the empty options of a model, and the ones that don’t apply.
 * @param {AiModelConfig} model Model as entered.
 * @param {boolean} custom Whether the provider is a custom endpoint.
 * @returns {AiModelConfig} Model.
 */
const cleanModel = (model, custom) => {
  /** @type {Record<string, any>} */
  const cleaned = {};

  Object.entries(model).forEach(([key, value]) => {
    // `toolCalling` is on by default, so turning it off has to be kept
    if (value === undefined || value === '' || (value === false && key !== 'toolCalling')) {
      return;
    }

    if (!custom && ['url', 'apiType'].includes(key)) {
      return;
    }

    cleaned[key] = typeof value === 'string' ? value.trim() : value;
  });

  return /** @type {AiModelConfig} */ (cleaned);
};

/**
 * Get the API key saved for a custom endpoint.
 * @param {AiProviderConfig} provider Provider.
 * @returns {string} API key, or an empty string if there is none.
 */
const getProviderApiKey = (provider) => {
  const serviceId = getServiceId(provider);

  return (serviceId && prefs.apiKeys?.[serviceId]) || '';
};

/**
 * Save the API key of a custom endpoint under its service ID, or remove it.
 * @param {AiProviderConfig} provider Provider, with the name and URLs it has now.
 * @param {string | undefined} apiKey API key. An empty one removes the key.
 */
const setProviderApiKey = (provider, apiKey) => {
  const serviceId = /** @type {string} */ (getServiceId(provider));

  prefs.apiKeys ??= {};

  if (apiKey) {
    prefs.apiKeys[serviceId] = apiKey;
  } else {
    delete prefs.apiKeys[serviceId];
  }
};

/**
 * Take a model out of its provider.
 * @param {ProviderEntry[]} entries Providers.
 * @param {ModelRef} original Model to take out.
 * @param {ProviderEntry | undefined} target Provider the model is going to, if it exists.
 * @returns {number} Position the model had, if it was in the target provider, or `-1`.
 */
const detachModel = (entries, { providerKey, modelId }, target) => {
  const source = findEntry(entries, providerKey);

  if (!source) {
    return -1;
  }

  const models = getModels(source.provider);

  source.provider.models = models.filter(({ id }) => id !== modelId);

  return source === target ? models.findIndex(({ id }) => id === modelId) : -1;
};

/**
 * Apply the details of a custom endpoint to a provider. Options left empty are removed.
 * @param {AiProviderConfig} provider Provider to change.
 * @param {UserProviderDraft} draft Details.
 */
const applyProviderDraft = (provider, { name, apiType, url, apiKey }) => {
  provider.name = name?.trim();
  provider.apiType = apiType || undefined;
  provider.url = url?.trim() || undefined;
  provider.apiKey = apiKey?.trim() ? API_KEY_VARIABLE : undefined;

  /** @type {(keyof AiProviderConfig)[]} */ (Object.keys(provider)).forEach((key) => {
    if (provider[key] === undefined) {
      delete provider[key];
    }
  });
};

/**
 * Put a model in a provider, replacing the one with the same ID.
 * @param {AiProviderConfig} provider Provider.
 * @param {AiModelConfig} model Model.
 * @param {number} position Position the model being edited had, or `-1` to keep the position of
 * the one with the same ID, or else to add it at the end.
 */
const placeModel = (provider, model, position) => {
  const existing = getModels(provider);
  const models = existing.filter(({ id }) => id !== model.id);
  const index = position > -1 ? position : existing.findIndex(({ id }) => id === model.id);

  models.splice(index > -1 ? index : models.length, 0, model);
  provider.models = models;
};

/**
 * Add or change a model, and its provider.
 * @param {object} args Arguments.
 * @param {string} [args.providerKey] Key of the existing provider the model belongs to, whose
 * details are changed to the given ones. Without it, a provider is added, unless the user already
 * has one for the vendor of a built-in provider.
 * @param {UserProviderDraft} args.provider Details of the provider.
 * @param {AiModelConfig} args.model Model.
 * @param {ModelRef} [args.original] The model being edited, which is replaced, and may be moved to
 * another provider.
 */
export const saveUserModel = ({ providerKey, provider: draft, model, original = undefined }) => {
  const entries = startChange();
  const custom = draft.vendor === CUSTOM_VENDOR;

  let target = findEntry(
    entries,
    providerKey ??
      getProviderKey({
        vendor: /** @type {AiProviderConfig['vendor']} */ (draft.vendor),
        name: draft.name,
      }),
  );

  const position = original ? detachModel(entries, original, target) : -1;

  if (!target) {
    target = { provider: { vendor: /** @type {any} */ (draft.vendor), models: [] } };
    entries.push(target);
  }

  const { provider } = target;

  if (custom) {
    applyProviderDraft(provider, draft);
  }

  placeModel(provider, cleanModel(model, custom), position);
  commit(entries);

  if (custom) {
    setProviderApiKey(provider, draft.apiKey?.trim());
  }
};

/**
 * Delete a model the user has defined. The provider goes along with its last model.
 * @param {ModelRef} ref Model to delete.
 */
export const deleteUserModel = (ref) => {
  const entries = startChange();

  detachModel(entries, ref, undefined);
  commit(entries);
};

/**
 * Get the choices of the provider a model is added to: the built-in providers, the custom endpoints
 * the user has added.
 * @returns {{ value: string, label: string }[]} Choices, with provider keys as values.
 */
export const getProviderChoices = () => [
  ...Object.keys(VENDOR_SERVICE_IDS).map((vendor) => ({
    value: vendor,
    label: getProviderLabel(/** @type {AiProviderConfig} */ ({ vendor })),
  })),
  ...getUserProviders()
    .filter(({ vendor }) => vendor === CUSTOM_VENDOR)
    .map((provider) => ({ value: getProviderKey(provider), label: getProviderLabel(provider) })),
];

/**
 * Get the details of a provider to edit.
 * @param {string} providerKey Key of the provider, or {@link NEW_PROVIDER_KEY}.
 * @returns {Required<UserProviderDraft>} Details, with empty strings for what isn’t set.
 */
export const getProviderDraft = (providerKey) => {
  const provider = findUserProvider(providerKey);

  return {
    vendor: provider?.vendor ?? (providerKey === NEW_PROVIDER_KEY ? CUSTOM_VENDOR : providerKey),
    name: provider?.name ?? '',
    url: provider?.url ?? '',
    apiType: provider?.apiType ?? /** @type {any} */ (''),
    apiKey: provider ? getProviderApiKey(provider) : '',
  };
};
