import { beforeEach, describe, expect, test } from 'vitest';

import { prefs } from '$lib/services/user/prefs.svelte';

import { getAiImageServices, getSelectedImageModel, selectImageModel } from './image-models';

/**
 * Get the IDs of the selected service and model.
 * @returns {string[]} IDs.
 */
const getSelectedIds = () => {
  const { service, model } = getSelectedImageModel();

  return [service.serviceId, model.id];
};

describe('image models', () => {
  beforeEach(() => {
    prefs.apiKeys = {};
    prefs.defaultImageService = undefined;
    prefs.defaultImageModel = undefined;
  });

  test('lists the services that can generate an image', () => {
    expect(getAiImageServices().map(({ serviceId }) => serviceId)).toEqual(['google-ai', 'openai']);
  });

  test('selects a service the user has an API key for by default', () => {
    expect(getSelectedIds()).toEqual(['google-ai', 'gemini-3.1-flash-lite-image']);
    prefs.apiKeys = { openai: 'sk-test' };
    expect(getSelectedIds()).toEqual(['openai', 'gpt-image-2.6-flare']);
  });

  test('remembers the model picked by the user', () => {
    prefs.apiKeys = { openai: 'sk-test' };
    selectImageModel('gemini-nano-banana-3');
    expect(getSelectedIds()).toEqual(['google-ai', 'gemini-nano-banana-3']);

    // Not available
    selectImageModel('imagen');
    expect(getSelectedIds()).toEqual(['google-ai', 'gemini-nano-banana-3']);
  });

  test('gives way to a newer version of the model', () => {
    prefs.defaultImageService = 'openai';
    prefs.defaultImageModel = 'gpt-image-2.5-sunburst';
    expect(getSelectedIds()).toEqual(['openai', 'gpt-image-2.6-sunburst']);
    prefs.defaultImageModel = 'dall-e-3';
    expect(getSelectedIds()).toEqual(['openai', 'gpt-image-2.6-flare']);
  });
});
