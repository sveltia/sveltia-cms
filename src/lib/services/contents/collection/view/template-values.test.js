import { describe, expect, test, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getPropertyValue } from '$lib/services/contents/entry/values';

import { getViewEntryValue } from './template-values';

vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/entry/fields', () => ({ getField: vi.fn() }));
vi.mock('$lib/services/contents/entry/summary', () => ({ getEntrySummary: vi.fn() }));
vi.mock('$lib/services/contents/entry/values', () => ({ getPropertyValue: vi.fn() }));

const entry = /** @type {any} */ ({ locales: { en: {} } });
const args = { entry, locale: 'en', collectionName: 'posts' };

describe('Test getViewEntryValue()', () => {
  test('reads a plain key from the entry', () => {
    vi.mocked(getPropertyValue).mockReturnValue('value');

    expect(getViewEntryValue({ ...args, key: 'title' })).toBe('value');
    expect(getEntrySummary).not.toHaveBeenCalled();
  });

  test('formats a template the way a table column is formatted', () => {
    const collection = /** @type {any} */ ({ name: 'posts' });

    vi.mocked(getCollection).mockReturnValue(collection);
    vi.mocked(getEntrySummary).mockReturnValue('2026');

    expect(getViewEntryValue({ ...args, key: '{{dirname}}' })).toBe('2026');
    expect(getEntrySummary).toHaveBeenCalledWith(collection, entry, {
      useTemplate: true,
      template: '{{dirname}}',
      useIndexFileLabel: false,
      sanitized: false,
    });
  });

  test('has no value for an empty result or an unknown collection', () => {
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ name: 'posts' }));
    vi.mocked(getEntrySummary).mockReturnValue('');
    expect(getViewEntryValue({ ...args, key: '{{dirname}}' })).toBeUndefined();

    vi.mocked(getCollection).mockReturnValue(undefined);
    expect(getViewEntryValue({ ...args, key: '{{dirname}}' })).toBeUndefined();
  });
});
