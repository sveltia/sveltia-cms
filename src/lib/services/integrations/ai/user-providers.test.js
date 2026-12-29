import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MODEL_PREF_KEYS } from '$lib/services/integrations/ai/model-pref-keys';
import { prefs } from '$lib/services/user/prefs.svelte';

import {
  deleteUserModel,
  findUserProvider,
  getProviderChoices,
  getProviderDraft,
  getProviderKey,
  getUserModels,
  getUserProviders,
  NEW_PROVIDER_KEY,
  saveUserModel,
  validateModel,
  validateProvider,
} from './user-providers';

const { mockCmsConfig } = vi.hoisted(() => ({
  mockCmsConfig: /** @type {{ current: any }} */ ({ current: undefined }),
}));

vi.mock('$lib/services/config/state', () => ({ cmsConfig: mockCmsConfig }));

const LOCAL = {
  provider: { vendor: 'customendpoint', name: 'Ollama', url: 'http://localhost:11434' },
  model: { id: 'llama3.1:8b' },
};

beforeEach(() => {
  mockCmsConfig.current = undefined;
  delete prefs.aiProviders;
  prefs.apiKeys = {};

  /** @type {const} */ (['Translation', 'Vision', 'Seo', 'Assistant', 'Image']).forEach((task) => {
    delete prefs[`default${task}Service`];
  });
});

describe('getProviderKey', () => {
  it('should key a custom endpoint by name and a built-in provider by vendor', () => {
    expect(getProviderKey({ vendor: 'customendpoint', name: 'A' })).toBe('customendpoint:A');
    expect(getProviderKey({ vendor: 'openai' })).toBe('openai');
  });
});

describe('validateProvider', () => {
  it('should check the name and the URL', () => {
    mockCmsConfig.current = {
      ai_providers: [{ vendor: 'customendpoint', name: 'Gateway' }, { vendor: 'openai' }, {}],
    };
    saveUserModel(LOCAL);

    expect(validateProvider({ vendor: 'customendpoint', name: ' ' })).toBe('missing_name');
    expect(validateProvider({ vendor: 'customendpoint' })).toBe('missing_name');
    expect(validateProvider({ vendor: 'customendpoint', name: 'Gateway' })).toBe('duplicate_name');
    expect(validateProvider({ vendor: 'customendpoint', name: 'Ollama' })).toBe('duplicate_name');
    // A built-in provider’s name, however it’s written
    expect(validateProvider({ vendor: 'customendpoint', name: 'openai gpt' })).toBe(
      'duplicate_name',
    );
    expect(validateProvider({ vendor: 'customendpoint', name: ' Anthropic ' })).toBe(
      'duplicate_name',
    );
    expect(
      validateProvider({ vendor: 'customendpoint', name: 'Ollama' }, 'customendpoint:Ollama'),
    ).toBeUndefined();
    expect(validateProvider({ vendor: 'customendpoint', name: 'X', url: 'ftp://x' })).toBe(
      'invalid_url',
    );
    expect(
      validateProvider({ vendor: 'customendpoint', name: 'X', url: 'http://x' }),
    ).toBeUndefined();
    expect(validateProvider({ vendor: 'customendpoint', name: 'X', url: ' ' })).toBeUndefined();
  });
});

describe('validateProvider with other models', () => {
  it('should require the default URL while another model relies on it', () => {
    saveUserModel(LOCAL);
    saveUserModel({ ...LOCAL, model: { id: 'own', url: 'http://localhost:1' } });

    const draft = { vendor: 'customendpoint', name: 'Ollama', url: '' };
    const key = 'customendpoint:Ollama';

    expect(validateProvider(draft, key, ['llama3.1:8b'])).toBe('missing_url');
    expect(validateProvider(draft, key, ['own'])).toBeUndefined();
    expect(validateProvider({ ...draft, name: 'New' }, 'customendpoint:Gone')).toBeUndefined();
  });
});

describe('validateModel', () => {
  const base = { custom: true, otherIds: ['a'], providerUrl: undefined };

  it('should check the ID, the URL and the other models', () => {
    expect(validateModel({ ...base, model: { id: ' ' } })).toBe('missing_id');
    expect(validateModel({ ...base, model: /** @type {any} */ ({}) })).toBe('missing_id');
    expect(validateModel({ ...base, model: { id: 'a' } })).toBe('duplicate_id');
    expect(validateModel({ ...base, model: { id: 'b' } })).toBe('missing_url');
    expect(validateModel({ ...base, model: { id: 'b' }, providerUrl: ' ' })).toBe('missing_url');
    expect(validateModel({ ...base, model: { id: 'b' }, providerUrl: 'http://x' })).toBeUndefined();
    expect(validateModel({ ...base, model: { id: 'b', url: 'nope' } })).toBe('invalid_url');
    expect(validateModel({ ...base, model: { id: 'b', url: 'http://x' } })).toBeUndefined();
    expect(validateModel({ ...base, custom: false, model: { id: 'b' } })).toBeUndefined();
  });
});

describe('saveUserModel', () => {
  it('should add a custom endpoint with its key', () => {
    saveUserModel({
      ...LOCAL,
      provider: { ...LOCAL.provider, apiType: 'responses', apiKey: ' secret ' },
      model: { id: 'llama3.1:8b', name: 'Llama', vision: false, thinking: false, url: '' },
    });

    expect(getUserProviders()).toEqual([
      {
        vendor: 'customendpoint',
        name: 'Ollama',
        apiType: 'responses',
        url: 'http://localhost:11434',
        // eslint-disable-next-line no-template-curly-in-string
        apiKey: '${input:apiKey}',
        models: [{ id: 'llama3.1:8b', name: 'Llama' }],
      },
    ]);
    expect(prefs.apiKeys?.['customendpoint:Ollama@http://localhost:11434']).toBe('secret');
    expect(findUserProvider('customendpoint:Ollama')?.name).toBe('Ollama');
    expect(findUserProvider('openai')).toBeUndefined();
    expect(getUserModels()).toEqual([
      expect.objectContaining({
        providerKey: 'customendpoint:Ollama',
        providerLabel: 'Ollama',
        label: 'Llama',
      }),
    ]);
  });

  it('should keep `toolCalling` turned off', () => {
    saveUserModel({ ...LOCAL, model: { id: 'gemma', toolCalling: false } });

    expect(getUserProviders()[0].models).toEqual([{ id: 'gemma', toolCalling: false }]);
  });

  it('should add a model to a built-in provider without endpoint options', () => {
    saveUserModel({
      provider: { vendor: 'openai', name: 'ignored', url: 'https://evil.example' },
      model: { id: 'gpt-new', url: 'https://evil.example', apiType: 'responses', vision: true },
    });
    saveUserModel({ provider: { vendor: 'openai' }, model: { id: 'gpt-newer' } });
    saveUserModel({ provider: { vendor: 'unknown' }, model: { id: 'x' } });

    expect(getUserProviders()[0]).toEqual({
      vendor: 'openai',
      models: [{ id: 'gpt-new', vision: true }, { id: 'gpt-newer' }],
    });
    expect(getUserModels()[0].providerLabel).toBe('OpenAI GPT');
    expect(getUserModels().map(({ label }) => label)).toEqual(['gpt-new', 'gpt-newer', 'x']);
    expect(getUserModels().at(-1)?.providerLabel).toBe('unknown');
  });

  it('should replace a model in place and keep the others', () => {
    saveUserModel(LOCAL);
    saveUserModel({ ...LOCAL, model: { id: 'b' } });
    saveUserModel({
      ...LOCAL,
      providerKey: 'customendpoint:Ollama',
      model: { id: 'llama-new', thinking: true },
      original: { providerKey: 'customendpoint:Ollama', modelId: 'llama3.1:8b' },
    });
    // Same ID, no original
    saveUserModel({
      ...LOCAL,
      providerKey: 'customendpoint:Ollama',
      model: { id: 'b', vision: true },
    });

    expect(getUserProviders()[0].models).toEqual([
      { id: 'llama-new', thinking: true },
      { id: 'b', vision: true },
    ]);
  });

  it('should rename a provider and move its key and the model choices', () => {
    saveUserModel({ ...LOCAL, provider: { ...LOCAL.provider, apiKey: 'k' } });

    const oldId = 'customendpoint:Ollama@http://localhost:11434';

    prefs.defaultVisionService = oldId;
    prefs.defaultSeoService = 'openai';

    saveUserModel({
      providerKey: 'customendpoint:Ollama',
      provider: { vendor: 'customendpoint', name: 'Mine', url: 'http://127.0.0.1:1234' },
      model: { id: 'llama3.1:8b' },
      original: { providerKey: 'customendpoint:Ollama', modelId: 'llama3.1:8b' },
    });

    const newId = 'customendpoint:Mine@http://127.0.0.1:1234';

    expect(getUserProviders()).toHaveLength(1);
    expect(getUserProviders()[0].apiKey).toBeUndefined();
    expect(prefs.apiKeys?.[oldId]).toBeUndefined();
    expect(prefs.apiKeys?.[newId]).toBeUndefined();
    expect(prefs.defaultVisionService).toBe(newId);
    expect(prefs.defaultSeoService).toBe('openai');
  });

  it('should move a model to another provider and drop the empty one', () => {
    saveUserModel({ ...LOCAL, provider: { ...LOCAL.provider, apiKey: 'k' } });
    prefs.defaultTranslationService = 'customendpoint:Ollama@http://localhost:11434';
    saveUserModel({
      provider: { vendor: 'customendpoint', name: 'Other', url: 'http://other.example' },
      model: { id: 'llama3.1:8b' },
      original: { providerKey: 'customendpoint:Ollama', modelId: 'llama3.1:8b' },
    });

    expect(getUserProviders().map(({ name }) => name)).toEqual(['Other']);
    expect(prefs.apiKeys).toEqual({});
    expect(prefs.defaultTranslationService).toBeUndefined();
  });

  it('should follow a provider whose key has no value in the preferences', () => {
    prefs.apiKeys = undefined;
    saveUserModel(LOCAL);
    saveUserModel({
      providerKey: 'customendpoint:Ollama',
      provider: { ...LOCAL.provider, name: 'Renamed' },
      model: { id: 'llama3.1:8b' },
    });
    deleteUserModel({ providerKey: 'customendpoint:Renamed', modelId: 'llama3.1:8b' });

    expect(getUserProviders()).toEqual([]);
  });

  it('should ignore an original provider that no longer exists', () => {
    saveUserModel({
      ...LOCAL,
      original: { providerKey: 'customendpoint:Gone', modelId: 'x' },
    });

    expect(getUserProviders()).toHaveLength(1);
  });
});

describe('deleteUserModel', () => {
  it('should remove a model, and the provider with its last one', () => {
    saveUserModel({ ...LOCAL, provider: { ...LOCAL.provider, apiKey: 'k' } });
    saveUserModel({ ...LOCAL, providerKey: 'customendpoint:Ollama', model: { id: 'b' } });
    prefs.defaultAssistantService = 'customendpoint:Ollama@http://localhost:11434';

    deleteUserModel({ providerKey: 'customendpoint:Ollama', modelId: 'b' });
    expect(getUserProviders()[0].models).toEqual([{ id: 'llama3.1:8b' }]);
    expect(prefs.defaultAssistantService).toBeTruthy();

    deleteUserModel({ providerKey: 'customendpoint:Gone', modelId: 'x' });
    deleteUserModel({ providerKey: 'customendpoint:Ollama', modelId: 'llama3.1:8b' });
    expect(getUserProviders()).toEqual([]);
    expect(prefs.apiKeys).toEqual({});
    expect(prefs.defaultAssistantService).toBeUndefined();
  });
});

describe('model preferences', () => {
  it.each(Object.entries(MODEL_PREF_KEYS))(
    'should follow a renamed or deleted provider for the %s task',
    (_task, { serviceKey }) => {
      saveUserModel(LOCAL);
      prefs[serviceKey] = 'customendpoint:Ollama@http://localhost:11434';

      saveUserModel({
        providerKey: 'customendpoint:Ollama',
        provider: { ...LOCAL.provider, name: 'Mine' },
        model: LOCAL.model,
      });
      expect(prefs[serviceKey]).toBe('customendpoint:Mine@http://localhost:11434');

      deleteUserModel({ providerKey: 'customendpoint:Mine', modelId: 'llama3.1:8b' });
      expect(prefs[serviceKey]).toBeUndefined();
    },
  );
});

describe('getProviderChoices', () => {
  it('should list the built-in providers, then the custom endpoints the user has added', () => {
    saveUserModel(LOCAL);
    saveUserModel({ provider: { vendor: 'openai' }, model: { id: 'x' } });

    const choices = getProviderChoices();

    expect(choices.map(({ value }) => value)).toEqual([
      'anthropic',
      'deepseek',
      'gemini',
      'mistral',
      'openai',
      'customendpoint:Ollama',
    ]);
    expect(choices.at(-1)?.label).toBe('Ollama');
  });
});

describe('getProviderDraft', () => {
  it('should give empty details for a new endpoint, and the vendor for a built-in provider', () => {
    expect(getProviderDraft(NEW_PROVIDER_KEY)).toEqual({
      vendor: 'customendpoint',
      name: '',
      url: '',
      apiType: '',
      apiKey: '',
    });
    expect(getProviderDraft('openai').vendor).toBe('openai');
  });

  it('should read the details and the key of a provider the user has added', () => {
    saveUserModel({
      provider: { ...LOCAL.provider, apiType: 'messages', apiKey: 'k' },
      model: LOCAL.model,
    });

    expect(getProviderDraft('customendpoint:Ollama')).toEqual({
      vendor: 'customendpoint',
      name: 'Ollama',
      url: 'http://localhost:11434',
      apiType: 'messages',
      apiKey: 'k',
    });

    prefs.apiKeys = undefined;
    expect(getProviderDraft('customendpoint:Ollama').apiKey).toBe('');
  });
});

describe('providers saved without models or a name', () => {
  it('should be listed and changed without error', () => {
    mockCmsConfig.current = {};
    prefs.aiProviders = [
      { vendor: 'customendpoint' },
      { vendor: 'customendpoint', name: 'Bare', url: 'http://x.example' },
    ];

    expect(getUserModels()).toEqual([]);
    expect(validateProvider({ vendor: 'customendpoint', name: 'Free' })).toBeUndefined();
    expect(getProviderChoices().at(-2)?.label).toBe('');

    deleteUserModel({ providerKey: 'customendpoint:undefined', modelId: 'x' });
    saveUserModel({
      providerKey: 'customendpoint:Bare',
      provider: { vendor: 'customendpoint', name: 'Bare' },
      model: { id: 'm', url: 'http://m.example' },
    });

    expect(getUserProviders()).toEqual([
      { vendor: 'customendpoint', name: 'Bare', models: [{ id: 'm', url: 'http://m.example' }] },
    ]);
  });

  it('should not need the API keys to be there when a provider goes or moves', () => {
    saveUserModel(LOCAL);
    prefs.apiKeys = undefined;
    deleteUserModel({ providerKey: 'customendpoint:Ollama', modelId: 'llama3.1:8b' });
    expect(getUserProviders()).toEqual([]);

    saveUserModel(LOCAL);
    prefs.apiKeys = undefined;
    saveUserModel({
      providerKey: 'customendpoint:Ollama',
      provider: { ...LOCAL.provider, name: 'Mine' },
      model: LOCAL.model,
    });
    expect(getUserProviders()[0].name).toBe('Mine');
  });
});
