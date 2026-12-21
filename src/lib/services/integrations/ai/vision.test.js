import { beforeEach, describe, expect, it, vi } from 'vitest';

import { builtInAiServices, getAiServices } from '$lib/services/integrations/ai';

import { visionModelPreference } from './vision';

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
  const { service, model } = visionModelPreference.getSelected();

  return [service.serviceId, model.id];
};

describe('AI vision models', () => {
  beforeEach(() => {
    Object.keys(mockPrefs).forEach((key) => {
      delete mockPrefs[key];
    });
    visionModelPreference.apiKeyRequest.current = undefined;
    vi.mocked(getAiServices).mockReturnValue({
      ...builtInAiServices,
      [customService.serviceId]: customService,
      text: { ...customService, serviceId: 'text', models: [customService.models[0]] },
    });
  });

  it('should list only the models that accept images', () => {
    const groups = visionModelPreference.getOptionGroups();

    expect(groups.map(({ label }) => label)).toEqual([
      'Anthropic',
      'DeepSeek',
      'Google',
      'Mistral',
      'OpenAI',
      'Local',
    ]);
    expect(groups[1].options.map(({ label }) => label)).toEqual(['DeepSeek V4.1 Flash']);
    expect(groups[5].options.map(({ label }) => label)).toEqual(['LLaVA']);
  });

  it('should default to a service the user has a key for', () => {
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-haiku-5-5']);

    mockPrefs.apiKeys = { openai: 'key' };
    expect(getSelectedIds()).toEqual(['openai', 'gpt-6-luna']);
  });

  it('should use the selected model', () => {
    mockPrefs.apiKeys = { openai: 'key' };
    visionModelPreference.select('["anthropic","claude-opus-5-6"]');
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-opus-5-6']);
    expect(visionModelPreference.getSelectedOptionValue()).toBe('["anthropic","claude-opus-5-6"]');

    // Replaced by a newer version
    visionModelPreference.select('["anthropic","claude-sonnet-4-0"]');
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-sonnet-5-6']);

    // A model that takes no images
    visionModelPreference.select(JSON.stringify([customService.serviceId, 'text']));
    expect(getSelectedIds()).toEqual([customService.serviceId, 'llava']);
  });

  it('should ask for an API key only if there’s none', async () => {
    mockPrefs.apiKeys = { anthropic: 'key' };
    expect((await visionModelPreference.request())?.apiKey).toBe('key');

    mockPrefs.apiKeys = {};
    visionModelPreference.select(JSON.stringify([customService.serviceId, 'llava']));
    expect((await visionModelPreference.request())?.apiKey).toBe('');
    expect(visionModelPreference.apiKeyRequest.current).toBeUndefined();

    visionModelPreference.select('["openai","gpt-6-luna"]');

    const promise = visionModelPreference.request();

    visionModelPreference.apiKeyRequest.current?.respond('new');
    expect(await promise).toMatchObject({
      service: { serviceId: 'openai' },
      model: { id: 'gpt-6-luna' },
      apiKey: 'new',
    });
  });
});
