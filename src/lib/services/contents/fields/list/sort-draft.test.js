// @vitest-environment happy-dom

import { beforeAll, describe, expect, test } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { initTestConfig } from '$lib/test/config';

import { getListLocales, isSharedList, sortDraftList, sortDraftLists } from './sort-draft';

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

const sortBy = { sort_by: { field: 'title' } };
const titleField = { name: 'title', widget: 'string', i18n: true };
/**
 * Get the configuration of a sorted List field with a `title` subfield.
 * @param {Record<string, any>} config Other options.
 * @returns {any} Field.
 */
const list = (config) => ({ widget: 'list', ...sortBy, fields: [titleField], ...config });

const fields = [
  list({ name: 'own', i18n: true }),
  list({ name: 'copied', i18n: 'duplicate' }),
  list({
    name: 'paired',
    i18n: true,
    fields: [titleField, { name: 'id', widget: 'string', i18n: 'duplicate' }],
  }),
  {
    name: 'mirrored',
    widget: 'object',
    i18n: 'sync',
    fields: [{ name: 'items', widget: 'list', sort_by: {} }],
  },
  {
    name: 'outer',
    widget: 'list',
    i18n: true,
    sort_by: { field: 'title' },
    types: [
      {
        name: 'group',
        fields: [
          titleField,
          list({ name: 'inner', i18n: true }),
          {
            name: 'numbers',
            widget: 'list',
            i18n: true,
            sort_by: {},
            field: { name: 'n', widget: 'number' },
          },
        ],
      },
      { name: 'text', fields: [titleField] },
    ],
  },
  list({
    name: 'conditional',
    i18n: true,
    fields: [
      { name: 'on', widget: 'boolean', i18n: true },
      { ...titleField, condition: { field: 'on', value: true } },
    ],
  }),
  { name: 'plain', widget: 'list', i18n: true },
  {
    name: 'split',
    widget: 'object',
    i18n: true,
    types: [
      { name: 'one', fields: [list({ name: 'items', i18n: 'duplicate' })] },
      { name: 'two', fields: [list({ name: 'items', i18n: 'duplicate' })] },
    ],
  },
  { name: 'images', widget: 'image', multiple: true, i18n: true },
];

/**
 * Create a draft with the given values.
 * @param {Record<string, Record<string, any>>} currentValues Values in each locale.
 * @param {Record<string, boolean>} [expanderStates] Expander states.
 * @returns {EntryDraft} Draft.
 */
const createDraft = (currentValues, expanderStates = {}) =>
  /** @type {EntryDraft} */ (
    /** @type {unknown} */ ({
      collectionName: 'posts',
      collection: getCollection('posts'),
      fields,
      defaultLocale: 'en',
      currentValues,
      expanderStates: { _: expanderStates },
      fieldGroupSelections: {},
    })
  );

/**
 * Get the values of a list’s items by a subfield.
 * @param {Record<string, any>} values Flattened values.
 * @param {string} keyPath Key path of the list.
 * @param {string} [name] Subfield name.
 * @returns {any[]} Values.
 */
const read = (values, keyPath, name) => {
  const result = [];

  for (let i = 0; ; i += 1) {
    const key = [keyPath, i, ...(name ? [name] : [])].join('.');

    if (!(key in values)) {
      return result;
    }

    result.push(values[key]);
  }
};

/**
 * Make the flattened values of a list of titles.
 * @param {string} keyPath Key path of the list.
 * @param {...string} names Titles.
 * @returns {Record<string, any>} Values.
 */
const titles = (keyPath, ...names) =>
  Object.fromEntries(names.map((title, i) => [`${keyPath}.${i}.title`, title]));

beforeAll(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig({
    i18n: { structure: 'single_file', locales: ['en', 'fr'] },
    collections: [{ name: 'posts', folder: 'content/posts', i18n: true, fields }],
  });
});

describe('sortDraftLists', () => {
  test('sorts each locale of an independent list by its own values', () => {
    const draft = createDraft(
      { en: titles('own', 'b', 'a'), fr: titles('own', 'x', 'z', 'y') },
      { 'own.0': true, 'own.1': false },
    );

    sortDraftLists(draft);

    expect(read(draft.currentValues.en, 'own', 'title')).toEqual(['a', 'b']);
    expect(read(draft.currentValues.fr, 'own', 'title')).toEqual(['x', 'y', 'z']);
    expect(draft.expanderStates._).toEqual({ 'own.0': false, 'own.1': true });
  });

  test('sorts a duplicated list by the default locale in every locale', () => {
    const draft = createDraft({
      en: titles('copied', 'b', 'a'),
      fr: titles('copied', 'x', 'z'),
    });

    sortDraftLists(draft);

    expect(read(draft.currentValues.en, 'copied', 'title')).toEqual(['a', 'b']);
    expect(read(draft.currentValues.fr, 'copied', 'title')).toEqual(['z', 'x']);
  });

  test('keeps paired items together, sorted by the default locale', () => {
    const draft = createDraft({
      en: { ...titles('paired', 'b', 'a'), 'paired.0.id': '2', 'paired.1.id': '1' },
      fr: { ...titles('paired', 'deux', 'un'), 'paired.0.id': '2', 'paired.1.id': '1' },
    });

    sortDraftLists(draft);

    expect(read(draft.currentValues.en, 'paired', 'id')).toEqual(['1', '2']);
    expect(read(draft.currentValues.fr, 'paired', 'title')).toEqual(['un', 'deux']);
  });

  test('sorts a paired list with fewer items in a locale only if they stay aligned', () => {
    const aligned = createDraft({
      en: titles('paired', 'b', 'a', 'c'),
      fr: titles('paired', 'B', 'A'),
    });

    sortDraftLists(aligned);

    expect(read(aligned.currentValues.en, 'paired', 'title')).toEqual(['a', 'b', 'c']);
    expect(read(aligned.currentValues.fr, 'paired', 'title')).toEqual(['A', 'B']);

    const values = { en: titles('paired', 'c', 'b', 'a'), fr: titles('paired', 'C') };
    const misaligned = createDraft(structuredClone(values));

    sortDraftLists(misaligned);

    expect(misaligned.currentValues).toEqual(values);
  });

  test('keeps the items a locale has on top of those of the default locale', () => {
    const draft = createDraft({
      en: titles('paired', 'b', 'a'),
      fr: titles('paired', 'B', 'A', 'Y', 'X'),
    });

    sortDraftLists(draft);

    expect(read(draft.currentValues.en, 'paired', 'title')).toEqual(['a', 'b']);
    expect(read(draft.currentValues.fr, 'paired', 'title')).toEqual(['A', 'B', 'Y', 'X']);
  });

  test('takes a hidden value as empty', () => {
    const draft = createDraft({
      en: {
        ...titles('conditional', 'a', 'c', 'b'),
        'conditional.0.on': false,
        'conditional.1.on': true,
        'conditional.2.on': true,
      },
    });

    sortDraftLists(draft);

    expect(read(draft.currentValues.en, 'conditional', 'title')).toEqual(['b', 'c', 'a']);
  });

  test('leaves a locale without a shared list alone', () => {
    const draft = createDraft({ en: titles('copied', 'b', 'a'), fr: {} });

    sortDraftLists(draft);

    expect(read(draft.currentValues.en, 'copied', 'title')).toEqual(['a', 'b']);
    expect(draft.currentValues.fr).toEqual({});
  });

  test('leaves a locale alone whose variable type gives another list', () => {
    const draft = createDraft({
      en: { 'split.type': 'one', ...titles('split.items', 'b', 'a') },
      fr: { 'split.type': 'two', ...titles('split.items', 'y', 'x') },
    });

    sortDraftLists(draft);

    expect(read(draft.currentValues.en, 'split.items', 'title')).toEqual(['a', 'b']);
    expect(read(draft.currentValues.fr, 'split.items', 'title')).toEqual(['y', 'x']);
  });

  test('sorts a list the default locale lacks in the other locales', () => {
    const draft = createDraft({ en: {}, fr: titles('own', 'b', 'a') });

    sortDraftLists(draft);

    expect(read(draft.currentValues.fr, 'own', 'title')).toEqual(['a', 'b']);
    expect(draft.currentValues.en).toEqual({});
  });

  test('sorts a list inheriting the strategy of an object', () => {
    const draft = createDraft({
      en: { 'mirrored.items.0': 'b', 'mirrored.items.1': 'a' },
      fr: { 'mirrored.items.0': 'b', 'mirrored.items.1': 'a' },
    });

    sortDraftLists(draft);

    expect(read(draft.currentValues.en, 'mirrored.items')).toEqual(['a', 'b']);
    expect(read(draft.currentValues.fr, 'mirrored.items')).toEqual(['a', 'b']);
  });

  test('sorts nested lists, the innermost first, and keeps their expander states', () => {
    const draft = createDraft(
      {
        en: {
          'outer.0.type': 'group',
          'outer.0.title': 'b',
          ...titles('outer.0.inner', '2', '1'),
          'outer.0.numbers.0': 10,
          'outer.0.numbers.1': 9,
          'outer.1.type': 'text',
          'outer.1.title': 'a',
        },
      },
      { 'outer.0.inner.0': true, 'outer.0.inner.1': false, 'outer.0': true, 'outer.1': false },
    );

    sortDraftLists(draft);

    const { en } = draft.currentValues;

    expect(read(en, 'outer', 'title')).toEqual(['a', 'b']);
    expect(read(en, 'outer.1.inner', 'title')).toEqual(['1', '2']);
    expect(read(en, 'outer.1.numbers')).toEqual([9, 10]);
    expect(draft.expanderStates._).toEqual({
      'outer.0': false,
      'outer.1': true,
      'outer.1.inner.0': false,
      'outer.1.inner.1': true,
    });

    // Running again changes nothing
    const sorted = structuredClone({ values: en, states: draft.expanderStates._ });

    sortDraftLists(draft);

    expect({ values: draft.currentValues.en, states: draft.expanderStates._ }).toEqual(sorted);
  });

  test('leaves a value that isn’t a list alone', () => {
    const values = {
      en: {
        'own.01.title': 'b',
        'own.02.title': 'a',
        copied: {},
        ...titles('copied', 'b', 'a'),
      },
    };

    const draft = createDraft(structuredClone(values));

    sortDraftLists(draft);

    expect(draft.currentValues).toEqual(values);
  });

  test('leaves empty, absent and unsorted lists as they are', () => {
    const values = {
      en: {
        own: [],
        copied: [],
        'plain.0': 'b',
        'plain.1': 'a',
        'images.0': 'b.png',
        'images.1': 'a.png',
        'unknown.0': 'b',
        'unknown.1': 'a',
      },
      fr: { own: [] },
    };

    const draft = createDraft(structuredClone(values));

    sortDraftLists(draft);

    expect(draft.currentValues).toEqual(values);
  });
});

describe('getListLocales', () => {
  test('leaves out a locale whose variable type gives another list', () => {
    const draft = createDraft({
      en: { 'split.type': 'one' },
      fr: { 'split.type': 'two' },
      de: { 'split.type': 'one' },
    });

    const args = { draft, keyPath: 'split.items', locale: 'en' };

    expect(getListLocales({ ...args, valueStoreKey: 'currentValues' })).toEqual(['en', 'de']);
  });
});

describe('sortDraftList', () => {
  test('sorts a list in a rich text editor component by all its values', () => {
    const draft = createDraft({ en: {} });

    // The component’s fields aren’t those of the entry, so their conditions aren’t looked up there
    draft.extraValues = {
      en: {
        ...titles('conditional', 'b', 'a'),
        'conditional.0.on': true,
        'conditional.1.on': false,
      },
    };

    sortDraftList({
      draft,
      keyPath: 'conditional',
      fieldConfig: /** @type {any} */ (fields.find(({ name }) => name === 'conditional')),
      locales: ['en'],
      shared: false,
      valueStoreKey: 'extraValues',
    });

    expect(read(draft.extraValues.en, 'conditional', 'title')).toEqual(['a', 'b']);
  });

  test('leaves a shared list alone without the default locale', () => {
    const values = { fr: titles('copied', 'b', 'a') };
    const draft = createDraft(structuredClone(values));

    sortDraftList({
      draft,
      keyPath: 'copied',
      fieldConfig: /** @type {any} */ (fields.find(({ name }) => name === 'copied')),
      locales: ['fr'],
      shared: true,
    });

    expect(draft.currentValues).toEqual(values);
  });
});

describe('isSharedList', () => {
  /**
   * Check a top-level field.
   * @param {string} keyPath Field name.
   * @returns {boolean} Result.
   */
  const check = (keyPath) =>
    isSharedList({
      fieldConfig: /** @type {any} */ (fields.find(({ name }) => name === keyPath)),
      getFieldArgs: { collectionName: 'posts', keyPath },
    });

  test('tells the lists whose items line up across the locales', () => {
    expect(check('copied')).toBe(true);
    expect(check('paired')).toBe(true);
    expect(check('own')).toBe(false);
    expect(check('plain')).toBe(false);
  });
});
