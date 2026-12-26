import { IndexedDB } from '@sveltia/utils/storage';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  getChatKey,
  getChatStore,
  getOpenChatId,
  moveChat,
  openChats,
  readChat,
  writeChat,
} from './storage';

const { mockBackend, records, failure } = vi.hoisted(() => ({
  mockBackend: /** @type {{ current: any }} */ ({ current: undefined }),
  records: /** @type {Map<string, any>} */ (new Map()),
  /** Error the next database operation throws, e.g. when the storage is full. */
  failure: /** @type {{ current: Error | undefined }} */ ({ current: undefined }),
}));

/**
 * Throw the pending failure, if any, once.
 * @throws {Error} The failure.
 */
const throwFailure = () => {
  const error = failure.current;

  failure.current = undefined;

  if (error) {
    throw error;
  }
};

vi.mock('@sveltia/utils/storage', () => ({
  IndexedDB: vi.fn(
    /**
     *
     */
    class {
      /**
       * Get a record.
       * @param {string[]} key Key.
       * @returns {Promise<any>} Record.
       */
      get = vi.fn(async (key) => {
        throwFailure();

        return records.get(key.join('|'));
      });

      /**
       * Put a record.
       * @param {any} record Record.
       */
      put = vi.fn(async (record) => {
        throwFailure();
        records.set(`${record.collectionName}|${record.slug}`, record);
      });

      /**
       * Delete a record.
       * @param {string[]} key Key.
       */
      delete = vi.fn(async (key) => {
        records.delete(key.join('|'));
      });
    },
  ),
}));
vi.mock('$lib/services/backends', () => ({ backend: mockBackend }));
vi.mock('$lib/services/user/account.svelte', () => ({
  user: { account: { backendName: 'github', id: 1 } },
}));
// Covered on its own
vi.mock('$lib/services/user/adopt-legacy', () => ({ adoptLegacyRecords: vi.fn(async () => {}) }));

/** @type {any} */
const message = { id: '1', role: 'user', text: 'Hi', createdAt: 0 };

describe('assistant storage', () => {
  beforeEach(() => {
    records.clear();
    openChats.clear();
    mockBackend.current = { name: 'github', repository: { databaseName: 'github:a/b' } };
  });

  test('getChatKey() uses the key of the draft backup', () => {
    const collection = /** @type {any} */ ({ name: 'posts' });

    expect(
      getChatKey(/** @type {any} */ ({ id: 'd1', collectionName: 'posts', collection })),
    ).toEqual(['posts', '?_draft=d1']);
    expect(
      getChatKey(
        /** @type {any} */ ({
          collectionName: 'posts',
          collection,
          originalEntry: { subPath: 'a' },
        }),
      ),
    ).toEqual(['posts', 'a']);
  });

  test('writes, reads and moves a chat in the database of the repository', async () => {
    expect(await readChat(['posts', 'a'])).toEqual([]);

    await writeChat(['posts', 'a'], [message], getChatStore());
    expect(records.get('posts|a')).toMatchObject({ collectionName: 'posts', slug: 'a' });
    expect(await readChat(['posts', 'a'])).toEqual([message]);
    expect(IndexedDB).toHaveBeenCalledOnce();
    expect(IndexedDB).toHaveBeenCalledWith('github:a/b', 'assistant-chats:id-1', {
      keyPath: ['collectionName', 'slug'],
    });

    await moveChat(['posts', 'a'], ['posts', 'b']);
    expect(await readChat(['posts', 'a'])).toEqual([]);
    expect(await readChat(['posts', 'b'])).toEqual([message]);

    // An answer that came in meanwhile has saved the chat under the new key already
    const now = vi.spyOn(Date, 'now');

    now.mockReturnValueOnce(1);
    await writeChat(['posts', 'e'], [message], getChatStore());
    now.mockReturnValueOnce(2);
    await writeChat(['posts', 'f'], [message, message], getChatStore());
    await moveChat(['posts', 'e'], ['posts', 'f']);
    expect(await readChat(['posts', 'e'])).toEqual([]);
    expect(await readChat(['posts', 'f'])).toEqual([message, message]);

    // The chat about a deleted entry with the same path gives way
    now.mockReturnValueOnce(3);
    await writeChat(['posts', 'i'], [message], getChatStore());
    await moveChat(['posts', 'i'], ['posts', 'f']);
    expect(await readChat(['posts', 'f'])).toEqual([message]);
    now.mockRestore();

    // The chat about a deleted entry isn’t passed on to a new one without a chat
    await moveChat(['posts', 'c'], ['posts', 'f']);
    expect(records.has('posts|f')).toBe(false);
    // Nothing to move
    await moveChat(['posts', 'b'], ['posts', 'b']);
    expect(await readChat(['posts', 'b'])).toEqual([message]);
  });

  test('doesn’t store the chat about an entry told by its position in a file', async () => {
    const key = getChatKey(
      /** @type {any} */ ({
        createdAt: 1,
        collectionName: 'posts',
        collection: { name: 'posts' },
        originalEntry: { subPath: '2', arrayIndex: 2 },
      }),
    );

    expect(key).toEqual(['posts', '?_item=1']);
    await writeChat(key, [message], getChatStore());
    expect(records.size).toBe(0);
    expect(await readChat(key)).toEqual([]);

    // The chat about a new entry isn’t left behind once it’s saved
    await writeChat(['posts', '?_draft=1'], [message], getChatStore());
    await moveChat(['posts', '?_draft=1'], key);
    expect(records.size).toBe(0);
  });

  test('tells open chats of different repositories apart', () => {
    const id = getOpenChatId(['posts', 'a']);

    mockBackend.current = { name: 'github', repository: { databaseName: 'github:a/c' } };
    expect(getOpenChatId(['posts', 'a'])).not.toBe(id);
    mockBackend.current = undefined;
    expect(getOpenChatId(['posts', 'a'])).toBe('["","posts","a"]');
  });

  test('gives an open chat its new key each time it’s moved', async () => {
    /** @type {any} */
    const chat = { key: ['posts', '?_draft=1'] };

    openChats.set(getOpenChatId(['posts', '?_draft=1']), chat);
    // About a deleted entry
    openChats.set(getOpenChatId(['posts', 'a']), /** @type {any} */ ({ key: ['posts', 'a'] }));

    await moveChat(['posts', '?_draft=1'], ['posts', 'a']);
    expect(chat.key).toEqual(['posts', 'a']);
    expect([...openChats]).toEqual([[getOpenChatId(['posts', 'a']), chat]]);

    await moveChat(['posts', 'a'], ['posts', 'b']);
    expect(chat.key).toEqual(['posts', 'b']);
    // Another entry can take the old path
    expect([...openChats.keys()]).toEqual([getOpenChatId(['posts', 'b'])]);
  });

  test('writes a chat in the store it was read from', async () => {
    mockBackend.current = { name: 'github', repository: { databaseName: 'github:a/original' } };

    const store = getChatStore();

    mockBackend.current = { name: 'github', repository: { databaseName: 'github:a/other' } };
    vi.mocked(IndexedDB).mockClear();
    await writeChat(['posts', 'a'], [message], store);
    expect(IndexedDB).not.toHaveBeenCalled();
    expect(records.has('posts|a')).toBe(true);
  });

  test('ignores a chat without messages', async () => {
    records.set('posts|a', { collectionName: 'posts', slug: 'a' });
    expect(await readChat(['posts', 'a'])).toEqual([]);
  });

  test('does nothing without a database', async () => {
    mockBackend.current = undefined;
    await writeChat(['posts', 'a'], [message], undefined);
    expect(getChatStore()).toBeUndefined();
    await moveChat(['posts', 'g'], ['posts', 'h']);
    expect(records.size).toBe(0);
    expect(await readChat(['posts', 'a'])).toEqual([]);
  });

  test('logs a failure, which leaves the chat in memory', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    failure.current = new Error('Unreadable');
    expect(await readChat(['posts', 'a'])).toEqual([]);

    failure.current = new Error('Quota exceeded');
    await writeChat(['posts', 'a'], [message], getChatStore());
    expect(records.has('posts|a')).toBe(false);

    records.set('posts|a', { collectionName: 'posts', slug: 'a', messages: [message] });
    failure.current = new Error('Unreadable');
    await moveChat(['posts', 'a'], ['posts', 'b']);
    expect(records.has('posts|a')).toBe(true);
    expect(error).toHaveBeenCalledTimes(3);

    error.mockRestore();
  });
});
