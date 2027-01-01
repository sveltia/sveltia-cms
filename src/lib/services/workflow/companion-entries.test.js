import { beforeEach, describe, expect, test, vi } from 'vitest';

import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import {
  getCompanionEntryItems,
  getCompanionEntryLabel,
} from '$lib/services/workflow/companion-entries';

vi.mock('@sveltia/i18n', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  _: (/** @type {string} */ key, /** @type {{ values: Record<string, string> }} */ { values }) =>
    `${key} ${values.collection}/${values.title}`,
}));
vi.mock('$lib/services/contents', () => ({ allEntries: { current: [] } }));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(),
  getCollectionLabel: vi.fn(() => 'Author'),
}));
vi.mock('$lib/services/contents/entry/summary', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  getEntrySummary: (/** @type {any} */ _collection, /** @type {any} */ entry) => entry.title,
}));

/**
 * Create an entry.
 * @param {string} id ID.
 * @param {string} path File path.
 * @returns {any} Entry.
 */
const createEntry = (id, path) => ({
  id,
  slug: id,
  title: 'Ada',
  locales: { _default: { path } },
});

describe('companion entries', () => {
  beforeEach(() => {
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ _type: 'entry' }));
    allEntries.current = [createEntry('ada', 'authors/ada.md')];
  });

  test('are named by their collection and title', () => {
    const companion = { collectionName: 'authors', entry: createEntry('ada', 'authors/ada.md') };

    expect(getCompanionEntryLabel(companion)).toBe('workflow.companion_entry Author/Ada');
  });

  test('are named by their slug if the collection is gone', () => {
    vi.mocked(getCollection).mockReturnValue(undefined);

    const companion = { collectionName: 'authors', entry: createEntry('ada', 'authors/ada.md') };

    expect(getCompanionEntryLabel(companion)).toBe('ada');
  });

  test('are listed with every file they change, and their published version', () => {
    const items = getCompanionEntryItems([
      // Renamed by the pull request
      { collectionName: 'authors', entry: createEntry('ada', 'authors/lovelace.md'), edited: true },
      // A new entry isn’t the published one with the same ID
      { collectionName: 'authors', entry: createEntry('ada', 'authors/new.md') },
    ]);

    expect(items.map(({ paths, publishedEntry }) => [paths, publishedEntry?.id])).toEqual([
      [['authors/lovelace.md', 'authors/ada.md'], 'ada'],
      [['authors/new.md'], undefined],
    ]);
  });
});
