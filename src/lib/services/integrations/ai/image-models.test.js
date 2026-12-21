import { beforeEach, describe, expect, test } from 'vitest';

import { prefs } from '$lib/services/user/prefs.svelte';

import { imageModelPreference } from './image-models';

/**
 * Get the IDs of the selected service and model.
 * @returns {string[]} IDs.
 */
const getSelectedIds = () => {
  const { service, model } = imageModelPreference.getSelected();

  return [service.serviceId, model.id];
};

describe('image models', () => {
  beforeEach(() => {
    prefs.apiKeys = {};
    prefs.defaultImageService = undefined;
    prefs.defaultImageModel = undefined;
  });

  test('selects a service the user has an API key for by default', () => {
    expect(getSelectedIds()).toEqual(['google-ai', 'gemini-3.1-flash-lite-image']);
    prefs.apiKeys = { openai: 'sk-test' };
    expect(getSelectedIds()).toEqual(['openai', 'gpt-image-2.6-flare']);
  });

  test('remembers the model picked by the user', () => {
    prefs.apiKeys = { openai: 'sk-test' };
    imageModelPreference.select('["google-ai","gemini-nano-banana-3"]');
    expect(getSelectedIds()).toEqual(['google-ai', 'gemini-nano-banana-3']);
    expect(imageModelPreference.getSelectedOptionValue()).toBe(
      '["google-ai","gemini-nano-banana-3"]',
    );
  });

  test('lists the models of each service', () => {
    const groups = imageModelPreference.getOptionGroups();

    expect(groups.map(({ label }) => label)).toEqual(['Google', 'OpenAI']);
    expect(groups[1].options[0]).toEqual({
      label: 'GPT-Image-2.6 Flare',
      value: '["openai","gpt-image-2.6-flare"]',
    });
  });

  test('gives way to a newer version of the model', () => {
    prefs.defaultImageService = 'openai';
    prefs.defaultImageModel = 'gpt-image-2.5-sunburst';
    expect(getSelectedIds()).toEqual(['openai', 'gpt-image-2.6-sunburst']);
    prefs.defaultImageModel = 'dall-e-3';
    expect(getSelectedIds()).toEqual(['openai', 'gpt-image-2.6-flare']);
  });
});
