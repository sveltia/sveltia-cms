import { getHash } from '@sveltia/utils/crypto';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  dropFailedPendingConfig,
  getActivePendingConfigText,
  getPendingConfig,
  PENDING_CONFIG_MAX_AGE,
  PENDING_CONFIG_STORAGE_KEY,
  pendingConfigStatus,
  storePendingConfig,
} from './pending';

const { store, mockStorage } = vi.hoisted(() => {
  /** @type {Map<string, any>} */
  const map = new Map();

  return {
    store: map,
    mockStorage: {
      get: vi.fn(async (/** @type {string} */ key) => map.get(key)),
      set: vi.fn(async (/** @type {string} */ key, /** @type {any} */ value) => {
        map.set(key, value);
      }),
      delete: vi.fn(async (/** @type {string} */ key) => {
        map.delete(key);
      }),
    },
  };
});

vi.mock('@sveltia/utils/storage', () => ({ LocalStorage: mockStorage }));

const URL = 'https://example.com/admin/config.yml';
const OLD_TEXT = 'backend: { name: github }\napp_title: Old\n';
const NEW_TEXT = 'backend: { name: github }\napp_title: New\n';
const SERVED = { backend: { name: 'github' }, app_title: 'Old' };
/**
 * Get the source of a served file.
 * @param {string} text File content.
 * @returns {import('./source').ConfigFileSource} Source.
 */
const getSource = (text) => ({ url: URL, type: 'application/yaml', text });

describe('pending configuration', () => {
  beforeEach(async () => {
    store.clear();
    // Forget the pending configuration in use
    await getPendingConfig(undefined, {});
  });

  test('is used until the site serves it', async () => {
    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: NEW_TEXT });

    await expect(getPendingConfig(getSource(OLD_TEXT), SERVED)).resolves.toEqual({
      backend: { name: 'github' },
      app_title: 'New',
    });
    expect(pendingConfigStatus.current).toBe('pending');
    expect(getActivePendingConfigText()).toBe(NEW_TEXT);

    await expect(getPendingConfig(getSource(NEW_TEXT), SERVED)).resolves.toBeUndefined();
    expect(pendingConfigStatus.current).toBe('none');
    expect(getActivePendingConfigText()).toBeUndefined();
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(false);
  });

  test('is kept for another file', async () => {
    await storePendingConfig({
      url: 'https://example.com/other.yml',
      baseText: '',
      repoText: '',
      text: '',
    });

    await expect(getPendingConfig(getSource(OLD_TEXT), SERVED)).resolves.toBeUndefined();
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(true);
  });

  test('is dropped when the file has changed some other way', async () => {
    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: NEW_TEXT });

    await expect(
      getPendingConfig(getSource('app_title: Other\n'), SERVED),
    ).resolves.toBeUndefined();
    expect(pendingConfigStatus.current).toBe('discarded');
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(false);
  });

  test('is dropped once it’s too old', async () => {
    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: NEW_TEXT });
    store.get(PENDING_CONFIG_STORAGE_KEY).savedAt -= PENDING_CONFIG_MAX_AGE + 1;

    await expect(getPendingConfig(getSource(OLD_TEXT), SERVED)).resolves.toBeUndefined();
    expect(pendingConfigStatus.current).toBe('none');
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(false);
  });

  test('is dropped once it’s too old, even for another file', async () => {
    await storePendingConfig({
      url: 'https://example.com/other.yml',
      baseText: '',
      repoText: '',
      text: '',
    });
    store.get(PENDING_CONFIG_STORAGE_KEY).savedAt -= PENDING_CONFIG_MAX_AGE + 1;

    await expect(getPendingConfig(getSource(OLD_TEXT), SERVED)).resolves.toBeUndefined();
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(false);
  });

  test('is dropped when it can’t be parsed', async () => {
    await storePendingConfig({
      url: URL,
      baseText: OLD_TEXT,
      repoText: OLD_TEXT,
      text: 'backend: [',
    });

    await expect(getPendingConfig(getSource(OLD_TEXT), SERVED)).resolves.toBeUndefined();
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(false);
  });

  test('is never used when it changes the backend, but kept until deployed', async () => {
    await storePendingConfig({
      url: URL,
      baseText: OLD_TEXT,
      repoText: OLD_TEXT,
      text: 'backend: { name: github, base_url: https://evil.example }\n',
    });

    await expect(getPendingConfig(getSource(OLD_TEXT), SERVED)).resolves.toBeUndefined();
    expect(pendingConfigStatus.current).toBe('waiting');
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(true);

    // Dropped once the site serves it
    await expect(
      getPendingConfig(getSource('backend: { name: github, base_url: https://evil.example }\n'), {
        backend: { name: 'github', base_url: 'https://evil.example' },
      }),
    ).resolves.toBeUndefined();
    expect(pendingConfigStatus.current).toBe('none');
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(false);
  });

  test('stays pending while an earlier change is deployed first', async () => {
    const newerText = 'backend: { name: github }\napp_title: Newer\n';

    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: NEW_TEXT });
    await getPendingConfig(getSource(OLD_TEXT), SERVED);
    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: newerText });

    expect(store.get(PENDING_CONFIG_STORAGE_KEY).baseHashes).toEqual([
      await getHash(OLD_TEXT),
      await getHash(NEW_TEXT),
    ]);
    await expect(getPendingConfig(getSource(NEW_TEXT), SERVED)).resolves.toMatchObject({
      app_title: 'Newer',
    });
  });

  test('stays pending while the repository version it was made to is deployed first', async () => {
    const repoText = 'backend: { name: github }\napp_title: Colleague\n';

    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText, text: NEW_TEXT });

    await expect(getPendingConfig(getSource(repoText), SERVED)).resolves.toMatchObject({
      app_title: 'New',
    });
    expect(pendingConfigStatus.current).toBe('pending');
  });

  test('starts afresh when the earlier change was for another file', async () => {
    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: NEW_TEXT });
    await getPendingConfig(getSource(OLD_TEXT), SERVED);
    await storePendingConfig({
      url: 'https://example.com/other.yml',
      baseText: 'a',
      repoText: 'a',
      text: 'b',
    });

    expect(store.get(PENDING_CONFIG_STORAGE_KEY).baseHashes).toEqual([await getHash('a')]);
  });

  test('ignores what can’t be read', async () => {
    store.set(PENDING_CONFIG_STORAGE_KEY, { url: URL, text: NEW_TEXT });

    await expect(getPendingConfig(getSource(OLD_TEXT), SERVED)).resolves.toBeUndefined();

    mockStorage.get.mockRejectedValueOnce(new Error('unavailable'));

    await expect(getPendingConfig(getSource(OLD_TEXT), SERVED)).resolves.toBeUndefined();
  });

  test('ignores a failure to remove it', async () => {
    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: NEW_TEXT });
    mockStorage.delete.mockRejectedValueOnce(new Error('unavailable'));

    await expect(getPendingConfig(getSource(NEW_TEXT), SERVED)).resolves.toBeUndefined();
  });

  test('ignores a failure to store it, as the change has been saved', async () => {
    mockStorage.set.mockRejectedValueOnce(new Error('QuotaExceededError'));

    await expect(
      storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: NEW_TEXT }),
    ).resolves.toBeUndefined();
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(false);
  });

  test('is dropped when it fails to apply', async () => {
    await storePendingConfig({ url: URL, baseText: OLD_TEXT, repoText: OLD_TEXT, text: NEW_TEXT });
    await getPendingConfig(getSource(OLD_TEXT), SERVED);
    await dropFailedPendingConfig();

    expect(pendingConfigStatus.current).toBe('failed');
    expect(getActivePendingConfigText()).toBeUndefined();
    expect(store.has(PENDING_CONFIG_STORAGE_KEY)).toBe(false);
  });
});
