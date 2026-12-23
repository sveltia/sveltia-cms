// @ts-nocheck
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config';
import { filterRealValues, isValueMapModified } from '$lib/services/contents/draft';
import { normalizeContent } from '$lib/services/contents/draft/create/normalize';
import { fillDuplicatedHiddenValues } from '$lib/services/contents/draft/create/unique-values';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { serializeContent } from '$lib/services/contents/draft/save/serialize';
import { collectComputeFields } from '$lib/services/contents/draft/update/compute';
import { removeMultiValueItem, updateListField } from '$lib/services/contents/draft/update/list';
import { copyDefaultLocaleValues } from '$lib/services/contents/draft/update/locale';
import {
  addObjectFields,
  removeObjectFields,
  restoreObjectFields,
} from '$lib/services/contents/draft/update/object';
import { canResetField, resetField } from '$lib/services/contents/draft/update/reset';
import { isFieldChanged, revertChanges } from '$lib/services/contents/draft/update/revert';
import { validateField } from '$lib/services/contents/draft/validate/fields';
import { hasObject } from '$lib/services/contents/entry/key-paths';
import { syncDuplicateKeys } from '$lib/services/contents/fields/key-value/duplicate-keys';
import { createListItem } from '$lib/services/contents/fields/list/items';
import { reconcileComponentValues } from '$lib/services/contents/fields/rich-text/components/values';
import { getValueWithLocaleFallback } from '$lib/services/contents/fields/seo/fallback';

import { isFieldLeftUnset, isFieldUnset, isFieldUnsettable, isInUnsetObject } from './unset';

const { fields, mirroredFields, nestedFields, deepFields, sharedFields } = vi.hoisted(() => ({
  sharedFields: [
    {
      name: 'seo',
      widget: 'object',
      i18n: true,
      required: false,
      fields: [{ name: 'data', widget: 'keyvalue', i18n: 'duplicate_keys' }],
    },
  ],
  deepFields: [
    {
      name: 'meta',
      widget: 'object',
      i18n: 'duplicate',
      fields: [{ name: 'og', widget: 'object', required: false, fields: [] }],
    },
  ],
  nestedFields: [
    {
      name: 'seo',
      widget: 'object',
      i18n: true,
      required: false,
      fields: [
        { name: 'slug', widget: 'compute', value: '{{locale}}', i18n: true },
        { name: 'data', widget: 'keyvalue' },
        { name: 'kind', widget: 'string', i18n: 'duplicate', required: false },
      ],
    },
    { name: 'pairs', widget: 'keyvalue', i18n: 'duplicate_keys', required: false },
  ],
  mirroredFields: [
    { name: 'layout', widget: 'string', i18n: 'duplicate', required: false, default: 'post' },
    { name: 'title', widget: 'string', i18n: true },
    {
      name: 'seo',
      widget: 'object',
      i18n: true,
      required: false,
      fields: [{ name: 'kind', widget: 'hidden', i18n: 'duplicate' }],
    },
  ],
  fields: [
    { name: 'title', widget: 'string' },
    { name: 'subtitle', widget: 'string', required: false },
    { name: 'featured', widget: 'boolean', required: false },
    { name: 'tags', widget: 'list', required: false },
    { name: 'meta', widget: 'keyvalue', required: false },
    { name: 'empty', widget: 'keyvalue', required: false, default: {} },
    { name: 'layout', widget: 'string', required: false, default: 'post' },
    {
      name: 'seo',
      widget: 'object',
      required: false,
      fields: [{ name: 'description', widget: 'string', required: false }],
    },
    {
      name: 'author',
      widget: 'object',
      fields: [{ name: 'bio', widget: 'string', required: false }],
    },
    {
      name: 'links',
      widget: 'list',
      max: 1,
      fields: [{ name: 'url', widget: 'string', required: false }],
    },
  ],
}));

vi.mock('$lib/services/assets');
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: {} } }));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn((name) => ({
    name,
    _type: 'entry',
    fields:
      { mirrored: mirroredFields, nested: nestedFields, deep: deepFields, shared: sharedFields }[
        name
      ] ?? fields,
    _i18n: { defaultLocale: '_default', canonicalSlug: { key: 'translationKey' } },
    _file: { format: 'json' },
  })),
}));

/**
 * Enable or disable the output option.
 * @param {boolean} enabled Whether to enable it.
 */
const setOption = (enabled) => {
  cmsConfig.current = { output: { unset_optional_fields: enabled } };
};

const locales = { locale: '_default', defaultLocale: '_default' };
/**
 * Get a field configuration.
 * @param {string} name Field name.
 * @returns {any} Field.
 */
const field = (name) => fields.find((f) => f.name === name);

/**
 * Create an entry draft holding the given values.
 * @param {Record<string, any>} values Values.
 * @returns {any} Draft.
 */
const createDraft = (values) => ({
  collectionName: 'posts',
  collection: {
    name: 'posts',
    _type: 'entry',
    fields,
    _i18n: { defaultLocale: '_default', canonicalSlug: { key: 'translationKey' } },
    _file: { format: 'json' },
  },
  isIndexFile: false,
  defaultLocale: '_default',
  fields,
  currentValues: { _default: values },
});

beforeEach(() => {
  setOption(true);
});

describe('list items with nothing set and shared keys', () => {
  test('validates no list item with nothing set as a field', () => {
    const validities = /** @type {any} */ ({ _default: {} });
    const valueMap = { 'links.0': {} };

    const valid = validateField({
      draft: { ...createDraft(valueMap), files: {} },
      locale: '_default',
      keyPath: 'links.0',
      value: {},
      valueMap,
      validities,
    });

    expect(valid).toBe(true);
    expect(validities._default).toEqual({});
  });

  test('keeps a list item added with nothing set, at any depth', () => {
    const draft = /** @type {any} */ ({
      ...createDraft({ links: [] }),
      expanderStates: { _: {} },
    });

    updateListField({
      draft,
      locale: '_default',
      keyPath: 'links',
      /**
       * Add items with nothing or little set.
       * @param {{ valueList: any[] }} args Arguments.
       */
      manipulate: ({ valueList }) => {
        valueList.push(
          { __sc_item_id: 'a' },
          { __sc_item_id: 'b', url: 'c' },
          { __sc_item_id: 'd', sub: [{ __sc_item_id: 'e' }] },
        );
      },
    });

    expect(filterRealValues(draft.currentValues._default)).toEqual({
      'links.0': {},
      'links.1.url': 'c',
      // Like an item read from a file, which keeps its own object alongside its values
      'links.2': {},
      'links.2.sub.0': {},
    });
  });

  test('gives an object added in another locale the keys of the default locale', () => {
    const draft = /** @type {any} */ ({
      ...createDraft({ title: 'a' }),
      collectionName: 'shared',
      fields: sharedFields,
      currentValues: { _default: { 'seo.data.size': 'L' }, fr: {} },
    });

    addObjectFields({
      draft,
      locale: 'fr',
      keyPath: 'seo',
      fieldConfig: /** @type {any} */ (sharedFields[0]),
    });

    expect(draft.currentValues.fr['seo.data.size']).toBe('');
  });

  test('adds no object to a locale for the keys shared with the default locale', () => {
    const valueStore = /** @type {any} */ ({
      en: { 'seo.pairs.a': '1' },
      fr: {},
      de: { seo: {} },
    });

    syncDuplicateKeys({ valueStore, defaultLocale: 'en', keyPath: 'seo.pairs' });
    expect(valueStore.fr).toEqual({});
    expect(valueStore.de).toEqual({ seo: {}, 'seo.pairs.a': '' });
  });
});

describe('isFieldUnsettable()', () => {
  /**
   * Check the field.
   * @param {any} fieldConfig Field configuration.
   * @param {string} [keyPath] Key path.
   * @returns {boolean} Result.
   */
  const check = (fieldConfig, keyPath = 'a') =>
    isFieldUnsettable({ fieldConfig, keyPath, locale: 'en' });

  test('accepts an optional field only with the option', () => {
    expect(check({ name: 'a', required: false })).toBe(true);
    setOption(false);
    expect(check({ name: 'a', required: false })).toBe(false);
    cmsConfig.current = undefined;
    expect(check({ name: 'a', required: false })).toBe(false);
  });

  test('rejects required fields, list items and values the user doesn’t enter', () => {
    expect(check({ name: 'a', widget: 'string' })).toBe(false);
    expect(check({ name: 'a', required: false }, 'a.0')).toBe(false);
    expect(check({ name: 'a', widget: 'uuid', required: false })).toBe(false);
    expect(check({ name: 'a', widget: 'compute', required: false })).toBe(false);
    expect(check({ name: 'a', widget: 'hidden', required: false })).toBe(false);
    expect(check({ name: 'a', widget: 'datetime', required: false, auto_now: true })).toBe(false);
    expect(check({ name: 'a', widget: 'number', required: false, auto_increment: true })).toBe(
      false,
    );
  });

  test('rejects the source of an image with other properties', () => {
    expect(check({ name: 'src', widget: 'image', required: false, _imageProperty: 'src' })).toBe(
      false,
    );
    expect(check({ name: 'alt', required: false, _imageProperty: 'alt' })).toBe(true);
  });

  test('rejects the properties of an SEO field, whose empty values are never saved', () => {
    expect(check({ name: 'title', required: false, _omitEmpty: true })).toBe(false);
    expect(check({ name: 'noindex', widget: 'boolean', required: false, _omitEmpty: true })).toBe(
      true,
    );
  });

  test('sees the keys added to a value map after an earlier check', () => {
    /** @type {Record<string, any>} */
    const valueMap = {};

    expect(isFieldUnset(valueMap, 'a')).toBe(true);
    valueMap['a.0'] = 'x';
    expect(isFieldUnset(valueMap, 'a')).toBe(false);
  });

  test('tells whether a field that can be left unset has been', () => {
    const args = { fieldConfig: { name: 'a', required: false }, keyPath: 'a', locale: 'en' };

    expect(isFieldLeftUnset({ ...args, valueMap: {} })).toBe(true);
    expect(isFieldLeftUnset({ ...args, valueMap: { a: '' } })).toBe(false);
    expect(isFieldLeftUnset({ ...args, fieldConfig: { name: 'a' }, valueMap: {} })).toBe(false);
  });

  test('tells whether a field has no value', () => {
    expect(isFieldUnset({}, 'a')).toBe(true);
    expect(isFieldUnset({ a: '' }, 'a')).toBe(false);
    expect(isFieldUnset({ 'a.b': 1 }, 'a')).toBe(false);
    expect(isFieldUnset({ ab: 1 }, 'a')).toBe(true);
  });
});

describe('a new entry', () => {
  test('gets only the required fields and those with a default', () => {
    expect(getDefaultValues({ fields, ...locales })).toEqual({
      title: '',
      layout: 'post',
      author: {},
      links: [],
      'links.0': {},
    });
  });

  test('keeps an optional field given by a dynamic value', () => {
    const values = getDefaultValues({
      fields,
      ...locales,
      dynamicValues: { subtitle: 'Hi', 'seo.description': 'Text' },
    });

    expect(values).toMatchObject({ subtitle: 'Hi', 'seo.description': 'Text' });
  });

  test('gets every field without the option', () => {
    setOption(false);

    expect(getDefaultValues({ fields, ...locales })).toMatchObject({
      subtitle: '',
      featured: false,
      tags: [],
      seo: null,
    });
  });
});

describe('an existing entry', () => {
  test('keeps missing optional properties missing', () => {
    const content = normalizeContent({ fields, content: { title: 'Hi' }, ...locales });

    expect(content).toEqual({ title: 'Hi', author: {}, links: [], 'links.0': {} });
  });

  test('keeps a saved empty object', () => {
    const seen = [];

    const content = normalizeContent({
      fields: [field('seo'), field('author')],
      content: { seo: {}, author: {} },
      // eslint-disable-next-line jsdoc/require-jsdoc
      onUnconvertible: (keyPath) => seen.push(keyPath),
      ...locales,
    });

    expect(content).toEqual({ seo: {}, author: {} });
    expect(seen).toEqual([]);
  });

  test('replaces a value that can’t be converted', () => {
    const content = normalizeContent({
      fields: [field('featured')],
      content: { featured: 'maybe' },
      ...locales,
    });

    expect(content).toHaveProperty('featured', false);
  });
});

describe('the Unset and Set Value actions', () => {
  /**
   * Reset a field.
   * @param {string} name Field name.
   * @param {any} draft Draft.
   * @param {object} [options] Options.
   * @returns {void} Nothing.
   */
  const run = (name, draft, options) =>
    resetField({ draft, fieldConfig: field(name), keyPath: name, locale: '_default', ...options });

  test('removes the property, then gives it a value again', () => {
    const draft = createDraft({ subtitle: 'Hi', layout: 'page' });

    expect(
      canResetField({
        draft,
        valueMap: draft.currentValues._default,
        fieldConfig: field('subtitle'),
        keyPath: 'subtitle',
        locale: '_default',
        action: 'unset',
      }),
    ).toBe(true);

    run('subtitle', draft, { action: 'unset' });
    run('layout', draft, { action: 'unset' });
    expect(draft.currentValues._default).toEqual({});

    run('subtitle', draft, { action: 'set' });
    run('layout', draft, { action: 'set' });
    run('featured', draft, { action: 'set' });
    run('tags', draft, { action: 'set' });
    run('empty', draft, { action: 'set' });
    expect(draft.currentValues._default).toEqual({
      subtitle: '',
      layout: 'post',
      featured: false,
      tags: [],
      empty: null,
    });
  });

  test('leaves a value alone when setting it, and an unset field when clearing it', () => {
    const draft = createDraft({ subtitle: 'Hi' });

    run('subtitle', draft, { action: 'set' });
    run('featured', draft);
    expect(draft.currentValues._default).toEqual({ subtitle: 'Hi' });
  });

  test('does nothing to a field that is already unset', () => {
    const draft = createDraft({ title: 'Hi' });

    run('subtitle', draft, { action: 'unset' });
    run('subtitle', draft, { action: 'restore' });
    run('title', draft, { action: 'unset' });
    expect(draft.currentValues._default).toEqual({ title: 'Hi' });
  });

  test('keeps the object holding the last field to be unset', () => {
    const draft = createDraft({ 'seo.description': 'Text' });
    const [description] = field('seo').fields;
    const args = { draft, fieldConfig: description, locale: '_default' };

    resetField({ ...args, keyPath: 'seo.description', action: 'unset' });
    expect(draft.currentValues._default).toEqual({ seo: {} });
  });

  test('keeps the object when restoring a field without a default', () => {
    const draft = createDraft({ 'seo.description': 'Text' });
    const [description] = field('seo').fields;
    const args = { draft, fieldConfig: description, locale: '_default' };

    resetField({ ...args, keyPath: 'seo.description', action: 'restore' });
    expect(draft.currentValues._default).toEqual({ seo: {} });
  });
});

describe('adding objects and list items', () => {
  test('keeps an added object whose subfields are all left unset', () => {
    const draft = createDraft({ seo: null });

    draft.extraValues = { _default: {} };
    addObjectFields({ draft, locale: '_default', keyPath: 'seo', fieldConfig: field('seo') });

    expect(draft.currentValues._default).toEqual({ seo: {} });
  });

  test('restores a removed object whose subfields are all left unset', () => {
    const draft = createDraft({ seo: {} });
    const args = { draft, locale: '_default', keyPath: 'seo', fieldConfig: field('seo') };

    draft.extraValues = { _default: {} };

    const removedValues = removeObjectFields(args);

    restoreObjectFields({ draft, keyPath: 'seo', removedValues });
    expect(draft.currentValues._default).toEqual({ seo: {} });
  });

  test('sets a value to a list whose items can’t be removed', () => {
    const draft = createDraft({});
    const fieldConfig = { ...field('links'), required: false, max: 2, allow_remove: false };

    resetField({ draft, fieldConfig, keyPath: 'links', locale: '_default', action: 'set' });
    expect(draft.currentValues._default).toEqual({ links: [] });
  });

  test('adds no empty object to a locale with nothing to translate', () => {
    const fieldConfig = { ...field('author'), i18n: true };

    expect(getDefaultValues({ fields: [fieldConfig], locale: 'fr', defaultLocale: 'en' })).toEqual(
      {},
    );
  });

  test('gives a new rich text editor component every field', () => {
    const values = reconcileComponentValues({
      values: undefined,
      fields: [{ name: 'caption', widget: 'string', required: false }],
      componentName: 'figure',
      ...locales,
    });

    expect(values).toHaveProperty('caption', '');
  });

  test('keeps a list emptied by removing its last file', () => {
    const draft = createDraft({ 'images.0': 'a.png' });

    removeMultiValueItem({ draft, locale: '_default', keyPath: 'images', index: 0 });
    expect(draft.currentValues._default).toEqual({ images: [] });
  });

  test('tells an empty value from no value when checking for changes', () => {
    const args = { currentValueMap: {}, originalValueMap: { tags: [] }, keyPath: 'tags' };

    expect(isFieldChanged(args)).toBe(true);
    setOption(false);
    expect(isFieldChanged(args)).toBe(false);
  });

  test('shows no other language’s text for a translated field left unset', () => {
    const draft = {
      collectionName: 'mirrored',
      defaultLocale: 'en',
      collection: { name: 'mirrored' },
      currentValues: { en: { title: 'Hello' }, fr: {} },
    };

    expect(getValueWithLocaleFallback(draft, 'fr', 'title')).toBeUndefined();
    setOption(false);
    expect(getValueWithLocaleFallback(draft, 'fr', 'title')).toBe('Hello');
  });

  test('restores no optional object left unset without a default value', () => {
    const draft = createDraft({});

    const fieldConfig = {
      name: 'venue',
      widget: 'object',
      required: false,
      fields: [{ name: 'name', widget: 'string' }],
    };

    resetField({ draft, fieldConfig, keyPath: 'venue', locale: '_default', action: 'restore' });
    expect(draft.currentValues._default).toEqual({});

    resetField({
      draft,
      fieldConfig: { ...fieldConfig, default: { name: 'Hall' } },
      keyPath: 'venue',
      locale: '_default',
      action: 'restore',
    });
    expect(draft.currentValues._default).toEqual({ 'venue.name': 'Hall' });
  });

  test('gives a new locale no default for a duplicated field left unset', () => {
    const _i18n = {
      i18nEnabled: true,
      allLocales: ['en', 'fr'],
      initialLocales: ['en', 'fr'],
      defaultLocale: 'en',
      canonicalSlug: { key: 'translationKey' },
    };

    const draft = {
      collectionName: 'mirrored',
      collection: { name: 'mirrored', _type: 'entry', fields: mirroredFields, _i18n },
      isIndexFile: false,
      defaultLocale: 'en',
      fields: mirroredFields,
      currentLocales: { en: true, fr: true },
      currentValues: { en: { title: 'Hello' } },
    };

    expect(
      copyDefaultLocaleValues({
        draft,
        content: { layout: 'post', title: '' },
        targetLanguage: 'fr',
      }),
    ).toEqual({ title: '' });
  });

  test('fills a single optional subfield, but not the optional ones of a required one', () => {
    /**
     * Add an item to a list with the given single subfield.
     * @param {any} subField Subfield.
     * @returns {any} Item.
     */
    const addItem = (subField) =>
      createListItem({
        hasSingleSubField: true,
        hasVariableTypes: false,
        field: subField,
        subFields: [subField],
        ...locales,
      });

    expect(addItem({ name: 'note', widget: 'string', required: false })).toBe('');
    expect(
      addItem({
        name: 'link',
        widget: 'object',
        fields: [{ name: 'url', widget: 'string', required: false }],
      }),
    ).toEqual({});
  });

  test('leaves out the optional subfields of a single object subfield with a default', () => {
    const meta = {
      name: 'meta',
      widget: 'object',
      required: false,
      default: { a: 'x' },
      fields: [
        { name: 'a', widget: 'string', required: false },
        { name: 'b', widget: 'string', required: false },
      ],
    };

    const item = createListItem({
      field: meta,
      subFields: [meta],
      hasSingleSubField: true,
      hasVariableTypes: false,
      ...locales,
    });

    expect(item).toEqual({ a: 'x' });
  });

  test('leaves out optional subfields, except within a rich text editor component', () => {
    const args = {
      valueList: [],
      keyPath: 'links',
      subFields: field('links').fields,
      ...locales,
    };

    expect(createListItem(args)).not.toHaveProperty('url');
    expect(createListItem({ ...args, allowUnset: false })).toHaveProperty('url', '');
  });
});

describe('saving', () => {
  /**
   * Serialize the values.
   * @param {Record<string, any>} valueMap Values.
   * @returns {any} Content.
   */
  const save = (valueMap) =>
    serializeContent({
      draft: createDraft(valueMap),
      locale: '_default',
      valueMap,
      format: 'json',
    });

  test('omits unset fields, keeping empty strings and `false`', () => {
    expect(save({ title: 'Hi', subtitle: '', featured: false })).toEqual({
      title: 'Hi',
      subtitle: '',
      featured: false,
    });
  });

  test('writes an empty object for a list item holding internal properties only', () => {
    expect(save({ title: 'Hi', 'links.0.__sc_item_id': 'abc' })).toEqual({
      title: 'Hi',
      links: [{}],
    });
  });

  test('writes the empty object of a KeyValue field without the option only', () => {
    expect(save({ title: 'Hi' })).not.toHaveProperty('meta');
    setOption(false);
    expect(save({ title: 'Hi' })).toHaveProperty('meta', {});
  });
});

describe('other locales', () => {
  test('copies no duplicated value into an object or item left unset', () => {
    const contentMap = { en: { 'seo.kind': 'post' }, fr: {}, de: { seo: {} } };

    fillDuplicatedHiddenValues({
      contentMap,
      defaultLocale: 'en',
      getFieldArgs: { collectionName: 'mirrored' },
    });

    expect(contentMap).toEqual({
      en: { 'seo.kind': 'post' },
      fr: {},
      de: { seo: {}, 'seo.kind': 'post' },
    });
  });

  test('takes an empty object as there', () => {
    expect(hasObject({ seo: {} }, 'seo')).toBe(true);
    expect(hasObject({ 'seo.kind': '' }, 'seo')).toBe(true);
    expect(hasObject({ seo: null }, 'seo')).toBe(false);
    expect(hasObject({}, 'seo')).toBe(false);
  });
});

describe('an object left unset', () => {
  const _i18n = {
    i18nEnabled: true,
    allLocales: ['en', 'fr'],
    initialLocales: ['en', 'fr'],
    defaultLocale: 'en',
    canonicalSlug: { key: 'translationKey' },
  };

  /**
   * Create a draft with two locales.
   * @param {Record<string, any>} en Values in the default locale.
   * @param {Record<string, any>} fr Values in the other locale.
   * @returns {any} Draft.
   */
  const createNestedDraft = (en, fr) => ({
    collectionName: 'nested',
    collection: {
      name: 'nested',
      _type: 'entry',
      fields: nestedFields,
      _i18n,
      _file: { format: 'json' },
    },
    isIndexFile: false,
    defaultLocale: 'en',
    fields: nestedFields,
    currentLocales: { en: true, fr: true },
    currentValues: { en, fr },
  });

  /**
   * Reset a field in the default locale.
   * @param {any} draft Draft.
   * @param {string} keyPath Key path.
   * @param {any} fieldConfig Field configuration.
   * @param {string} action Action.
   * @returns {void} Nothing.
   */
  const reset = (draft, keyPath, fieldConfig, action) =>
    resetField({ draft, fieldConfig, keyPath, locale: 'en', action });

  const kindField = nestedFields[0].fields[2];
  const pairsField = nestedFields[1];

  test('gets no computed value', () => {
    /**
     * Get the key paths of the Compute fields to be computed.
     * @param {Record<string, any>} valueMap Values.
     * @returns {string[]} Key paths.
     */
    const collect = (valueMap) =>
      collectComputeFields({
        fields: nestedFields,
        valueMap,
        // eslint-disable-next-line jsdoc/require-jsdoc
        getIndex: () => new Map(),
        locale: 'en',
      }).map(({ keyPath }) => keyPath);

    expect(collect({})).toEqual([]);
    expect(collect({ seo: {} })).toEqual(['seo.slug']);
    setOption(false);
    expect(collect({})).toEqual(['seo.slug']);
  });

  test('is told from one mirrored along with its parent', () => {
    /**
     * Check a subfield of the inner object in another locale.
     * @param {boolean} exceptMirrored Whether to leave out mirrored objects.
     * @returns {boolean} Result.
     */
    const check = (exceptMirrored) =>
      isInUnsetObject({
        getFieldArgs: { collectionName: 'deep', keyPath: 'meta.og.title' },
        valueMap: { meta: {} },
        locale: 'fr',
        exceptMirrored,
      });

    expect(check(true)).toBe(false);
    expect(check(false)).toBe(true);
  });

  test('isn’t saved for a required KeyValue subfield', () => {
    const draft = createNestedDraft({}, {});

    expect(serializeContent({ draft, locale: 'en', valueMap: {} })).toEqual({});
    expect(serializeContent({ draft, locale: 'en', valueMap: { seo: {} } })).toEqual({
      seo: { data: {} },
    });
  });

  test('isn’t added to another locale by a reset', () => {
    const draft = createNestedDraft({ 'seo.kind': 'a' }, {});

    reset(draft, 'seo.kind', kindField, 'clear');
    reset(draft, 'seo.kind', kindField, 'unset');
    reset(draft, 'seo.kind', kindField, 'set');
    expect(draft.currentValues.fr).toEqual({});
    reset(draft, 'seo', nestedFields[0], 'restore');
    expect(draft.currentValues.fr).toEqual({});
  });

  test('has the keys of a `duplicate_keys` field removed or set in every locale', () => {
    const draft = createNestedDraft({ pairs: {} }, { pairs: {} });

    reset(draft, 'pairs', pairsField, 'unset');
    expect(draft.currentValues).toEqual({ en: {}, fr: {} });
    reset(draft, 'pairs', pairsField, 'set');
    expect(draft.currentValues).toEqual({ en: { pairs: null }, fr: { pairs: null } });
  });

  test('keeps its empty object in a newly enabled locale', () => {
    const draft = createNestedDraft({ seo: {} }, {});

    expect(copyDefaultLocaleValues({ draft, content: {}, targetLanguage: 'fr' })).toHaveProperty(
      'seo',
      {},
    );
  });

  test('keeps the object when its only new value is reverted', () => {
    const draft = createNestedDraft({ seo: {} }, {});

    draft.originalValues = { en: { 'seo.data.a': '1' }, fr: {} };
    draft.currentValues.en = { 'seo.kind': 'a' };
    revertChanges({ draft, locale: 'en', keyPath: 'seo.kind' });
    expect(draft.currentValues.en).toEqual({ seo: {} });

    // The nearest object that was there is kept, along with no new one below it
    draft.originalValues = { en: { 'seo.kind': 'a' }, fr: {} };
    draft.currentValues.en = { 'seo.data.a': '1' };
    revertChanges({ draft, locale: 'en', keyPath: 'seo.data.a' });
    expect(draft.currentValues.en).toEqual({ seo: {} });

    // An object that wasn’t there originally isn’t kept
    draft.originalValues = { en: {}, fr: {} };
    draft.currentValues.en = { 'seo.kind': 'a' };
    revertChanges({ draft, locale: 'en', keyPath: 'seo.kind' });
    expect(draft.currentValues.en).toEqual({});
  });

  test('counts no change for an empty object or list kept next to its values', () => {
    expect(isValueMapModified({ 'images.0': 'a' }, { images: [], 'images.0': 'a' })).toBe(false);
    expect(isValueMapModified({ 'seo.kind': 'a' }, { seo: {}, 'seo.kind': 'a' })).toBe(false);
    expect(isValueMapModified({ 'seo.kind': 'a' }, { seo: {} })).toBe(true);
  });
});

describe('a custom field type with a default value', () => {
  afterEach(() => {
    customFieldTypeRegistry.clear();
  });

  const rating = { name: 'rating', widget: 'rating', required: false };

  test('gets the default in a new entry and when set', () => {
    customFieldTypeRegistry.set('rating', {
      /**
       *
       */
      control: class {},
      default: 3,
    });

    expect(getDefaultValues({ fields: [rating], ...locales })).toEqual({ rating: 3 });

    const draft = createDraft({});

    resetField({
      draft,
      fieldConfig: rating,
      keyPath: 'rating',
      locale: '_default',
      action: 'set',
    });
    expect(draft.currentValues._default).toEqual({ rating: 3 });
  });
});

describe('an SEO field with the on_demand option', () => {
  beforeEach(() => {
    cmsConfig.current = { output: { unset_optional_fields: true } };
  });

  test('can be left unset as a whole, unlike one without the option or its properties', () => {
    const seo = {
      name: 'seo',
      widget: 'object',
      required: false,
      _omitEmpty: true,
      _seoFields: ['title'],
    };

    const property = { name: 'title', required: false, _omitEmpty: true, on_demand: true };

    /**
     * Check whether a field can be left unset.
     * @param {object} fieldConfig Field configuration.
     * @returns {boolean} Result.
     */
    const check = (fieldConfig) =>
      isFieldUnsettable({ fieldConfig, keyPath: fieldConfig.name, locale: 'en' });

    expect(check({ ...seo, on_demand: true })).toBe(true);
    expect(check(seo)).toBe(false);
    expect(check(property)).toBe(false);
  });
});
