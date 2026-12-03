import { isObject } from '@sveltia/utils/object';

import { addMessage } from '$lib/services/config/parser/utils/validator';
import { CUSTOM_VENDOR, ENDPOINT_OPTIONS } from '$lib/services/integrations/ai';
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
 * Check the endpoint URLs of a custom endpoint provider: each model needs one, its own or the
 * provider’s, and it has to be absolute.
 * @param {object} args Arguments.
 * @param {AiProviderConfig} args.provider Provider.
 * @param {CmsConfig} args.cmsConfig CMS configuration.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const checkEndpointURLs = ({ provider, cmsConfig, collectors }) => {
  const { name, url: providerURL, models = [] } = provider;
  const context = { cmsConfig };

  if (isNonEmptyString(providerURL) && !isHttpURL(providerURL)) {
    addMessage({
      strKey: 'invalid_ai_provider_url',
      values: { provider: name, url: providerURL },
      context,
      collectors,
    });
  }

  models.forEach((model) => {
    // The JSON schema reports a model that isn’t an object
    if (!isObject(model)) {
      return;
    }

    const { id, url } = model;

    if (!isNonEmptyString(url)) {
      if (!isNonEmptyString(providerURL)) {
        addMessage({
          strKey: 'ai_model_missing_url',
          values: { provider: name, model: id },
          context,
          collectors,
        });
      }

      return;
    }

    if (!isHttpURL(url)) {
      addMessage({
        strKey: 'invalid_ai_provider_url',
        values: { provider: name, url },
        context,
        collectors,
      });
    }
  });
};

/**
 * Warn about the endpoint options of a built-in provider and its models, which are ignored, so the
 * requests go to the provider’s own API rather than, e.g., a proxy the configuration names.
 * @param {object} args Arguments.
 * @param {AiProviderConfig} args.provider Provider.
 * @param {CmsConfig} args.cmsConfig CMS configuration.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const checkIgnoredEndpointOptions = ({ provider, cmsConfig, collectors }) => {
  const { vendor, models } = provider;

  const hasEndpointOption = [provider, ...(Array.isArray(models) ? models : [])].some(
    (item) => isObject(item) && ENDPOINT_OPTIONS.some((option) => option in item),
  );

  if (hasEndpointOption) {
    addMessage({
      type: 'warning',
      strKey: 'ai_provider_endpoint_ignored',
      values: { vendor },
      context: { cmsConfig },
      collectors,
    });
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
  const context = { cmsConfig };

  providers.forEach((provider) => {
    const { vendor, name, apiKey, models } = provider ?? {};

    // A key in the configuration is readable by anyone who can read the file, so it’s not used:
    // each user enters their own key instead
    if (isNonEmptyString(apiKey) && !INPUT_VARIABLE_REGEX.test(apiKey)) {
      addMessage({
        type: 'warning',
        strKey: 'ai_provider_api_key_exposed',
        values: { provider: name ?? vendor },
        context,
        collectors,
      });
    }

    if (vendor !== CUSTOM_VENDOR) {
      // The JSON schema reports a provider that isn’t an object
      if (isObject(provider)) {
        checkIgnoredEndpointOptions({ provider, cmsConfig, collectors });
      }

      return;
    }

    if (!isNonEmptyString(name)) {
      addMessage({ strKey: 'ai_provider_missing_name', context, collectors });

      return;
    }

    if (names.has(name)) {
      addMessage({
        strKey: 'duplicate_ai_provider_name',
        values: { provider: name },
        context,
        collectors,
      });

      return;
    }

    names.add(name);

    // Unlike VS Code, the CMS doesn’t discover the models from the endpoint
    if (!Array.isArray(models) || !models.length) {
      addMessage({
        type: 'warning',
        strKey: 'ai_provider_no_models',
        values: { provider: name },
        context,
        collectors,
      });

      return;
    }

    checkEndpointURLs({ provider, cmsConfig, collectors });
  });
};
