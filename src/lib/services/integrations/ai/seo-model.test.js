import { beforeEach, describe, expect, it, vi } from 'vitest';

import { builtInAiServices, getAiServices } from '$lib/services/integrations/ai';

import { seoModelPreference } from './seo-model';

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
  const { service, model } = seoModelPreference.getSelected();

  return [service.serviceId, model.id];
};

describe('AI models for SEO', () => {
  beforeEach(() => {
    Object.keys(mockPrefs).forEach((key) => {
      delete mockPrefs[key];
    });
    seoModelPreference.apiKeyRequest.current = undefined;
    vi.mocked(getAiServices).mockReturnValue({
      ...builtInAiServices,
      [customService.serviceId]: customService,
    });
  });

  it('should list every model', () => {
    const groups = seoModelPreference.getOptionGroups();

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
    seoModelPreference.select('["anthropic","claude-opus-5-5"]');
    expect(mockPrefs.defaultVisionModel).toBe('claude-opus-5-5');
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-opus-5-5']);
    expect(seoModelPreference.getSelectedOptionValue()).toBe('["anthropic","claude-opus-5-5"]');

    // Replaced by a newer version
    seoModelPreference.select('["anthropic","claude-sonnet-4-0"]');
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-sonnet-5-5']);
  });

  it('should ask for an API key only if there’s none', async () => {
    mockPrefs.apiKeys = { anthropic: 'key' };
    expect((await seoModelPreference.request())?.apiKey).toBe('key');

    mockPrefs.apiKeys = {};
    seoModelPreference.select(JSON.stringify([customService.serviceId, 'text']));
    expect((await seoModelPreference.request())?.apiKey).toBe('');
    expect(seoModelPreference.apiKeyRequest.current).toBeUndefined();

    seoModelPreference.select('["openai","gpt-6-luna"]');

    const promise = seoModelPreference.request();

    seoModelPreference.apiKeyRequest.current?.respond('new');
    expect(await promise).toMatchObject({
      service: { serviceId: 'openai' },
      model: { id: 'gpt-6-luna' },
      apiKey: 'new',
    });

    const cancelled = seoModelPreference.request();

    seoModelPreference.apiKeyRequest.current?.respond(undefined);
    expect(await cancelled).toBeUndefined();
  });
});
