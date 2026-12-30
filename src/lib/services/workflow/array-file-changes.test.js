import { beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { prepareEntries } from '$lib/services/contents/file/process';
import { findChangedArrayEntries } from '$lib/services/workflow/array-file-changes';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/contents/file/process', () => ({ prepareEntries: vi.fn() }));

const path = 'content/all.json';
const folder = /** @type {any} */ ({ collectionName: 'posts' });
const fetchFileText = vi.fn();
/**
 * Build an entry with the given title.
 * @param {string} title Title.
 * @returns {any} Entry.
 */
const createEntry = (title) => ({ locales: { en: { content: { title } } } });
/**
 * Build the arguments for the given entries.
 * @param {any[]} entries Entries.
 * @returns {any[]} Array file entries.
 */
const toItems = (entries) => entries.map((entry) => ({ entry, path, folder }));

describe('findChangedArrayEntries()', () => {
  const items = toItems([createEntry('A'), createEntry('B')]);

  beforeEach(() => {
    /** @type {any} */ (backend).current = { fetchFileText };
    fetchFileText.mockResolvedValue('[]');
  });

  test('matches the entries with those of the base file', async () => {
    vi.mocked(prepareEntries).mockResolvedValue({ entries: [createEntry('B')], errors: [] });

    expect(await findChangedArrayEntries(items)).toEqual(new Set([items[0].entry]));
    expect(prepareEntries).toHaveBeenCalledExactlyOnceWith(
      [expect.objectContaining({ name: 'all.json', path, folder, text: '[]' })],
      { detached: true },
    );
  });

  test('lists every entry when the base file can’t be parsed', async () => {
    vi.mocked(prepareEntries).mockResolvedValue({ entries: [], errors: [new Error('bad')] });

    expect(await findChangedArrayEntries(items)).toEqual(new Set(items.map(({ entry }) => entry)));
  });

  test('fails when the base file can’t be read', async () => {
    fetchFileText.mockRejectedValueOnce(new Error('offline'));
    await expect(findChangedArrayEntries(items)).rejects.toThrow('offline');

    /** @type {any} */ (backend).current = undefined;
    await expect(findChangedArrayEntries(items)).rejects.toThrow('The backend can’t read files.');
  });
});
