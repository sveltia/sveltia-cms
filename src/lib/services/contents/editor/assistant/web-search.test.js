import { beforeEach, describe, expect, test, vi } from 'vitest';

import { assistantModelPreference } from '$lib/services/contents/editor/assistant/model';
import { prefs } from '$lib/services/user/prefs.svelte';

import {
  isWebSearchOn,
  isWebSearchUnsupported,
  requestWebSearchKey,
  webSearchKeyRequest,
} from './web-search';

vi.mock('$lib/services/contents/editor/assistant/model', () => ({
  assistantModelPreference: { getSelected: vi.fn() },
}));

/**
 * Select a model.
 * @param {boolean} [toolCalling] Whether it can call tools.
 */
const select = (toolCalling) => {
  vi.mocked(assistantModelPreference.getSelected).mockReturnValue(
    /** @type {any} */ ({ model: { toolCalling } }),
  );
};

describe('web search', () => {
  beforeEach(() => {
    prefs.assistantWebSearch = true;
    prefs.apiKeys = {};
    select(undefined);
  });

  test('is on only if both the site and the user allow it', () => {
    expect(isWebSearchOn({ canSearchWeb: true })).toBe(true);
    expect(isWebSearchOn({ canSearchWeb: false })).toBe(false);
    expect(isWebSearchOn({})).toBe(false);
    prefs.assistantWebSearch = undefined;
    expect(isWebSearchOn({ canSearchWeb: true })).toBe(false);
  });

  test('isn’t supported by a model that can’t call tools', () => {
    expect(isWebSearchUnsupported({ canSearchWeb: true })).toBe(false);
    select(false);
    expect(isWebSearchUnsupported({ canSearchWeb: true })).toBe(true);
    expect(isWebSearchUnsupported({ canSearchWeb: false })).toBe(false);
  });

  test('uses the saved API key, or asks for one', async () => {
    prefs.apiKeys = { firecrawl: 'fc-saved' };
    expect(await requestWebSearchKey()).toBe('fc-saved');

    prefs.apiKeys = {};

    const asked = requestWebSearchKey();

    await vi.waitFor(() => expect(webSearchKeyRequest.current).toBeDefined());
    webSearchKeyRequest.current?.respond('fc-new');
    expect(await asked).toBe('fc-new');
    expect(webSearchKeyRequest.current).toBeUndefined();
  });
});
