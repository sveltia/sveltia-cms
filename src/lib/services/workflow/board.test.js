import { describe, expect, test, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { getUnpublishedEntryLabel } from '$lib/services/workflow/board';

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(),
}));
vi.mock('$lib/services/contents/entry/summary', () => ({
  getEntrySummary: vi.fn((_collection, entry) => entry.locales._default.content.title),
}));

describe('getUnpublishedEntryLabel()', () => {
  const entry = /** @type {any} */ ({
    slug: 'hello',
    locales: { _default: { content: { title: 'Hello' } } },
    workflow: { collectionName: 'posts' },
  });

  test('names the entry by its summary, or the collection file by its label', () => {
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ name: 'posts' }));
    expect(getUnpublishedEntryLabel(entry)).toBe('Hello');

    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        name: 'pages',
        _fileMap: { about: { name: 'about', label: 'About' } },
      }),
    );
    expect(
      getUnpublishedEntryLabel({
        ...entry,
        workflow: { collectionName: 'pages', fileName: 'about' },
      }),
    ).toBe('About');
  });

  test('falls back to the slug when the collection has been removed', () => {
    vi.mocked(getCollection).mockReturnValue(undefined);
    expect(getUnpublishedEntryLabel(entry)).toBe('hello');
  });
});
