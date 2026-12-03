import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getAiServices } from '$lib/services/integrations/ai';
import google from '$lib/services/integrations/translators/google';

import {
  getSelectedTranslatorOptionValue,
  getTranslationService,
  getTranslatorOptionGroups,
  getTranslatorOptionValue,
  machineTranslationServices,
  selectTranslator,
  translator,
} from '.';

/**
 * @import { AiService } from '$lib/types/private';
 */

vi.mock('$lib/services/integrations/translators/google', () => ({
  default: {
    serviceId: 'google',
    serviceLabel: 'Google Cloud Translation',
    apiLabel: 'Cloud Translation API',
    apiKeyPattern: /^AIza/,
    apiKeyRequired: true,
    markdownSupported: false,
    availability: vi.fn(),
    translate: vi.fn(),
  },
}));

vi.mock('$lib/services/integrations/ai/client', () => ({ complete: vi.fn() }));
vi.mock('$lib/services/integrations/ai', () => ({
  CUSTOM_VENDOR: 'customendpoint',
  getAiServices: vi.fn(),
}));

/** @type {{ defaultTranslationService?: string, defaultTranslationModel?: string }} */
const mockPrefs = vi.hoisted(() => ({}));

vi.mock('$lib/services/user/prefs.svelte', () => ({ prefs: mockPrefs }));

/**
 * Create an AI service.
 * @param {string} serviceId Service ID.
 * @param {string} serviceLabel Service label.
 * @param {string[]} modelIds Model IDs.
 * @returns {AiService} Service.
 */
const createService = (serviceId, serviceLabel, modelIds) =>
  /** @type {AiService} */ ({
    serviceId,
    serviceLabel,
    apiLabel: `${serviceLabel} API`,
    apiKeyPattern: /^\S+$/,
    apiKeyRequired: true,
    models: modelIds.map((id) => ({ id, name: id.toUpperCase() })),
  });

/** @type {Record<string, AiService>} */
let aiServices;

beforeEach(() => {
  aiServices = {
    anthropic: createService('anthropic', 'Anthropic Claude', ['haiku', 'sonnet']),
    'customendpoint:Local': createService('customendpoint:Local', 'Local', ['org/model']),
  };
  vi.mocked(getAiServices).mockImplementation(() => aiServices);
  delete mockPrefs.defaultTranslationService;
  delete mockPrefs.defaultTranslationModel;
});

describe('machineTranslationServices', () => {
  it('should only include the dedicated machine translation services', () => {
    expect(machineTranslationServices).toEqual({ google });
  });
});

describe('getTranslationService()', () => {
  it('should return a machine translation service', () => {
    expect(getTranslationService('google')).toBe(google);
    expect(getAiServices).not.toHaveBeenCalled();
  });

  it('should fall back to Google for an unknown service', () => {
    expect(getTranslationService('customendpoint:Removed', 'model')).toBe(google);
  });

  it('should find a custom endpoint whose URLs point to another host by its name', () => {
    aiServices['customendpoint:Moved@https://b.example'] = {
      ...createService('customendpoint:Moved@https://b.example', 'Moved', ['m']),
      custom: true,
    };

    expect(getTranslationService('customendpoint:Moved@https://a.example', 'm')).toMatchObject({
      serviceId: 'customendpoint:Moved@https://b.example',
      modelId: 'm',
    });
    // Another name isn’t matched, even one that starts with this name and `@`
    expect(getTranslationService('customendpoint:Mov@https://a.example', 'm')).toBe(google);
    expect(getTranslationService('customendpoint:Moved@x@https://a.example', 'm')).toBe(google);
    expect(getTranslationService('anthropic:Moved@https://a.example', 'm')).toBe(google);
  });

  it('should not take an inherited object property for a service', () => {
    expect(getTranslationService('toString')).toBe(google);
    expect(getTranslationService('constructor')).toBe(google);
  });

  it('should return a service backed by the given model', () => {
    const service = getTranslationService('anthropic', 'sonnet');

    expect(service).toMatchObject({
      serviceId: 'anthropic',
      serviceLabel: 'Anthropic Claude',
      apiLabel: 'Anthropic Claude API',
      apiKeyRequired: true,
      modelId: 'sonnet',
      markdownSupported: true,
    });
  });

  it('should use the newest model of the same family for a replaced model', () => {
    aiServices.anthropic = createService('anthropic', 'Anthropic Claude', [
      'claude-haiku-6-5',
      'claude-sonnet-6-5',
    ]);
    aiServices.anthropic.defaultModel = 'claude-haiku-6-5';

    // A user who picked Sonnet keeps Sonnet rather than getting the default model
    expect(getTranslationService('anthropic', 'claude-sonnet-5-5').modelId).toBe(
      'claude-sonnet-6-5',
    );
    expect(getTranslationService('anthropic', 'claude-haiku-5-5').modelId).toBe('claude-haiku-6-5');
  });

  it('should use the default model when none or an unknown one is given', () => {
    aiServices.anthropic.defaultModel = 'sonnet';

    expect(getTranslationService('anthropic').modelId).toBe('sonnet');
    expect(getTranslationService('anthropic', 'removed').modelId).toBe('sonnet');
    expect(getTranslationService('anthropic', 'haiku').modelId).toBe('haiku');
  });

  it('should fall back to the first model without a default model, or an unknown one', () => {
    aiServices.anthropic.defaultModel = 'removed';
    expect(getTranslationService('anthropic').modelId).toBe('haiku');
    delete aiServices.anthropic.defaultModel;

    expect(getTranslationService('anthropic').modelId).toBe('haiku');
    expect(getTranslationService('anthropic', 'removed').modelId).toBe('haiku');
  });

  it('should cache the service per AI service and model', () => {
    const haiku = getTranslationService('anthropic', 'haiku');

    expect(getTranslationService('anthropic', 'haiku')).toBe(haiku);
    expect(getTranslationService('anthropic')).toBe(haiku);
    expect(getTranslationService('anthropic', 'sonnet')).not.toBe(haiku);

    // A new configuration creates new service objects
    aiServices = {
      anthropic: createService('anthropic', 'Anthropic Claude', ['haiku', 'sonnet']),
    };

    const newHaiku = getTranslationService('anthropic', 'haiku');

    expect(newHaiku).not.toBe(haiku);
    expect(newHaiku.modelId).toBe('haiku');
  });
});

describe('translator', () => {
  it('should default to Google', () => {
    expect(translator.current).toBe(google);
  });

  it('should follow the preferred service and model', () => {
    mockPrefs.defaultTranslationService = 'anthropic';
    expect(translator.current.modelId).toBe('haiku');

    mockPrefs.defaultTranslationModel = 'sonnet';
    expect(translator.current).toBe(getTranslationService('anthropic', 'sonnet'));
  });

  it('should fall back to Google for an unknown service', () => {
    mockPrefs.defaultTranslationService = 'unknown';
    expect(translator.current).toBe(google);
  });
});

describe('getTranslatorOptionValue()', () => {
  it('should hold the service ID and the model ID, if any, in a JSON array', () => {
    expect(getTranslatorOptionValue('google')).toBe('["google"]');
    expect(getTranslatorOptionValue('customendpoint:Local', 'org/model')).toBe(
      '["customendpoint:Local","org/model"]',
    );
  });
});

describe('getTranslatorOptionGroups()', () => {
  it('should list the machine translation services, then each AI service’s models', () => {
    // The provider’s short label heads its models, or else the service label
    aiServices.anthropic.providerLabel = 'Anthropic';

    expect(getTranslatorOptionGroups()).toEqual([
      { options: [{ label: 'Google Cloud Translation', value: '["google"]' }] },
      {
        label: 'Anthropic',
        options: [
          { label: 'HAIKU', value: '["anthropic","haiku"]' },
          { label: 'SONNET', value: '["anthropic","sonnet"]' },
        ],
      },
      {
        label: 'Local',
        options: [{ label: 'ORG/MODEL', value: '["customendpoint:Local","org/model"]' }],
      },
    ]);
  });
});

describe('getSelectedTranslatorOptionValue()', () => {
  it('should return the value of the selected service', () => {
    expect(getSelectedTranslatorOptionValue()).toBe('["google"]');

    mockPrefs.defaultTranslationService = 'anthropic';
    expect(getSelectedTranslatorOptionValue()).toBe('["anthropic","haiku"]');
  });
});

describe('selectTranslator()', () => {
  it('should save the service and the model of the option in the preferences', () => {
    selectTranslator('["customendpoint:Local","org/model"]');
    expect(mockPrefs).toEqual({
      defaultTranslationService: 'customendpoint:Local',
      defaultTranslationModel: 'org/model',
    });
    expect(getSelectedTranslatorOptionValue()).toBe('["customendpoint:Local","org/model"]');

    selectTranslator('["google"]');
    expect(mockPrefs).toEqual({
      defaultTranslationService: 'google',
      defaultTranslationModel: undefined,
    });
    expect(translator.current).toBe(google);
  });
});
