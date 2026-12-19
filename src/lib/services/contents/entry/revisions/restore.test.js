// @ts-nocheck

import { describe, expect, test, vi } from 'vitest';

import { isAutoDuplicationEnabled } from '$lib/services/contents/draft';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';

import { getRevisionAdaptation, restoreRevision } from './restore';

vi.mock('$lib/services/contents/draft/create/proxy.svelte', () => ({
  createProxy: vi.fn(({ target }) => ({ ...target, proxied: isAutoDuplicationEnabled() })),
}));

const FIELDS = [
  { name: 'title', widget: 'string' },
  { name: 'count', widget: 'number' },
];

/**
 * Create an entry draft.
 * @param {object} [props] Properties to override.
 * @returns {any} Draft.
 */
const createDraft = (props = {}) => ({
  collection: { name: 'posts', folder: 'content/posts' },
  fields: FIELDS,
  defaultLocale: 'en',
  originalLocales: { en: true, fr: true },
  currentLocales: { en: true, fr: false },
  originalSlugs: { _: 'hello' },
  currentSlugs: { _: 'edited' },
  originalPath: 'content/posts/hello.md',
  currentPath: 'content/posts/edited.md',
  originalValues: {
    en: { title: 'Saved', count: 2 },
    fr: { title: 'Enregistré', count: 2 },
  },
  currentValues: {
    en: { title: 'Unsaved', count: 3, extra: 'x' },
    fr: { title: 'Non enregistré', count: 3 },
  },
  ...props,
});

describe('getRevisionAdaptation()', () => {
  test('adapts the revision to the current configuration, against the saved entry', () => {
    const draft = createDraft();

    const adaptation = getRevisionAdaptation({
      draft,
      revisionEntry: {
        locales: {
          en: { content: { title: 'Old', removed: 'gone' } },
          // Not configured any more
          de: { content: { title: 'Alt' } },
        },
      },
    });

    expect(adaptation).toEqual({
      contentMap: { en: { title: 'Old', count: 2 } },
      kept: { en: ['count'] },
      unconverted: { en: [] },
      dropped: { en: ['removed'] },
    });
    // The draft is left alone
    expect(draft.originalValues.en).toEqual({ title: 'Saved', count: 2 });
  });
});

describe('getRevisionAdaptation() with a locale that hasn’t been saved', () => {
  test('leaves the locale out', () => {
    const draft = createDraft({
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'date', widget: 'string', i18n: 'duplicate' },
      ],
      originalLocales: { en: true, fr: true, de: false },
      currentLocales: { en: true, fr: true, de: true },
      originalValues: {
        en: { title: 'Saved', date: '2025' },
        fr: { title: 'Enregistré', date: '2025' },
        // Just enabled
        de: { title: '', date: '' },
      },
    });

    const { contentMap } = getRevisionAdaptation({
      draft,
      revisionEntry: { locales: { en: { content: { title: 'Old', date: '2024' } } } },
    });

    expect(contentMap).toEqual({
      en: { title: 'Old', date: '2024' },
      fr: { title: 'Enregistré', date: '2024' },
    });
  });
});

describe('restoreRevision()', () => {
  test('replaces the unsaved changes with the revision’s content', () => {
    const draft = createDraft();
    const { en, fr } = draft.currentValues;

    restoreRevision({ draft, adaptation: { contentMap: { en: { title: 'Old', count: 1 } } } });

    // The same objects are updated
    expect(draft.currentValues.en).toBe(en);
    expect(draft.currentValues.fr).toBe(fr);
    expect(en).toEqual({ title: 'Old', count: 1 });
    // A locale the revision doesn’t have goes back to the saved values
    expect(fr).toEqual({ title: 'Enregistré', count: 2 });
    expect(draft.currentLocales).toEqual({ en: true, fr: true });
    // The entry stays where it is
    expect(draft.currentSlugs).toEqual({ _: 'hello' });
    expect(draft.currentSlugs).not.toBe(draft.originalSlugs);
    expect(draft.currentPath).toBe('content/posts/hello.md');
    // The saved values aren’t touched
    expect(draft.originalValues).toEqual({
      en: { title: 'Saved', count: 2 },
      fr: { title: 'Enregistré', count: 2 },
    });
    expect(createProxy).not.toHaveBeenCalled();
  });

  test('doesn’t share objects with the adaptation or the saved values', () => {
    const draft = createDraft({
      originalValues: { en: { title: 'Saved', tags: ['a'] } },
      currentValues: { en: { title: 'Unsaved' }, fr: { title: 'Non enregistré', tags: ['b'] } },
      originalLocales: { en: true },
    });

    const content = { title: 'Old', tags: ['c'] };

    restoreRevision({ draft, adaptation: { contentMap: { fr: content } } });

    expect(draft.currentValues.en.tags).toEqual(['a']);
    expect(draft.currentValues.en.tags).not.toBe(draft.originalValues.en.tags);
    expect(draft.currentValues.fr.tags).toEqual(['c']);
    expect(draft.currentValues.fr.tags).not.toBe(content.tags);
  });

  test('enables a locale the revision has and creates its values', () => {
    const draft = createDraft({
      originalLocales: { en: true },
      currentLocales: { en: true },
      originalValues: { en: { title: 'Saved' } },
      currentValues: { en: { title: 'Unsaved' } },
    });

    restoreRevision({
      draft,
      adaptation: { contentMap: { en: { title: 'Old' }, fr: { title: 'Vieux' } } },
    });

    expect(draft.currentLocales).toEqual({ en: true, fr: true });
    expect(createProxy).toHaveBeenCalledWith({ draft, locale: 'fr', target: { title: 'Vieux' } });
    // Created with the automatic duplication suspended
    expect(draft.currentValues.fr).toEqual({ title: 'Vieux', proxied: false });
    expect(draft.originalValues.fr).toEqual({});
    expect(isAutoDuplicationEnabled()).toBe(true);
  });

  test('skips a saved locale that has no values in the draft', () => {
    const draft = createDraft({
      originalValues: { en: { title: 'Saved' }, fr: { title: 'Enregistré' } },
      currentValues: { en: { title: 'Unsaved' } },
    });

    restoreRevision({ draft, adaptation: { contentMap: { en: { title: 'Old' } } } });

    expect(draft.currentValues).toEqual({ en: { title: 'Old' } });
  });

  test('keeps the current manual sort order', () => {
    const draft = createDraft({
      collection: { name: 'posts', folder: 'content/posts', reorder: true },
      originalLocales: { en: true, fr: true },
      originalValues: { en: { title: 'Saved', order: 5 }, fr: { title: 'Enregistré' } },
      currentValues: { en: { title: 'Unsaved', order: 6 }, fr: { title: 'Non enregistré' } },
      // The order is read from the saved entry
      originalEntry: {
        locales: {
          en: { content: { title: 'Saved', order: 5 } },
          fr: { content: { title: 'Enregistré' } },
        },
      },
    });

    restoreRevision({
      draft,
      adaptation: {
        contentMap: {
          en: { title: 'Old', order: 1 },
          // Had none before
          fr: { title: 'Vieux', order: 1 },
          // New locale
          ja: { title: '古い', order: 1 },
        },
      },
    });

    expect(draft.currentValues.en).toEqual({ title: 'Old', order: 5 });
    expect(draft.currentValues.fr).toEqual({ title: 'Vieux' });
    expect(draft.currentValues.ja).toEqual({ title: '古い', proxied: false });
  });

  test('keeps the custom order field the revision has if the collection can’t be reordered', () => {
    const draft = createDraft({
      originalValues: { en: { title: 'Saved', order: 5 } },
      currentValues: { en: { title: 'Unsaved', order: 5 } },
    });

    restoreRevision({ draft, adaptation: { contentMap: { en: { title: 'Old', order: 1 } } } });

    expect(draft.currentValues.en).toEqual({ title: 'Old', order: 1 });
  });

  test('uses the order key configured for the collection', () => {
    const draft = createDraft({
      collection: { name: 'posts', folder: 'content/posts', reorder: { key: 'weight' } },
      originalValues: { en: { title: 'Saved', weight: 5 } },
      currentValues: { en: { title: 'Unsaved', weight: 6 } },
      originalEntry: { locales: { en: { content: { title: 'Saved', weight: 5 } } } },
    });

    restoreRevision({
      draft,
      adaptation: { contentMap: { en: { title: 'Old', weight: 1, order: 1 } } },
    });

    expect(draft.currentValues.en).toEqual({ title: 'Old', weight: 5, order: 1 });
  });

  test('replaces an optional Object field’s `null` with an object if it has subfields', () => {
    const draft = createDraft();

    restoreRevision({
      draft,
      adaptation: {
        contentMap: {
          en: { title: 'Old', meta: null, 'meta.author': 'Alice', other: null },
          ja: { title: '古い', meta: null, 'meta.author': 'Alice' },
        },
      },
    });

    expect(draft.currentValues.en).toEqual({
      title: 'Old',
      meta: {},
      'meta.author': 'Alice',
      other: null,
    });
    expect(draft.currentValues.ja).toEqual({
      title: '古い',
      meta: {},
      'meta.author': 'Alice',
      proxied: false,
    });
  });
});
