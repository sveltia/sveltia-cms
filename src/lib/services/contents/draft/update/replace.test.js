// @ts-nocheck

import { describe, expect, test, vi } from 'vitest';

import { replaceLocaleValues } from './replace';

vi.mock('$lib/services/contents/draft/create/proxy.svelte', () => ({
  createProxy: vi.fn(({ target }) => ({ ...target, proxied: true })),
}));

/**
 * Create an entry draft.
 * @param {object} [props] Properties to override.
 * @returns {any} Draft.
 */
const createDraft = (props = {}) => ({
  collection: { name: 'posts', folder: 'content/posts' },
  originalEntry: { locales: { en: { content: { title: 'Saved', order: 5 } } } },
  originalValues: { en: { title: 'Saved', order: 5 } },
  currentValues: { en: { title: 'Unsaved', 'list.0': 'a', 'list.1': 'b' } },
  ...props,
});

describe('replaceLocaleValues()', () => {
  test('replaces the values rather than merging them', () => {
    const draft = createDraft();
    const valueMap = draft.currentValues.en;

    replaceLocaleValues({ draft, locale: 'en', valueMap: { title: 'Old', 'list.0': 'a' } });

    // The same object, without the keys the new values don’t have
    expect(draft.currentValues.en).toBe(valueMap);
    expect(valueMap).toEqual({ title: 'Old', 'list.0': 'a' });
  });

  test('creates the values of a locale the draft has none of', () => {
    const draft = createDraft();
    const valueMap = { title: '古い' };

    replaceLocaleValues({ draft, locale: 'ja', valueMap });

    expect(draft.currentValues.ja).toEqual({ title: '古い', proxied: true });
    expect(draft.originalValues.ja).toEqual({});
  });

  test('keeps the manual sort order of the saved entry', () => {
    const draft = createDraft({
      collection: { name: 'posts', folder: 'content/posts', reorder: true },
    });

    replaceLocaleValues({ draft, locale: 'en', valueMap: { title: 'Old', order: 1 } });
    expect(draft.currentValues.en).toEqual({ title: 'Old', order: 5 });

    // A new entry has none, so it gets one when it’s saved
    const newDraft = createDraft({
      collection: { name: 'posts', folder: 'content/posts', reorder: true },
      originalEntry: undefined,
    });

    replaceLocaleValues({ draft: newDraft, locale: 'en', valueMap: { title: 'Old', order: 1 } });
    expect(newDraft.currentValues.en).toEqual({ title: 'Old' });
  });

  test('leaves an order field alone if the collection can’t be reordered', () => {
    const draft = createDraft();

    replaceLocaleValues({ draft, locale: 'en', valueMap: { title: 'Old', order: 1 } });
    expect(draft.currentValues.en).toEqual({ title: 'Old', order: 1 });
  });

  test('replaces an optional Object field’s `null` with an object if it has subfields', () => {
    const draft = createDraft();

    replaceLocaleValues({
      draft,
      locale: 'en',
      valueMap: { meta: null, 'meta.author': 'Alice', other: null },
    });

    expect(draft.currentValues.en).toEqual({ meta: {}, 'meta.author': 'Alice', other: null });
  });
});
