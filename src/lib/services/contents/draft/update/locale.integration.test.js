// @ts-nocheck
import { describe, expect, it, vi } from 'vitest';

/**
 * Collection with Object, List and KeyValue fields that aren’t localized, some of whose subfields
 * have an `i18n` option of their own.
 */
const collection = {
  name: 'posts',
  _type: 'entry',
  fields: [
    { name: 'title', widget: 'string', i18n: true },
    { name: 'slug', widget: 'string', default: 'draft' },
    { name: 'tags', widget: 'list' },
    { name: 'attrs', widget: 'keyvalue' },
    { name: 'labels', widget: 'keyvalue', i18n: 'duplicate_keys' },
    ...['private', 'nav'].map((name) => ({
      name,
      widget: 'object',
      i18n: name === 'nav' ? 'duplicate' : false,
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'order', widget: 'number', i18n: false },
        { name: 'icon', widget: 'string' },
        { name: 'items', widget: 'list' },
      ],
    })),
    {
      name: 'author',
      widget: 'object',
      i18n: true,
      fields: [
        { name: 'name', widget: 'string', i18n: true },
        // Not shown in another locale without an option of its own
        { name: 'role', widget: 'string' },
        { name: 'links', widget: 'list' },
        { name: 'ids', widget: 'list', i18n: 'duplicate' },
      ],
    },
    {
      name: 'rows',
      widget: 'list',
      i18n: false,
      types: [{ name: 'text', fields: [{ name: 'body', widget: 'string', i18n: true }] }],
    },
  ],
  _i18n: {
    i18nEnabled: true,
    allLocales: ['en', 'de'],
    initialLocales: ['en'],
    defaultLocale: 'en',
    canonicalSlug: { key: 'translationKey' },
  },
};

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  ...(await importOriginal()),
  getCollection: vi.fn(() => collection),
}));

vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: undefined },
}));

vi.mock('$lib/services/contents/draft/validate/fields', () => ({
  revalidateField: vi.fn(),
}));

// Load the collection files module first, for the same reason as in the normalize integration test
await import('$lib/services/contents/collection/files');

const { createProxy } = await import('$lib/services/contents/draft/create/proxy.svelte');
const { toggleLocale } = await import('$lib/services/contents/draft/update/locale');

describe('contents/draft/update/locale (integration)', () => {
  /**
   * Enable a locale of a draft that has the given values.
   * @param {Record<string, object>} values Values per locale.
   * @param {string} locale Locale to be enabled.
   * @returns {object} Values of the locale.
   */
  const enableLocale = (values, locale) => {
    const draft = {
      collectionName: 'posts',
      isIndexFile: false,
      collection,
      fields: collection.fields,
      defaultLocale: 'en',
      currentLocales: Object.fromEntries(Object.keys(values).map((key) => [key, true])),
      currentValues: {},
      originalValues: {},
      validities: {},
      validationMessages: {},
    };

    Object.entries(values).forEach(([key, target]) => {
      draft.currentValues[key] = createProxy({ draft, locale: key, target });
    });

    toggleLocale({ draft, locale });

    return { ...draft.currentValues[locale] };
  };

  it('should leave out the values of the fields that aren’t localized', () => {
    const en = {
      title: 'Hello',
      slug: 'hello',
      tags: [],
      'tags.0': 'news',
      'attrs.a': 'A',
      'labels.a': 'A',
      'private.title': 'Private',
      'private.order': 1,
      'private.icon': 'lock',
      'private.items.0': 'x',
      'nav.title': 'Nav',
      'nav.order': 2,
      'nav.icon': 'star',
      'nav.items.0': 'y',
      'author.name': 'Jane',
      'author.role': 'Editor',
      'author.links.0': 'z',
      'author.ids.0': 'id',
      'rows.0.type': 'text',
      'rows.0.body': 'Text',
      // Not in the configuration
      extra: 'E',
    };

    const { title, extra, ...values } = enableLocale({ en }, 'de');

    expect(title).toBe('');
    expect(extra).toBe('E');
    expect(values).toEqual({
      'labels.a': '',
      'nav.title': '',
      'nav.icon': 'star',
      'nav.items.0': 'y',
      'author.name': '',
      'author.ids': [],
      'author.ids.0': 'id',
    });
  });

  it('should keep the fields that aren’t localized in the default locale', () => {
    expect(enableLocale({ de: { title: 'Hallo' } }, 'en')).toEqual(
      expect.objectContaining({ title: '', slug: 'draft', 'private.order': null }),
    );
  });
});
