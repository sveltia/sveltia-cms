import { describe, expect, test, vi } from 'vitest';

import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { createReplaceContext, getEntrySummary } from '$lib/services/contents/entry/summary';

import { buildSummaryProps } from './custom-summary';

vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  isCollectionIndexFile: vi.fn(),
}));
vi.mock('$lib/services/contents/entry/summary', () => ({
  createReplaceContext: vi.fn(),
  getEntrySummary: vi.fn(),
}));

/** @type {any} */
const collection = { name: 'people' };
/** @type {any} */
const entry = { slug: 'ann' };

describe('buildSummaryProps()', () => {
  test('builds the props from the content in the locale that is used', () => {
    vi.mocked(isCollectionIndexFile).mockReturnValue(false);
    vi.mocked(createReplaceContext).mockReturnValue(
      /** @type {any} */ ({ content: { 'a.b': 1 }, locale: 'ja' }),
    );
    vi.mocked(getEntrySummary).mockReturnValue('Ann');

    expect(buildSummaryProps({ collection, entry })).toEqual({
      contentLocale: 'ja',
      props: {
        data: { a: { b: 1 } },
        summary: 'Ann',
        collection: 'people',
        slug: 'ann',
        locale: 'ja',
      },
    });
    expect(createReplaceContext).toHaveBeenCalledWith({ collection, isIndexFile: false, entry });
    expect(getEntrySummary).toHaveBeenCalledWith(collection, entry, { useTemplate: true });
  });

  test('leaves the locale out without i18n', () => {
    vi.mocked(createReplaceContext).mockReturnValue(
      /** @type {any} */ ({ content: {}, locale: '_default' }),
    );
    vi.mocked(getEntrySummary).mockReturnValue('');

    expect(buildSummaryProps({ collection, entry }).props.locale).toBeUndefined();
  });
});
