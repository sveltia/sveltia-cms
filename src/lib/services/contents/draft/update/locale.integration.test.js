// @ts-nocheck
import { afterEach, describe, expect, it, vi } from 'vitest';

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

const { copyDefaultLocaleValues, toggleLocale } =
  await import('$lib/services/contents/draft/update/locale');

const { customFieldTypeRegistry } = await import('$lib/services/api/registries');
const { fieldConfigCacheMap } = await import('$lib/services/contents/entry/fields');

describe('contents/draft/update/locale (integration)', () => {
  /**
   * Create a draft that has the given values.
   * @param {Record<string, object>} values Values per locale.
   * @returns {object} Draft.
   */
  const createDraft = (values) => {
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

    return draft;
  };

  /**
   * Enable a locale of a draft that has the given values.
   * @param {Record<string, object>} values Values per locale.
   * @param {string} locale Locale to be enabled.
   * @returns {object} Values of the locale.
   */
  const enableLocale = (values, locale) => {
    const draft = createDraft(values);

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

  describe('with default values the source locale has replaced', () => {
    const { fields } = collection;

    customFieldTypeRegistry.set('anything', { control: vi.fn() });

    afterEach(() => {
      collection.fields = fields;
      fieldConfigCacheMap.clear();
    });

    /**
     * Enable the `de` locale of a draft with a duplicated field.
     * @param {object} field Field configuration, except the name and `i18n` option.
     * @param {object} en Values of the default locale.
     * @returns {object} Values of the `de` locale.
     */
    const enableWithField = (field, en) => {
      fieldConfigCacheMap.clear();
      collection.fields = [{ name: 'field', i18n: 'duplicate', ...field }];

      return enableLocale({ en }, 'de');
    };

    it.each(['anything', 'list'])('should not bring back removed items (%s)', (widget) => {
      const field = { widget, default: ['a', 'b', 'c'] };

      expect(enableWithField(field, { field: [], 'field.0': 'x' })).toEqual({
        field: [],
        'field.0': 'x',
      });
      expect(enableWithField(field, { field: [] })).toEqual({ field: [] });
      // The placeholder is missing from the content loaded from a file
      expect(enableWithField(field, { 'field.0': 'x' })).toEqual(
        expect.objectContaining({ 'field.0': 'x' }),
      );
      expect(enableWithField(field, { 'field.0': 'x' })).not.toHaveProperty(['field.1']);
      // Nothing to copy
      expect(enableWithField(field, {})).toEqual({
        field: [],
        'field.0': 'a',
        'field.1': 'b',
        'field.2': 'c',
      });
    });

    it('should not bring back the items of a multi-value field', () => {
      const field = { widget: 'select', multiple: true, options: ['a', 'b'], default: ['a', 'b'] };

      expect(enableWithField(field, { field: [], 'field.0': 'b' })).toEqual({
        field: [],
        'field.0': 'b',
      });
    });

    it.each(['anything', 'keyvalue'])('should not bring back removed keys (%s)', (widget) => {
      const values = enableWithField({ widget, default: { a: '1', b: '2' } }, { 'field.a': '9' });

      expect(values).toEqual({ 'field.a': '9' });
    });

    it('should not keep default values under a custom field cleared', () => {
      expect(enableWithField({ widget: 'anything', default: ['a'] }, { field: '' })).toEqual({
        field: '',
      });
    });

    it('should not put an empty default over a custom field value', () => {
      expect(enableWithField({ widget: 'anything' }, { 'field.0': 'x' })).toEqual({
        'field.0': 'x',
      });
    });

    it('should fill in the subfields missing from an existing item', () => {
      const field = {
        widget: 'list',
        fields: [{ name: 'title' }, { name: 'order', widget: 'number' }],
        default: [
          { title: 'A', order: 1 },
          { title: 'B', order: 2 },
        ],
      };

      expect(enableWithField(field, { field: [], 'field.0.title': 'X' })).toEqual({
        field: [],
        'field.0.title': 'X',
        'field.0.order': 1,
      });
    });

    it('should not bring back the items of a nested list', () => {
      const en = { field: [], 'field.0.0': 'b' };
      const options = ['a', 'b'];

      [
        { name: 'sub', widget: 'list' },
        { name: 'sub', widget: 'select', multiple: true, options },
      ].forEach((subfield) => {
        expect(
          enableWithField({ widget: 'list', field: subfield, default: [options] }, en),
        ).toEqual(en);
      });
    });

    it('should not keep the default values of another type', () => {
      const types = [
        { name: 'text', fields: [{ name: 'body' }] },
        { name: 'image', fields: [{ name: 'src' }] },
      ];

      const list = { field: [], 'field.0.type': 'image', 'field.0.src': 'a.jpg' };
      const object = { 'field.type': 'image', 'field.src': 'a.jpg' };
      const defaultItem = { type: 'text', body: 'Text' };

      expect(enableWithField({ widget: 'list', types, default: [defaultItem] }, list)).toEqual(
        list,
      );
      expect(enableWithField({ widget: 'object', types, default: defaultItem }, object)).toEqual(
        object,
      );
    });

    it('should not keep the default values of an object that has been removed', () => {
      const field = { widget: 'object', required: false, default: { title: 'Title' } };

      expect(enableWithField({ ...field, fields: [{ name: 'title' }] }, { field: null })).toEqual({
        field: null,
      });
    });

    describe('when an object is added to a list item', () => {
      const object = {
        name: 'object',
        widget: 'object',
        required: false,
        fields: [{ name: 'tags', widget: 'anything' }],
      };

      const keyPathPrefix = 'field.0.object';

      const content = {
        'field.0.object.tags': [],
        'field.0.object.tags.0': 'a',
        'field.0.object.tags.1': 'b',
      };

      /**
       * Get the values of an object added in the `de` locale.
       * @param {object} field Field configuration of the list, except the name and `i18n` option.
       * @param {object} en Values of the default locale.
       * @param {object} de Values of the `de` locale.
       * @returns {object} Values of the object.
       */
      const addObject = (field, en, de) => {
        fieldConfigCacheMap.clear();
        collection.fields = [{ name: 'field', i18n: 'duplicate', widget: 'list', ...field }];

        return copyDefaultLocaleValues({
          draft: createDraft({ en, de }),
          content,
          targetLanguage: 'de',
          keyPathPrefix,
        });
      };

      it('should not bring back items removed in the source locale', () => {
        const values = { 'field.0.object.tags': [], 'field.0.object.tags.0': 'x' };
        const type = { 'field.0.type': 'text' };
        const types = [{ name: 'text', fields: [object] }];

        expect(addObject({ types }, { ...type, ...values }, type)).toEqual(values);
        expect(addObject({ fields: [object] }, values, {})).toEqual(values);
      });

      it('should keep the default values if the source locale lacks the object or item', () => {
        const field = { fields: [object] };
        const de = { 'field.0.object': null };

        expect(addObject(field, { 'field.0.object': null }, de)).toEqual(content);
        expect(addObject(field, { field: [] }, de)).toEqual(content);
        expect(addObject(field, {}, de)).toEqual(content);
      });
    });
  });
});
