import { beforeEach, describe, expect, test, vi } from 'vitest';

import { parseAiProviders } from '$lib/services/config/parser/ai-providers';
import { addMessage } from '$lib/services/config/parser/utils/validator';

vi.mock('$lib/services/config/parser/utils/validator');
vi.mock('$lib/services/integrations/ai', async () => {
  const { checkCustomProviderName } = await vi.importActual('$lib/services/integrations/ai');

  return {
    CUSTOM_VENDOR: 'customendpoint',
    ENDPOINT_OPTIONS: ['url', 'apiType', 'reasoningEffortFormat', 'requestHeaders'],
    checkCustomProviderName,
  };
});

/** @type {any} */
const collectors = { errors: new Set(), warnings: new Set() };

/**
 * Run the parser with the given option value.
 * @param {any} providers `ai_providers` option value.
 * @returns {{ cmsConfig: any }} Context the messages are added with.
 */
const check = (providers) => {
  /** @type {any} */
  const cmsConfig = { ai_providers: providers };

  parseAiProviders(cmsConfig, collectors);

  return { cmsConfig };
};

describe('parseAiProviders', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  test('ignores a missing or non-array option', () => {
    check(undefined);
    check({ vendor: 'customendpoint' });
    check('openai');
    expect(addMessage).not.toHaveBeenCalled();
  });

  test('accepts a valid configuration', () => {
    check([
      // eslint-disable-next-line no-template-curly-in-string
      { vendor: 'anthropic', apiKey: '${input:anthropicKey}', models: [{ id: 'claude-x' }] },
      { vendor: 'openai' },
      {
        vendor: 'customendpoint',
        name: 'Local',
        url: 'http://localhost:11434/v1',
        models: [{ id: 'llama' }, { id: 'qwen', url: 'https://example.com/v1/chat/completions' }],
      },
      {
        vendor: 'customendpoint',
        name: 'Remote',
        // eslint-disable-next-line no-template-curly-in-string
        apiKey: '${input:remoteKey}',
        models: [{ id: 'model', url: 'https://example.com/v1' }],
      },
    ]);
    expect(addMessage).not.toHaveBeenCalled();
  });

  test('ignores a non-object provider', () => {
    check([null]);
    expect(addMessage).not.toHaveBeenCalled();
  });

  test('warns about a literal API key of a built-in or custom provider', () => {
    const context = check([
      { vendor: 'openai', apiKey: 'sk-abc' },
      { vendor: 'customendpoint', name: 'Local', apiKey: 'abc', url: 'https://a.b', models: [{}] },
    ]);

    expect(addMessage).toHaveBeenCalledTimes(2);
    expect(addMessage).toHaveBeenNthCalledWith(1, {
      type: 'warning',
      strKey: 'ai_provider_api_key_exposed',
      values: { provider: 'openai' },
      context,
      collectors,
    });
    expect(addMessage).toHaveBeenNthCalledWith(2, {
      type: 'warning',
      strKey: 'ai_provider_api_key_exposed',
      values: { provider: 'Local' },
      context,
      collectors,
    });
  });

  test('says nothing about an empty API key', () => {
    check([{ vendor: 'openai', apiKey: '' }]);
    expect(addMessage).not.toHaveBeenCalled();
  });

  test('reports a custom endpoint without a name', () => {
    const context = check([
      { vendor: 'customendpoint', models: [] },
      { vendor: 'customendpoint', name: '', models: [] },
    ]);

    expect(addMessage).toHaveBeenCalledTimes(2);
    expect(addMessage).toHaveBeenCalledWith({
      strKey: 'ai_provider_missing_name',
      context,
      collectors,
    });
  });

  test('reports a duplicate custom endpoint name', () => {
    const provider = { vendor: 'customendpoint', name: 'Local', url: 'https://a.b', models: [{}] };
    const context = check([provider, provider, provider]);

    expect(addMessage).toHaveBeenCalledTimes(2);
    expect(addMessage).toHaveBeenCalledWith({
      strKey: 'duplicate_ai_provider_name',
      values: { provider: 'Local' },
      context,
      collectors,
    });
  });

  test('warns about a custom endpoint without models', () => {
    const context = check([
      { vendor: 'customendpoint', name: 'A', url: 'invalid' },
      { vendor: 'customendpoint', name: 'B', url: 'invalid', models: [] },
      { vendor: 'customendpoint', name: 'C', url: 'invalid', models: 'llama' },
    ]);

    expect(addMessage).toHaveBeenCalledTimes(3);
    ['A', 'B', 'C'].forEach((provider) => {
      expect(addMessage).toHaveBeenCalledWith({
        type: 'warning',
        strKey: 'ai_provider_no_models',
        values: { provider },
        context,
        collectors,
      });
    });
  });

  test('reports an invalid provider URL', () => {
    const context = check([
      { vendor: 'customendpoint', name: 'Local', url: 'localhost:11434', models: [{ id: 'a' }] },
    ]);

    expect(addMessage).toHaveBeenCalledExactlyOnceWith({
      strKey: 'invalid_ai_provider_url',
      values: { provider: 'Local', url: 'localhost:11434' },
      context,
      collectors,
    });
  });

  test('reports a model without a URL when the provider has none', () => {
    const context = check([
      {
        vendor: 'customendpoint',
        name: 'Local',
        url: '',
        models: [{ id: 'a' }, { id: 'b', url: '' }, { id: 'c', url: 'https://a.b' }],
      },
    ]);

    expect(addMessage).toHaveBeenCalledTimes(2);
    ['a', 'b'].forEach((model) => {
      expect(addMessage).toHaveBeenCalledWith({
        strKey: 'ai_model_missing_url',
        values: { provider: 'Local', model },
        context,
        collectors,
      });
    });
  });

  test('skips a model that is not an object, which the JSON schema reports', () => {
    check([
      {
        vendor: 'customendpoint',
        name: 'Local',
        models: [null, 'llama'],
      },
    ]);

    expect(addMessage).not.toHaveBeenCalled();
  });

  test('warns about the endpoint options of a built-in provider and its models', () => {
    [
      { vendor: 'openai', url: 'https://proxy.example/v1', models: [{ id: 'a' }] },
      { vendor: 'anthropic', models: [{ id: 'a', requestHeaders: { 'x-a': 'b' } }] },
      { vendor: 'gemini', models: [null, { id: 'a', apiType: 'responses' }] },
      { vendor: 'mistral', models: [{ id: 'a', reasoningEffortFormat: 'messages' }] },
    ].forEach((provider) => {
      vi.resetAllMocks();

      const context = check([provider]);

      expect(addMessage).toHaveBeenCalledExactlyOnceWith({
        type: 'warning',
        strKey: 'ai_provider_endpoint_ignored',
        values: { vendor: provider.vendor },
        context,
        collectors,
      });
    });
  });

  test('doesn’t warn about a built-in provider without endpoint options', () => {
    check([
      { vendor: 'openai', models: [{ id: 'a', name: 'A', supportsReasoningEffort: ['low'] }] },
      { vendor: 'deepseek', models: 'invalid' },
      { vendor: 'mistral' },
    ]);

    expect(addMessage).not.toHaveBeenCalled();
  });

  test('reports an invalid model URL', () => {
    const context = check([
      {
        vendor: 'customendpoint',
        name: 'Local',
        url: 'https://a.b',
        models: [{ id: 'a', url: 'ftp://a.b' }],
      },
    ]);

    expect(addMessage).toHaveBeenCalledExactlyOnceWith({
      strKey: 'invalid_ai_provider_url',
      values: { provider: 'Local', url: 'ftp://a.b' },
      context,
      collectors,
    });
  });
});
