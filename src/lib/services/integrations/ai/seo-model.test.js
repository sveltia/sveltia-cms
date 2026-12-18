import { beforeEach, describe, expect, it, vi } from 'vitest';

import { builtInAiServices, getAiServices } from '$lib/services/integrations/ai';

import {
  getSelectedSeoModel,
  getSelectedSeoModelOptionValue,
  getSeoModelOptionGroups,
  requestSeoApiKey,
  selectSeoModel,
  seoApiKeyRequest,
} from './seo-model';

const { mockPrefs } = vi.hoisted(() => ({ mockPrefs: /** @type {Record<string, any>} */ ({}) }));

vi.mock('$lib/services/user/prefs.svelte', () => ({ prefs: mockPrefs }));
vi.mock('$lib/services/integrations/ai', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getAiServices: vi.fn(),
}));

const customService = /** @type {any} */ ({
  serviceId: 'customendpoint:Local@http://localhost',
  serviceLabel: 'Local',
  apiKeyRequired: false,
  custom: true,
  models: [
    { id: 'text', name: 'Text' },
    { id: 'llava', name: 'LLaVA', vision: true },
  ],
});

/**
 * Get the IDs of the selected service and model.
 * @returns {string[]} IDs.
 */
const getSelectedIds = () => {
  const { service, model } = getSelectedSeoModel();

  return [service.serviceId, model.id];
};

describe('AI models for SEO', () => {
  beforeEach(() => {
    Object.keys(mockPrefs).forEach((key) => {
      delete mockPrefs[key];
    });
    seoApiKeyRequest.current = undefined;
    vi.mocked(getAiServices).mockReturnValue({
      ...builtInAiServices,
      [customService.serviceId]: customService,
    });
  });

  it('should list every model', () => {
    const groups = getSeoModelOptionGroups();

    expect(groups.map(({ label }) => label)).toEqual([
      'Anthropic',
      'DeepSeek',
      'Google',
      'Mistral',
      'OpenAI',
      'Local',
    ]);
    expect(groups[5].options.map(({ label }) => label)).toEqual(['Text', 'LLaVA']);
  });

  it('should default to a service the user has a key for', () => {
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-haiku-5-5']);

    mockPrefs.apiKeys = { openai: 'key' };
    expect(getSelectedIds()).toEqual(['openai', 'gpt-6-luna']);
  });

  it('should use the selected model, apart from the one for images', () => {
    mockPrefs.apiKeys = { openai: 'key' };
    mockPrefs.defaultVisionModel = 'claude-opus-5-5';
    selectSeoModel('["anthropic","claude-opus-5-5"]');
    expect(mockPrefs.defaultVisionModel).toBe('claude-opus-5-5');
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-opus-5-5']);
    expect(getSelectedSeoModelOptionValue()).toBe('["anthropic","claude-opus-5-5"]');

    // Replaced by a newer version
    selectSeoModel('["anthropic","claude-sonnet-4-0"]');
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-sonnet-5-5']);
  });

  it('should ask for an API key only if there’s none', async () => {
    mockPrefs.apiKeys = { anthropic: 'key' };
    expect(await requestSeoApiKey()).toBe('key');

    mockPrefs.apiKeys = {};
    selectSeoModel(JSON.stringify([customService.serviceId, 'text']));
    expect(await requestSeoApiKey()).toBe('');
    expect(seoApiKeyRequest.current).toBeUndefined();

    selectSeoModel('["openai","gpt-6-luna"]');

    const promise = requestSeoApiKey();

    seoApiKeyRequest.current?.respond('new');
    expect(await promise).toBe('new');
  });
});
