import { isObject } from '@sveltia/utils/object';

import { addMessage } from '$lib/services/config/parser/utils/validator';
import {
  checkCustomProviderName,
  CUSTOM_VENDOR,
  ENDPOINT_OPTIONS,
} from '$lib/services/integrations/ai';
import { isHttpURL, isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 * @import { AiProviderConfig, CmsConfig } from '$lib/types/public';
 */

/**
 * An `apiKey` written as an input variable, like `${input:myApiKey}`, as in VS Code.
 */
const INPUT_VARIABLE_REGEX = /^\$\{input:[^}]*\}$/;

/**
 * Function to report a problem with the `ai_providers` option.
 * @typedef {(strKey: string, values?: Record<string, string | undefined>, type?: 'error' |
 * 'warning') => void} Reporter
 */

/**
 * Create a function to report a problem with the `ai_providers` option.
 * @param {CmsConfig} cmsConfig CMS configuration.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @returns {Reporter} Function taking the message key, its values and its type, an error by
 * default.
 */
const createReporter = (cmsConfig, collectors) => (strKey, values, type) => {
  addMessage({ type, strKey, values, context: { cmsConfig }, collectors });
};

/**
 * Check the endpoint URLs of a custom endpoint provider: each model needs one, its own or the
 * provider’s, and it has to be absolute.
 * @param {AiProviderConfig} provider Provider.
 * @param {Reporter} report Function to report a problem.
 */
const checkEndpointURLs = (provider, report) => {
  const { name, url: providerURL, models = [] } = provider;

  if (isNonEmptyString(providerURL) && !isHttpURL(providerURL)) {
    report('invalid_ai_provider_url', { provider: name, url: providerURL });
  }

  models.forEach((model) => {
    // The JSON schema reports a model that isn’t an object
    if (!isObject(model)) {
      return;
    }

    const { id, url } = model;

    if (!isNonEmptyString(url)) {
      if (!isNonEmptyString(providerURL)) {
        report('ai_model_missing_url', { provider: name, model: id });
      }

      return;
    }

    if (!isHttpURL(url)) {
      report('invalid_ai_provider_url', { provider: name, url });
    }
  });
};

/**
 * Warn about the endpoint options of a built-in provider and its models, which are ignored, so the
 * requests go to the provider’s own API rather than, e.g., a proxy the configuration names.
 * @param {AiProviderConfig} provider Provider.
 * @param {Reporter} report Function to report a problem.
 */
const checkIgnoredEndpointOptions = (provider, report) => {
  const { vendor, models } = provider;

  const hasEndpointOption = [provider, ...(Array.isArray(models) ? models : [])].some(
    (item) => isObject(item) && ENDPOINT_OPTIONS.some((option) => option in item),
  );

  if (hasEndpointOption) {
    report('ai_provider_endpoint_ignored', { vendor }, 'warning');
  }
};

/**
 * Parse and validate the `ai_providers` option. Its types are checked against the JSON schema, so
 * only the rules the schema can’t express are checked here.
 * @param {CmsConfig} cmsConfig CMS configuration.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const parseAiProviders = (cmsConfig, collectors) => {
  const { ai_providers: providers } = cmsConfig;

  if (!Array.isArray(providers)) {
    return;
  }

  /** @type {Set<string>} */
  const names = new Set();
  const report = createReporter(cmsConfig, collectors);

  providers.forEach((provider) => {
    const { vendor, name, apiKey, models } = provider ?? {};

    // A key in the configuration is readable by anyone who can read the file, so it’s not used:
    // each user enters their own key instead
    if (isNonEmptyString(apiKey) && !INPUT_VARIABLE_REGEX.test(apiKey)) {
      report('ai_provider_api_key_exposed', { provider: name ?? vendor }, 'warning');
    }

    if (vendor !== CUSTOM_VENDOR) {
      // The JSON schema reports a provider that isn’t an object
      if (isObject(provider)) {
        checkIgnoredEndpointOptions(provider, report);
      }

      return;
    }

    const nameIssue = checkCustomProviderName(name, names);

    if (nameIssue === 'missing') {
      report('ai_provider_missing_name');

      return;
    }

    if (nameIssue === 'duplicate') {
      report('duplicate_ai_provider_name', { provider: name });

      return;
    }

    // Unlike VS Code, the CMS doesn’t discover the models from the endpoint
    if (!Array.isArray(models) || !models.length) {
      report('ai_provider_no_models', { provider: name }, 'warning');

      return;
    }

    checkEndpointURLs(provider, report);
  });
};
