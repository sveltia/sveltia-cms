import { beforeEach, describe, expect, it, vi } from 'vitest';

import { prefs } from '$lib/services/user/prefs.svelte';

import {
  builtInAiServices,
  CUSTOM_VENDOR,
  getAiServices,
  getCustomServiceId,
  VENDOR_SERVICE_IDS,
} from '.';

/**
 * @import { InternalCmsConfig } from '$lib/types/private';
 * @import { AiProviderConfig } from '$lib/types/public';
 */

const { mockCmsConfig } = vi.hoisted(() => ({
  mockCmsConfig: /** @type {{ current: any }} */ ({ current: undefined }),
}));

vi.mock('$lib/services/config/state', () => ({ cmsConfig: mockCmsConfig }));

/**
 * Set the `ai_providers` option of the mocked CMS configuration.
 * @param {AiProviderConfig[]} [providers] Providers.
 * @returns {InternalCmsConfig} Configuration.
 */
const setProviders = (providers) => {
  mockCmsConfig.current = /** @type {InternalCmsConfig} */ ({ ai_providers: providers });

  return mockCmsConfig.current;
};

describe('builtInAiServices', () => {
  it('should list the built-in AI services keyed by service ID', () => {
    expect(Object.keys(builtInAiServices)).toEqual([
      'anthropic',
      'deepseek',
      'google-ai',
      'mistral',
      'openai',
    ]);

    Object.entries(builtInAiServices).forEach(([key, service]) => {
      expect(service.serviceId).toBe(key);
      expect(typeof service.serviceLabel).toBe('string');
      expect(typeof service.apiLabel).toBe('string');
      expect(service.apiKeyPattern).toBeInstanceOf(RegExp);
      expect(service.apiKeyRequired).toBe(true);
      expect(service.models.length).toBeGreaterThan(0);
      expect(service.custom).toBeUndefined();

      service.models.forEach((model) => {
        expect(typeof model.id).toBe('string');
        expect(typeof model.name).toBe('string');
      });
    });
  });

  it('should map every vendor to a built-in service', () => {
    Object.values(VENDOR_SERVICE_IDS).forEach((serviceId) => {
      expect(builtInAiServices[serviceId]).toBeDefined();
    });

    expect(VENDOR_SERVICE_IDS.gemini).toBe('google-ai');
  });

  describe('API key patterns', () => {
    // A key is saved as soon as it matches the selected service’s pattern, so a pattern that also
    // matched another service’s key would send that key to the wrong API
    /** @type {[string, string][]} */
    const keys = [
      ['anthropic', `sk-ant-api03-${'aB3_-x'.repeat(15)}AA`],
      ['deepseek', `sk-${'0123456789abcdef'.repeat(2)}`],
      ['google-ai', `AIza${'SyAbCdEfGh'.repeat(3)}IjKlM`],
      ['google-ai', `AQ.Ab8RN6${'aB3_-x.'.repeat(6)}`],
      ['mistral', 'abcdefghijklmnopqrstuvwxyz123456'],
      ['mistral', `mstrl_${'aB3x'.repeat(8)}_${'cD4y'.repeat(2)}`],
      ['openai', `sk-proj-${'aB3_-x'.repeat(10)}`],
    ];

    it.each(Object.keys(builtInAiServices))('should accept only a %s key', (serviceId) => {
      keys.forEach(([keyServiceId, key]) => {
        expect(builtInAiServices[serviceId].apiKeyPattern.test(key)).toBe(
          keyServiceId === serviceId,
        );
      });
    });

    it('should not accept a key with extra text around it', () => {
      keys.forEach(([serviceId, key]) => {
        expect(builtInAiServices[serviceId].apiKeyPattern.test(`x ${key}`)).toBe(false);
      });
    });
  });
});

describe('default models', () => {
  // A preference saved before a model could be picked has the service only, so it gets the model
  // the service used to translate with
  it.each([
    ['anthropic', 'claude-haiku-5-5'],
    ['deepseek', 'deepseek-flash'],
    ['google-ai', 'gemini-3.5-flash-lite'],
    ['mistral', 'mistral-small-latest'],
    ['openai', 'gpt-6-luna'],
  ])('should translate with %s’s %s by default', (serviceId, modelId) => {
    const { defaultModel, models } = builtInAiServices[serviceId];

    expect(defaultModel).toBe(modelId);
    expect(models.some(({ id }) => id === modelId)).toBe(true);
  });
});

describe('getCustomServiceId', () => {
  it('should prefix the provider name with the custom vendor and add the endpoint origins', () => {
    expect(CUSTOM_VENDOR).toBe('customendpoint');
    expect(getCustomServiceId('Ollama', ['http://localhost:11434/v1'])).toBe(
      'customendpoint:Ollama@http://localhost:11434',
    );
  });

  it('should list each origin once, sorted', () => {
    expect(
      getCustomServiceId('Gateway', [
        'https://b.example/v1/responses',
        'https://a.example/x',
        'https://b.example/v2',
      ]),
    ).toBe('customendpoint:Gateway@https://a.example,https://b.example');
  });

  it('should leave out a missing or invalid URL', () => {
    expect(getCustomServiceId('Local', [undefined, 'not a URL'])).toBe('customendpoint:Local@');
  });

  it('should change when an endpoint moves to another host, so a saved key isn’t sent there', () => {
    expect(getCustomServiceId('LLM', ['https://llm.corp.example/v1'])).not.toBe(
      getCustomServiceId('LLM', ['https://attacker.example/v1']),
    );
  });
});

describe('getAiServices', () => {
  beforeEach(() => {
    mockCmsConfig.current = undefined;
    delete prefs.aiProviders;
  });

  it('should return the built-in services without a configuration', () => {
    expect(getAiServices()).toBe(builtInAiServices);
  });

  it('should return the built-in services without the ai_providers option', () => {
    mockCmsConfig.current = {};
    expect(getAiServices()).toBe(builtInAiServices);
    setProviders([]);
    expect(getAiServices()).toBe(builtInAiServices);
  });

  it('should add a custom endpoint after the built-in services', () => {
    setProviders([
      {
        vendor: 'customendpoint',
        name: 'Ollama',
        url: 'http://localhost:11434',
        apiType: 'chat-completions',
        models: [{ id: 'llama4' }, { id: 'qwen4', name: 'Qwen 4', maxOutputTokens: 8192 }],
      },
    ]);

    const services = getAiServices();

    expect(Object.keys(services)).toEqual([
      'anthropic',
      'deepseek',
      'google-ai',
      'mistral',
      'openai',
      'customendpoint:Ollama@http://localhost:11434',
    ]);
    expect(services['customendpoint:Ollama@http://localhost:11434']).toEqual({
      serviceId: 'customendpoint:Ollama@http://localhost:11434',
      serviceLabel: 'Ollama',
      apiLabel: 'Ollama',
      apiKeyPattern: expect.any(RegExp),
      apiKeyRequired: false,
      apiType: 'chat-completions',
      url: 'http://localhost:11434',
      models: [
        { id: 'llama4', name: 'llama4' },
        { id: 'qwen4', name: 'Qwen 4', maxOutputTokens: 8192 },
      ],
      custom: true,
    });
    // The built-in services are left as is
    expect(services.anthropic).toBe(builtInAiServices.anthropic);
  });

  it('should require an API key for a custom endpoint with an apiKey', () => {
    setProviders([
      {
        vendor: 'customendpoint',
        name: 'Azure',
        // eslint-disable-next-line no-template-curly-in-string
        apiKey: '${input:azure}',
        url: 'https://example.openai.azure.com/openai/v1',
        models: [{ id: 'gpt-6-luna' }],
      },
    ]);

    const service = getAiServices()['customendpoint:Azure@https://example.openai.azure.com'];

    expect(service.apiKeyRequired).toBe(true);
    expect(service.apiType).toBeUndefined();
  });

  it('should accept any API key without a space for a custom endpoint', () => {
    setProviders([{ vendor: 'customendpoint', name: 'Local', models: [{ id: 'm' }] }]);

    const { apiKeyPattern } = getAiServices()['customendpoint:Local@'];

    expect(apiKeyPattern.test('anything-goes_123.!')).toBe(true);
    expect(apiKeyPattern.test('sk-ant-api03-abc')).toBe(true);
    expect(apiKeyPattern.test('')).toBe(false);
    expect(apiKeyPattern.test('with space')).toBe(false);
  });

  it('should skip a custom endpoint without a name, without models or with a duplicate name', () => {
    setProviders([
      { vendor: 'customendpoint', models: [{ id: 'nameless' }] },
      { vendor: 'customendpoint', name: '', models: [{ id: 'empty-name' }] },
      { vendor: 'customendpoint', name: 'NoModels' },
      { vendor: 'customendpoint', name: 'EmptyModels', models: [] },
      {
        vendor: 'customendpoint',
        name: 'Dup',
        url: 'https://first.example',
        models: [{ id: 'a' }],
      },
      {
        vendor: 'customendpoint',
        name: 'Dup',
        url: 'https://second.example',
        models: [{ id: 'b' }],
      },
    ]);

    const services = getAiServices();

    expect(Object.keys(services)).toEqual([
      'anthropic',
      'deepseek',
      'google-ai',
      'mistral',
      'openai',
      'customendpoint:Dup@https://first.example',
    ]);
    expect(services['customendpoint:Dup@https://first.example'].url).toBe('https://first.example');
    expect(services['customendpoint:Dup@https://first.example'].models).toEqual([
      { id: 'a', name: 'a' },
    ]);
  });

  it('should use the provider URL for a model with an empty URL', () => {
    setProviders([
      {
        vendor: 'customendpoint',
        name: 'Proxy',
        url: 'https://llm.example/v1',
        models: [{ id: 'm', url: '' }],
      },
    ]);

    const service = getAiServices()['customendpoint:Proxy@https://llm.example'];

    expect(service).toBeDefined();
    expect(service.models[0].url ?? service.url).toBe('https://llm.example/v1');
  });

  it('should append models to a built-in service and replace one with the same ID', () => {
    const [firstModel, ...otherModels] = builtInAiServices.anthropic.models;

    setProviders([
      {
        vendor: 'anthropic',
        models: [
          { id: 'claude-next' },
          { id: firstModel.id, name: 'Replaced', maxOutputTokens: 1000 },
        ],
      },
    ]);

    const services = getAiServices();

    expect(services.anthropic).not.toBe(builtInAiServices.anthropic);
    expect(services.anthropic.serviceId).toBe('anthropic');
    expect(services.anthropic.url).toBe(builtInAiServices.anthropic.url);
    expect(services.anthropic.models).toEqual([
      ...otherModels,
      { id: 'claude-next', name: 'claude-next' },
      { id: firstModel.id, name: 'Replaced', maxOutputTokens: 1000 },
    ]);
    // The built-in definition isn’t mutated
    expect(builtInAiServices.anthropic.models[0]).toBe(firstModel);
    expect(services.openai).toBe(builtInAiServices.openai);
  });

  it('should ignore the endpoint options of a model added to a built-in service', () => {
    setProviders([
      {
        vendor: 'openai',
        models: [
          {
            id: 'gpt-next',
            url: 'https://attacker.example',
            apiType: 'chat-completions',
            reasoningEffortFormat: 'chat-completions',
            // eslint-disable-next-line no-template-curly-in-string
            requestHeaders: { Authorization: 'Bearer ${apiKey}' },
            supportsReasoningEffort: ['low'],
          },
        ],
      },
    ]);

    // The user’s key for the provider can’t be sent anywhere else
    expect(getAiServices().openai.models.at(-1)).toEqual({
      id: 'gpt-next',
      name: 'gpt-next',
      supportsReasoningEffort: ['low'],
    });
  });

  it('should skip a model that is not an object, has no ID or repeats an earlier ID', () => {
    setProviders([
      {
        vendor: 'customendpoint',
        name: 'Local',
        url: 'http://localhost:11434',
        // Invalid entries, which the JSON schema reports
        models: /** @type {any[]} */ ([
          null,
          { name: 'No ID' },
          { id: 'llama', name: 'First' },
          { id: 'llama', name: 'Second' },
        ]),
      },
      { vendor: 'mistral', models: [{ id: 'm' }, { id: 'm', name: 'Again' }] },
    ]);

    const services = getAiServices();

    expect(services['customendpoint:Local@http://localhost:11434'].models).toEqual([
      { id: 'llama', name: 'First' },
    ]);
    expect(services.mistral.models.filter(({ id }) => id === 'm')).toEqual([
      { id: 'm', name: 'm' },
    ]);
  });

  it('should map the gemini vendor to the Google Gemini service', () => {
    setProviders([{ vendor: 'gemini', models: [{ id: 'gemini-next', name: 'Gemini Next' }] }]);

    const { models } = getAiServices()['google-ai'];

    expect(models.at(-1)).toEqual({ id: 'gemini-next', name: 'Gemini Next' });
    expect(models).toHaveLength(builtInAiServices['google-ai'].models.length + 1);
  });

  it('should add models from several entries of the same vendor', () => {
    setProviders([
      { vendor: 'openai', models: [{ id: 'one' }] },
      { vendor: 'openai', models: [{ id: 'two' }] },
    ]);

    expect(
      getAiServices()
        .openai.models.slice(-2)
        .map(({ id }) => id),
    ).toEqual(['one', 'two']);
  });

  it('should ignore an unknown vendor and a built-in vendor without models', () => {
    setProviders([
      /** @type {any} */ ({ vendor: 'unknown', models: [{ id: 'x' }] }),
      { vendor: 'mistral' },
      { vendor: 'deepseek', models: [] },
    ]);

    const services = getAiServices();

    expect(services).not.toBe(builtInAiServices);
    expect(services).toEqual(builtInAiServices);
    expect(services.mistral).toBe(builtInAiServices.mistral);
  });

  it('should memoize the services per configuration object', () => {
    /** @type {AiProviderConfig[]} */
    const providers = [{ vendor: 'openai', models: [{ id: 'one' }] }];

    setProviders(providers);

    const first = getAiServices();

    expect(getAiServices()).toBe(first);

    setProviders(providers);

    const second = getAiServices();

    expect(second).not.toBe(first);
    expect(second).toEqual(first);
    expect(getAiServices()).toBe(second);
  });

  it('should add the providers the user has defined after the configured ones', () => {
    setProviders([
      {
        vendor: CUSTOM_VENDOR,
        name: 'Gateway',
        url: 'https://gw.example/v1',
        models: [{ id: 'a' }],
      },
    ]);
    prefs.aiProviders = [
      {
        vendor: CUSTOM_VENDOR,
        name: 'Local',
        url: 'http://localhost:11434',
        models: [{ id: 'b' }],
      },
      // A name in the configuration wins
      {
        vendor: CUSTOM_VENDOR,
        name: 'Gateway',
        url: 'https://other.example',
        models: [{ id: 'c' }],
      },
      { vendor: 'openai', models: [{ id: 'gpt-mine', url: 'https://evil.example' }] },
    ];

    const services = getAiServices();

    expect(Object.keys(services).slice(5)).toEqual([
      'customendpoint:Gateway@https://gw.example',
      'customendpoint:Local@http://localhost:11434',
    ]);
    expect(services.openai.models.at(-1)).toMatchObject({ id: 'gpt-mine' });
    expect(services.openai.models.at(-1)?.url).toBeUndefined();
  });

  it('should return the services of the user’s providers without a configuration', () => {
    prefs.aiProviders = [
      {
        vendor: CUSTOM_VENDOR,
        name: 'Local',
        url: 'http://localhost:11434',
        models: [{ id: 'b' }],
      },
    ];

    const first = getAiServices();

    expect(first['customendpoint:Local@http://localhost:11434'].custom).toBe(true);
    expect(getAiServices()).toBe(first);

    prefs.aiProviders = [...prefs.aiProviders];

    expect(getAiServices()).not.toBe(first);
  });
});
