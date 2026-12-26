import { afterEach, describe, expect, test, vi } from 'vitest';

import { adoptLegacyRecords } from './adopt-legacy';

const { stores } = vi.hoisted(() => ({
  stores: /** @type {Map<string, any>} */ (new Map()),
}));

vi.mock('@sveltia/utils/storage', () => ({
  IndexedDB: /** Stand-in for the wrapper. */ class {
    /**
     * Stand in for a store, taking on the methods of its mock.
     * @param {string} _database Database name.
     * @param {string} name Store name.
     */
    constructor(_database, name) {
      Object.assign(this, stores.get(name));
    }
  },
}));

/**
 * Move one record.
 * @returns {Promise<void>} Result.
 */
const adopt = () =>
  adoptLegacyRecords({
    databaseName: 'github:a/b',
    storeName: 'notes',
    userStoreName: 'notes:id-1',
    scope: 'id-1',
    keyPath: ['slug'],
    /**
     * Get the time of a record.
     * @returns {number} Time.
     */
    getTime: () => 0,
  });

describe('adoptLegacyRecords()', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test.each([
    ['with', { locks: { request: vi.fn(async (_name, callback) => callback()) } }],
    ['without', {}],
  ])('moves the records %s the Web Locks API', async (_label, navigator) => {
    const userStore = { get: vi.fn(async () => undefined), put: vi.fn() };
    const legacyStore = { values: vi.fn(async () => [{ slug: 'a' }]), delete: vi.fn() };

    stores.set('legacy-owner', { get: vi.fn(async () => undefined), set: vi.fn() });
    stores.set('notes', legacyStore);
    stores.set('notes:id-1', userStore);
    vi.stubGlobal('navigator', navigator);
    await adopt();

    expect(userStore.put).toHaveBeenCalledExactlyOnceWith({ slug: 'a' });
    expect(legacyStore.delete).toHaveBeenCalledExactlyOnceWith(['a']);
  });
});
