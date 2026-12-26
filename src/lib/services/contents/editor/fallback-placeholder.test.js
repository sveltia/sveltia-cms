import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { fieldConfigCacheMap } from '$lib/services/contents/entry/fields';

import { FALLBACK_PLACEHOLDER_FIELD_TYPES, getFallbackPlaceholder } from './fallback-placeholder';

/**
 * @import { EntryDraft, FlattenedEntryContent } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));

/** @type {Field} */
const titleField = { name: 'title', widget: 'string', i18n: true, required: false };

/**
 * Get the placeholder of a field in the German pane of an entry.
 * @param {object} [args] Arguments.
 * @param {Field[]} [args.fields] Fields of the collection.
 * @param {Field} [args.fieldConfig] Configuration of the field.
 * @param {string} [args.keyPath] Key path of the field.
 * @param {string} [args.typedKeyPath] Typed key path of the field, as the editor of the List or
 * Object field it belongs to builds it. Default: the key path.
 * @param {string} [args.locale] Locale of the pane.
 * @param {FlattenedEntryContent} [args.en] Values in the default locale.
 * @param {FlattenedEntryContent} [args.de] Values in the locale of the pane.
 * @param {boolean} [args.fallbackPlaceholders] Whether the i18n option is enabled.
 * @param {boolean} [args.inEditorComponent] Whether the field is in an editor component.
 * @param {boolean} [args.readonly] Whether the field is read-only.
 * @returns {string | undefined} Placeholder.
 */
const getPlaceholder = ({
  fieldConfig = titleField,
  fields = [fieldConfig],
  keyPath = fieldConfig.name,
  typedKeyPath = keyPath,
  locale = 'de',
  en = { title: 'Hello' },
  de = {},
  fallbackPlaceholders = true,
  ...args
} = {}) => {
  const collection = /** @type {any} */ ({
    name: 'posts',
    _type: 'entry',
    fields,
    _i18n: { i18nEnabled: true, defaultLocale: 'en', fallbackPlaceholders },
  });

  vi.mocked(getCollection).mockReturnValue(collection);

  return getFallbackPlaceholder({
    draft: /** @type {EntryDraft} */ ({
      collectionName: 'posts',
      collection,
      fields,
      currentValues: /** @type {Record<string, FlattenedEntryContent>} */ ({ en, de }),
    }),
    fieldConfig,
    keyPath,
    typedKeyPath,
    locale,
    valueMap: de,
    ...args,
  });
};

describe('Test getFallbackPlaceholder()', () => {
  beforeEach(() => {
    fieldConfigCacheMap.clear();
  });

  test('lists the field types with a text input', () => {
    expect(FALLBACK_PLACEHOLDER_FIELD_TYPES).toEqual(['number', 'string', 'text']);
  });

  test('returns the default locale’s value for an empty optional field in another locale', () => {
    expect(getPlaceholder()).toBe('Hello');
    expect(getPlaceholder({ de: { title: '' } })).toBe('Hello');
    expect(getPlaceholder({ de: { title: null } })).toBe('Hello');
  });

  test('accepts the `translate` alias and a field without a type', () => {
    const fieldConfig = /** @type {Field} */ ({
      name: 'title',
      i18n: 'translate',
      required: false,
    });

    expect(getPlaceholder({ fieldConfig })).toBe('Hello');
  });

  test('accepts a field required only in other locales', () => {
    expect(getPlaceholder({ fieldConfig: { ...titleField, required: ['en'] } })).toBe('Hello');
  });

  test('returns a Text field’s value as is, and a Number field’s value as a string', () => {
    expect(
      getPlaceholder({
        fieldConfig: { name: 'title', widget: 'text', i18n: true, required: false },
        en: { title: 'Line 1\nLine 2' },
      }),
    ).toBe('Line 1\nLine 2');
    expect(
      getPlaceholder({
        fieldConfig: { name: 'title', widget: 'number', i18n: true, required: false },
        en: { title: 0 },
      }),
    ).toBe('0');
  });

  test('removes a String field’s prefix and suffix, which are shown around the input', () => {
    const fieldConfig = { ...titleField, prefix: '$', suffix: ' USD' };

    expect(getPlaceholder({ fieldConfig, en: { title: '$10 USD' } })).toBe('10');
    // Nothing is left to show
    expect(getPlaceholder({ fieldConfig, en: { title: '$ USD' } })).toBeUndefined();
  });

  test('returns nothing for a value hidden by its condition in the default locale', () => {
    const fieldConfig = { ...titleField, condition: { field: 'kind', eq: 'article' } };
    /** @type {Field[]} */
    const fields = [{ name: 'kind', i18n: true }, fieldConfig];
    const de = { kind: 'article' };

    expect(
      getPlaceholder({ fieldConfig, fields, en: { kind: 'link', title: 'Hello' }, de }),
    ).toBeUndefined();
    expect(
      getPlaceholder({ fieldConfig, fields, en: { kind: 'article', title: 'Hello' }, de }),
    ).toBe('Hello');
  });

  test('returns nothing without a draft', () => {
    expect(
      getFallbackPlaceholder({
        draft: undefined,
        fieldConfig: titleField,
        keyPath: 'title',
        typedKeyPath: 'title',
        locale: 'de',
        valueMap: {},
      }),
    ).toBeUndefined();
  });

  test('returns nothing without the option, or in the default locale', () => {
    expect(getPlaceholder({ fallbackPlaceholders: false })).toBeUndefined();
    expect(getPlaceholder({ locale: 'en' })).toBeUndefined();
  });

  test('returns nothing in an editor component or a read-only field', () => {
    expect(getPlaceholder({ inEditorComponent: true })).toBeUndefined();
    expect(getPlaceholder({ readonly: true })).toBeUndefined();
  });

  test.each([undefined, false, 'none', 'duplicate', 'sync', 'duplicate_if_empty'])(
    'returns nothing for a field with the `%s` i18n option',
    (i18n) => {
      const fieldConfig = /** @type {Field} */ ({ ...titleField, i18n });

      expect(getPlaceholder({ fieldConfig })).toBeUndefined();
    },
  );

  test('returns nothing for a field type without a text input', () => {
    expect(
      getPlaceholder({
        fieldConfig: { name: 'title', widget: 'markdown', i18n: true, required: false },
      }),
    ).toBeUndefined();
  });

  test('returns nothing for a field required in the locale, which can’t be saved empty', () => {
    expect(
      getPlaceholder({ fieldConfig: { ...titleField, required: ['en', 'de'] } }),
    ).toBeUndefined();
    // `required` defaults to `true`
    expect(
      getPlaceholder({ fieldConfig: { name: 'title', widget: 'string', i18n: true } }),
    ).toBeUndefined();
  });

  test('returns nothing if the field has a value of its own, or the default locale has none', () => {
    expect(getPlaceholder({ de: { title: 'Hallo' } })).toBeUndefined();
    expect(getPlaceholder({ en: { title: '' } })).toBeUndefined();
    expect(getPlaceholder({ en: {} })).toBeUndefined();
  });

  describe('in a List field', () => {
    /**
     * Get the placeholder of the Title subfield in the second item of a List field.
     * @param {object} listProps Properties of the List field.
     * @returns {string | undefined} Placeholder.
     */
    const getItemPlaceholder = (listProps) =>
      getPlaceholder({
        fields: [
          /** @type {Field} */ ({
            name: 'items',
            widget: 'list',
            fields: [titleField],
            ...listProps,
          }),
        ],
        fieldConfig: titleField,
        keyPath: 'items.1.title',
        typedKeyPath: 'items.*.title',
        en: { 'items.0.title': 'One', 'items.1.title': 'Two' },
        de: { 'items.0.title': 'Eins', 'items.1.title': '' },
      });

    test('returns the value of the same item if the items are the same in every locale', () => {
      expect(getItemPlaceholder({ i18n: 'duplicate' })).toBe('Two');
      expect(getItemPlaceholder({ i18n: 'sync' })).toBe('Two');
    });

    test('returns the value of the same item if the items are paired by a subfield', () => {
      const fields = [titleField, { name: 'url', widget: 'string', i18n: 'duplicate' }];

      expect(getItemPlaceholder({ i18n: true, fields })).toBe('Two');
    });

    test('returns nothing if each locale has its own items', () => {
      expect(getItemPlaceholder({ i18n: true })).toBeUndefined();
    });

    test('supports a List field with a single subfield', () => {
      const args = {
        fieldConfig: titleField,
        keyPath: 'tags.0',
        typedKeyPath: 'tags.*.title',
        en: { 'tags.0': 'News' },
        de: { 'tags.0': '' },
      };

      /** @type {Field} */
      const listField = { name: 'tags', widget: 'list', i18n: 'duplicate', field: titleField };

      expect(getPlaceholder({ ...args, fields: [listField] })).toBe('News');
      fieldConfigCacheMap.clear();
      expect(getPlaceholder({ ...args, fields: [{ ...listField, i18n: true }] })).toBeUndefined();
    });

    test('supports a single subfield with variable types', () => {
      /** @type {any} */
      const field = {
        name: 'card',
        widget: 'object',
        types: [{ name: 'a', fields: [titleField] }],
      };

      // The typed key path is the one the Object field editor passes to the subfield
      expect(
        getPlaceholder({
          fields: [{ name: 'cards', widget: 'list', i18n: 'duplicate', field }],
          fieldConfig: titleField,
          keyPath: 'cards.0.title',
          typedKeyPath: 'cards.*.card<a>.title',
          en: { 'cards.0.type': 'a', 'cards.0.title': 'Hello' },
          de: { 'cards.0.type': 'a', 'cards.0.title': '' },
        }),
      ).toBe('Hello');
    });

    test('returns nothing if an outer or inner List field has its own items', () => {
      const args = {
        fieldConfig: titleField,
        keyPath: 'a.0.b.0.title',
        typedKeyPath: 'a.*.b.*.title',
        en: { 'a.0.b.0.title': 'Hello' },
        de: { 'a.0.b.0.title': '' },
      };

      /**
       * Get nested List fields.
       * @param {any} outer I18n strategy of the outer field.
       * @param {any} inner I18n strategy of the inner field.
       * @returns {Field[]} Fields.
       */
      const getFields = (outer, inner) => [
        {
          name: 'a',
          widget: 'list',
          i18n: outer,
          fields: [{ name: 'b', widget: 'list', i18n: inner, fields: [titleField] }],
        },
      ];

      expect(getPlaceholder({ ...args, fields: getFields('duplicate', 'duplicate') })).toBe(
        'Hello',
      );
      fieldConfigCacheMap.clear();
      expect(getPlaceholder({ ...args, fields: getFields('duplicate', true) })).toBeUndefined();
      fieldConfigCacheMap.clear();
      expect(getPlaceholder({ ...args, fields: getFields(true, true) })).toBeUndefined();
    });
  });

  test('requires a value of a variable type to have the same type in both locales', () => {
    const types = [
      { name: 'quote', fields: [titleField] },
      { name: 'note', fields: [titleField] },
    ];

    const en = { 'block.type': 'quote', 'block.title': 'Hello' };

    const args = {
      fields: [/** @type {Field} */ ({ name: 'block', widget: 'object', i18n: true, types })],
      fieldConfig: titleField,
      keyPath: 'block.title',
      en,
    };

    expect(
      getPlaceholder({
        ...args,
        typedKeyPath: 'block<quote>.title',
        de: { 'block.type': 'quote' },
      }),
    ).toBe('Hello');
    expect(
      getPlaceholder({ ...args, typedKeyPath: 'block<note>.title', de: { 'block.type': 'note' } }),
    ).toBeUndefined();
  });

  test('returns the value of an Object subfield, even with a numeric name', () => {
    const fieldConfig = { ...titleField, name: '0' };

    expect(
      getPlaceholder({
        fields: [{ name: 'meta', widget: 'object', i18n: true, fields: [fieldConfig] }],
        fieldConfig,
        keyPath: 'meta.0',
        en: { 'meta.0': 'Hello' },
      }),
    ).toBe('Hello');
  });
});
