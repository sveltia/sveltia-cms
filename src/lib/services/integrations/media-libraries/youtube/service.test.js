import { beforeEach, describe, expect, test } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config/state';

import { isYouTubeUsed, youtubeSearchService } from './service';

/**
 * Set the site configuration.
 * @param {any} config Configuration.
 */
const setConfig = (config) => {
  cmsConfig.current = config;
};

describe('isYouTubeUsed()', () => {
  beforeEach(() => {
    customComponentRegistry.clear();
    setConfig(undefined);
  });

  test('is false without a Video field', () => {
    expect(isYouTubeUsed()).toBe(false);
    setConfig({ collections: [{ fields: [{ name: 'a', widget: 'image' }] }] });
    expect(isYouTubeUsed()).toBe(false);
  });

  test('finds a nested Video field, unless YouTube is off', () => {
    const video = { name: 'v', widget: 'video' };
    const fields = [{ widget: 'list', types: [{ fields: [video] }] }];

    setConfig({ collections: [{ fields }] });
    expect(isYouTubeUsed()).toBe(true);

    setConfig({ media_libraries: { youtube: false }, collections: [{ fields }] });
    expect(isYouTubeUsed()).toBe(false);
  });

  test('looks through registered editor components', () => {
    customComponentRegistry.set('x', /** @type {any} */ ({ fields: [{ widget: 'video' }] }));
    expect(isYouTubeUsed()).toBe(true);
  });

  test('copes with a circular configuration', () => {
    /** @type {any} */
    const node = { widget: 'object' };

    node.self = node;
    setConfig(node);
    expect(isYouTubeUsed()).toBe(false);
  });

  test('describes the service without a key pattern', () => {
    expect(youtubeSearchService.apiKeyPattern).toBeUndefined();
  });
});
