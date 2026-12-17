import { beforeEach, describe, expect, it, vi } from 'vitest';

import { builtInAiServices, getAiServices } from '$lib/services/integrations/ai';

import {
  getSelectedVisionModel,
  getSelectedVisionModelOptionValue,
  getVisionModelOptionGroups,
  requestVisionApiKey,
  selectVisionModel,
  visionApiKeyRequest,
} from './vision';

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
  const { service, model } = getSelectedVisionModel();

  return [service.serviceId, model.id];
};

describe('AI vision models', () => {
  beforeEach(() => {
    Object.keys(mockPrefs).forEach((key) => {
      delete mockPrefs[key];
    });
    visionApiKeyRequest.current = undefined;
    vi.mocked(getAiServices).mockReturnValue({
      ...builtInAiServices,
      [customService.serviceId]: customService,
      text: { ...customService, serviceId: 'text', models: [customService.models[0]] },
    });
  });

  it('should list only the models that accept images', () => {
    const groups = getVisionModelOptionGroups();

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
    selectVisionModel('["anthropic","claude-opus-5-5"]');
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-opus-5-5']);
    expect(getSelectedVisionModelOptionValue()).toBe('["anthropic","claude-opus-5-5"]');

    // Replaced by a newer version
    selectVisionModel('["anthropic","claude-sonnet-4-0"]');
    expect(getSelectedIds()).toEqual(['anthropic', 'claude-sonnet-5-5']);

    // A model that takes no images
    selectVisionModel(JSON.stringify([customService.serviceId, 'text']));
    expect(getSelectedIds()).toEqual([customService.serviceId, 'llava']);
  });

  it('should ask for an API key only if there’s none', async () => {
    mockPrefs.apiKeys = { anthropic: 'key' };
    expect(await requestVisionApiKey()).toBe('key');

    mockPrefs.apiKeys = {};
    selectVisionModel(JSON.stringify([customService.serviceId, 'llava']));
    expect(await requestVisionApiKey()).toBe('');
    expect(visionApiKeyRequest.current).toBeUndefined();

    selectVisionModel('["openai","gpt-6-luna"]');

    const promise = requestVisionApiKey();

    visionApiKeyRequest.current?.respond('new');
    expect(await promise).toBe('new');
  });
});
