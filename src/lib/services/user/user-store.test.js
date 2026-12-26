// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  deleteBackup,
  getBackup,
  getBackups,
  putBackup,
} from '$lib/services/contents/draft/backup/storage';
import { getChatStore, readChat, writeChat } from '$lib/services/contents/editor/assistant/storage';

import { getUserStore } from './user-store';

const { databases, failures } = vi.hoisted(() => ({
  /** Records of each store of each database, keyed with the two names. */
  databases: /** @type {Map<string, Map<string, any>>} */ (new Map()),
  /** Operations that fail, as `method:store`, once. */
  failures: /** @type {Set<string>} */ (new Set()),
}));

const { account, backendBox, current } = await vi.hoisted(async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return {
    account: createRawState(/** @type {any} */ (undefined)),
    backendBox: createRawState(/** @type {any} */ (undefined)),
    /** Name of the database of the current test, a new one each time. */
    current: { database: '', count: 0 },
  };
});

vi.mock('$lib/services/user/account.svelte', () => ({
  user: {
    /**
     * Signed-in user.
     * @returns {any} User.
     */
    get account() {
      return account.current;
    },
  },
}));
vi.mock('$lib/services/backends', () => ({ backend: backendBox }));
vi.mock('@sveltia/utils/storage', () => ({
  /**
   *
   */
  IndexedDB: class {
    /**
     * Open a store.
     * @param {string} database Database name.
     * @param {string} store Store name.
     * @param {{ keyPath?: string[] }} [options] Options.
     */
    constructor(database, store, { keyPath } = {}) {
      const name = `${database}/${store}`;
      const records = databases.get(name) ?? new Map();

      databases.set(name, records);

      /**
       * Fail if the operation is to.
       * @param {string} method Method name.
       * @throws {Error} When it is.
       */
      const check = (method) => {
        if (failures.delete(`${method}:${store}`)) {
          throw new Error(`${method} failed`);
        }
      };

      /**
       * Get the key of a record.
       * @param {any} value Record.
       * @returns {string} Key.
       */
      const getKey = (value) => JSON.stringify(keyPath?.map((property) => value[property]));

      /**
       * @param key
       */
      /**
       * Get a record.
       * @param {any} key Key.
       * @returns {Promise<any>} Record.
       */
      this.get = async (key) => {
        check('get');

        return records.get(JSON.stringify(key));
      };

      /**
       * Save a record with a key of its own.
       * @param {any} key Key.
       * @param {any} value Record.
       */
      this.set = async (key, value) => {
        records.set(JSON.stringify(key), value);
      };

      /**
       * Get all the records.
       * @returns {Promise<any[]>} Records.
       */
      this.values = async () => {
        check('values');

        return [...records.values()];
      };

      /**
       * Save a record.
       * @param {any} value Record.
       */
      this.put = async (value) => {
        check('put');
        records.set(getKey(value), value);
      };

      /**
       * Delete a record.
       * @param {any} key Key.
       */
      this.delete = async (key) => {
        check('delete');
        records.delete(JSON.stringify(key));
      };
    }
  },
}));

const alice = { backendName: 'github', id: 1 };
const bob = { backendName: 'github', id: 2 };

/**
 * Sign in as the given user, or sign out.
 * @param {any} value User.
 */
const signIn = (value) => {
  account.current = value;
  flushSync();
};

/**
 * Get the records of a store.
 * @param {string} store Store name.
 * @returns {any[]} Records.
 */
const recordsOf = (store) => [...(databases.get(`${current.database}/${store}`)?.values() ?? [])];

/**
 * Make a draft backup.
 * @param {string} slug Key.
 * @param {number} [time] Time.
 * @returns {any} Backup.
 */
const createBackup = (slug, time = 1000) => ({
  collectionName: 'posts',
  slug,
  timestamp: new Date(time),
});

/**
 * Store data the way it was before it was kept apart for each user.
 * @param {string} store Store name.
 * @param {any} record Record.
 */
const putLegacy = async (store, record) => {
  const { IndexedDB } = await import('@sveltia/utils/storage');

  await new IndexedDB(current.database, store, { keyPath: ['collectionName', 'slug'] }).put(record);
};

/**
 * Get the time a backup was last changed.
 * @param {any} record Backup.
 * @returns {number} Time.
 */
const getBackupTime = (record) => record.timestamp.getTime();

/**
 * Options of a store that doesn’t care about the time of its records.
 */
const anyTimeOptions = {
  keyPath: ['collectionName', 'slug'],
  /**
   * Get the time of a record.
   * @returns {number} Time.
   */
  getTime: () => 0,
};

const message = /** @type {any} */ ({ id: '1', role: 'user', text: 'Hi', createdAt: 0 });

describe('per-user stores', () => {
  beforeEach(() => {
    signIn(undefined);
    databases.clear();
    failures.clear();
    // A new database each time, so nothing stays migrated
    current.count += 1;
    current.database = `github:a/b${current.count}`;
    backendBox.current = { name: 'github', repository: { databaseName: current.database } };
    flushSync();
    vi.resetModules();
  });

  test('keeps the drafts and chats of each user apart, and deletes none on sign-out', async () => {
    signIn(alice);
    await putBackup(createBackup('a'));
    await writeChat(['posts', 'a'], [message], getChatStore());

    signIn(undefined);
    expect(await getBackups()).toEqual([]);
    expect(await readChat(['posts', 'a'])).toEqual([]);

    signIn(bob);
    expect(await getBackups()).toEqual([]);
    expect(await getBackup('posts', 'a')).toBeNull();
    expect(await readChat(['posts', 'a'])).toEqual([]);
    await deleteBackup('posts', 'a');

    signIn(alice);
    expect(await getBackups()).toEqual([createBackup('a')]);
    expect(await readChat(['posts', 'a'])).toEqual([message]);
  });

  test('gives the data without an owner to the first user who signs in only', async () => {
    await putLegacy('draft-backups', createBackup('old'));
    await putLegacy('assistant-chats', {
      collectionName: 'posts',
      slug: 'old',
      messages: [message],
      updatedAt: 1,
    });

    // An older record with the same key as one the user already has
    await putLegacy('draft-backups:id-1', createBackup('both', 2000));
    await putLegacy('draft-backups', createBackup('both', 1000));
    await putLegacy('assistant-chats:id-1', {
      collectionName: 'posts',
      slug: 'both',
      messages: [message],
      updatedAt: 2,
    });
    await putLegacy('assistant-chats', {
      collectionName: 'posts',
      slug: 'both',
      messages: [],
      updatedAt: 1,
    });

    // Recorded as soon as they sign in, though nothing has been read
    signIn(alice);
    await vi.waitFor(() => expect(recordsOf('draft-backups')).toEqual([]));

    signIn(bob);
    expect(await getBackups()).toEqual([]);
    expect(await readChat(['posts', 'old'])).toEqual([]);

    signIn(alice);
    expect(await getBackups()).toEqual([createBackup('both', 2000), createBackup('old')]);
    expect(await readChat(['posts', 'old'])).toEqual([message]);
    expect(await readChat(['posts', 'both'])).toEqual([message]);
    expect(recordsOf('assistant-chats')).toEqual([]);
  });

  test('loses nothing when the move is interrupted, and only finishes it for that user', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await putLegacy('notes', createBackup('a'));
    await putLegacy('notes', createBackup('b'));

    const options = { keyPath: ['collectionName', 'slug'], getTime: getBackupTime };

    signIn(alice);
    failures.add('put:notes:id-1');
    await getUserStore(current.database, 'notes', options)?.ready();
    expect(recordsOf('notes')).toHaveLength(1);
    expect(recordsOf('notes:id-1')).toHaveLength(1);
    expect(error).toHaveBeenCalledOnce();

    signIn(bob);
    await getUserStore(current.database, 'notes', options)?.ready();
    expect(recordsOf('notes')).toHaveLength(1);
    expect(recordsOf('notes:id-2')).toEqual([]);

    // The next page load, when nothing has been moved yet as far as the page knows
    const { getUserStore: reloadedGetUserStore } = await import('./user-store');

    signIn(alice);
    await reloadedGetUserStore(current.database, 'notes', options)?.ready();
    expect(recordsOf('notes')).toEqual([]);
    expect(recordsOf('notes:id-1')).toHaveLength(2);
    error.mockRestore();
  });

  test('keeps the newer of two records with the same key', async () => {
    const options = { keyPath: ['collectionName', 'slug'], getTime: getBackupTime };
    const { getUserStore: freshGetUserStore } = await import('./user-store');

    await putLegacy('others', createBackup('older', 1));
    await putLegacy('others', createBackup('newer', 3));
    await putLegacy('others:id-1', createBackup('older', 2));
    await putLegacy('others:id-1', createBackup('newer', 2));
    signIn(alice);
    await freshGetUserStore(current.database, 'others', options)?.ready();

    expect(recordsOf('others')).toEqual([]);
    expect(recordsOf('others:id-1').map(({ timestamp }) => timestamp.getTime())).toEqual([2, 3]);
  });

  test('still works when the move fails, and tries again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { getUserStore: freshGetUserStore } = await import('./user-store');

    await putLegacy('more', createBackup('a'));
    signIn(alice);
    failures.add('values:more');

    const store = freshGetUserStore(current.database, 'more', anyTimeOptions);

    await store?.put(createBackup('b'));
    expect(await store?.values()).toHaveLength(2);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  test('gives no store without a database or a user', () => {
    expect(getUserStore(current.database, 'x', anyTimeOptions)).toBeUndefined();
    signIn(alice);
    expect(getUserStore(undefined, 'x', anyTimeOptions)).toBeUndefined();
  });
});
