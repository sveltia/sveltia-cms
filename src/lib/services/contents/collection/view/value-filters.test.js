import { beforeEach, describe, expect, test, vi } from 'vitest';

import { selectedCollection } from '$lib/services/contents/collection';
import { getField } from '$lib/services/contents/entry/fields';
import { getFieldOptions } from '$lib/services/contents/fields/relation/helpers/field-options';

import {
  clearFilters,
  filterEntriesByValues,
  getChoiceLabel,
  getSelectedChoices,
  getValueFilterChoices,
  getValueFilterFields,
  isValueSelected,
  MAX_SUBMENU_CHOICES,
  setValueFilter,
  toggleValueFilter,
  valueFilterFields,
} from './value-filters';

/**
 * @import { Entry, InternalEntryCollection } from '$lib/types/private';
 */

vi.mock('@sveltia/i18n', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  _: vi.fn((key) => `t:${key}`),
}));

vi.mock('$lib/services/contents/collection', () => ({
  selectedCollection: { current: undefined },
}));

vi.mock('$lib/services/contents/collection/view/sort-keys', () => ({
  getSortKeyLabel: vi.fn(({ key }) => `Label of ${key}`),
}));

vi.mock('$lib/services/contents/entry/fields', () => ({
  getField: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/view/values', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getListedEntryValue: vi.fn(({ entry, key }) => entry.values[key]),
}));

vi.mock('$lib/services/contents/fields/relation/helpers/field-options', () => ({
  getFieldOptions: vi.fn(() => []),
}));

/** @type {Record<string, any>} */
const fields = {
  tags: { name: 'tags', widget: 'list' },
  color: {
    name: 'color',
    widget: 'select',
    options: [
      { label: 'Red', value: 'r' },
      { label: 'Green', value: 'g' },
      { label: 'Green again', value: 'g' },
      { label: 'Blue', value: 'b' },
    ],
  },
  level: { name: 'level', widget: 'select', options: [3, 1, 2] },
  unset: {
    name: 'unset',
    widget: 'select',
    options: [{ label: 'None', value: null }, 'a'],
  },
  plain: { name: 'plain', widget: 'select', options: [null, 'a'] },
  blank: {
    name: 'blank',
    widget: 'select',
    options: [{ label: 'Blank', value: '' }, 'a'],
  },
  draft: { name: 'draft', widget: 'boolean' },
  author: { name: 'author', widget: 'relation', collection: 'authors' },
  title: { name: 'title' },
  body: { name: 'body', widget: 'markdown' },
};

/**
 * Create a collection with the given `view_filters`.
 * @param {any} [viewFilters] Option.
 * @returns {InternalEntryCollection} Collection.
 */
const createCollection = (viewFilters = Object.keys(fields).map((field) => ({ field }))) =>
  /** @type {any} */ ({
    name: 'posts',
    _type: 'entry',
    _i18n: { defaultLocale: 'en' },
    view_filters: viewFilters,
  });

/**
 * Create entries from their values.
 * @param {...Record<string, any>} values Values of each entry.
 * @returns {Entry[]} Entries.
 */
const createEntries = (...values) =>
  /** @type {any} */ (values.map((value, index) => ({ id: String(index), values: value })));

/**
 * Get the choices for a field.
 * @param {string} field Field name.
 * @param {Entry[]} entries Entries.
 * @returns {any[]} Choices.
 */
const getChoices = (field, entries) =>
  getValueFilterChoices({
    entries,
    collection: createCollection(),
    valueFilter: { field, label: field, fieldConfig: fields[field] },
  });

/**
 * Get the IDs of entries.
 * @param {Entry[]} entries Entries.
 * @returns {string[]} IDs.
 */
const ids = (entries) => entries.map(({ id }) => id);

beforeEach(() => {
  vi.mocked(getField).mockImplementation(({ keyPath }) => fields[keyPath]);
  selectedCollection.current = undefined;
});

describe('getValueFilterFields()', () => {
  test('returns the usable value filters, labelled', () => {
    const collection = createCollection([
      { field: 'tags' },
      { field: 'color', label: 'Colour' },
      { field: 'color', label: 'Repeated' },
      { field: 'missing' },
      { field: 'body' },
      { field: 'title', pattern: 'x' },
      { field: 'draft', eq: true },
    ]);

    expect(getValueFilterFields(collection)).toEqual([
      { field: 'tags', label: 'Label of tags', fieldConfig: fields.tags },
      { field: 'color', label: 'Colour', fieldConfig: fields.color },
    ]);
  });

  test('supports the object format', () => {
    const collection = createCollection({ filters: [{ field: 'title' }] });

    expect(getValueFilterFields(collection).map(({ field }) => field)).toEqual(['title']);
  });
});

describe('getValueFilterChoices()', () => {
  test('returns nothing without entries', () => {
    expect(getChoices('title', [])).toEqual([]);
  });

  test('collects each item of multiple values, with the null choice last', () => {
    const entries = createEntries(
      { tags: ['zeta', 'alpha', ''] },
      { tags: ['alpha'] },
      { tags: [] },
      {},
    );

    expect(getChoices('tags', entries)).toEqual([
      { key: 'alpha', value: 'alpha', label: 'alpha' },
      { key: 'zeta', value: 'zeta', label: 'zeta' },
      { key: '', value: null, label: '' },
    ]);
  });

  test('merges a number with its string form and stringifies other types', () => {
    const entries = createEntries(
      { title: 1 },
      { title: '1' },
      { title: new Date(0) },
      { title: null },
      { title: '' },
    );

    expect(getChoices('title', entries)).toEqual([
      { key: '1', value: 1, label: '1' },
      { key: String(new Date(0)), value: String(new Date(0)), label: String(new Date(0)) },
      { key: '', value: null, label: '' },
    ]);
  });

  test('follows the option order of a Select field, with other values last', () => {
    const entries = createEntries(
      { color: 'z' },
      { color: 'b' },
      { color: 'a' },
      { color: 'g' },
      { color: 'r' },
      {},
    );

    expect(getChoices('color', entries)).toEqual([
      { key: 'r', value: 'r', label: 'Red' },
      { key: 'g', value: 'g', label: 'Green' },
      { key: 'b', value: 'b', label: 'Blue' },
      { key: 'a', value: 'a', label: 'a' },
      { key: 'z', value: 'z', label: 'z' },
      { key: '', value: null, label: '' },
    ]);
  });

  test('supports plain Select options and string values of numbers', () => {
    const entries = createEntries({ level: '2' }, { level: 3 }, { level: 1 });

    expect(getChoices('level', entries)).toEqual([
      { key: '3', value: 3, label: '3' },
      { key: '1', value: 1, label: '1' },
      { key: '2', value: '2', label: '2' },
    ]);
  });

  test.each(['unset', 'blank'])('labels the null choice with the %s option', (field) => {
    const entries = createEntries({ [field]: 'a' }, { [field]: null }, { [field]: '' });

    expect(getChoices(field, entries)).toEqual([
      { key: 'a', value: 'a', label: 'a' },
      { key: '', value: null, label: field === 'unset' ? 'None' : 'Blank' },
    ]);
  });

  test('leaves the null choice of a Select option without a label to the UI', () => {
    expect(getChoices('plain', createEntries({ plain: 'a' }, { plain: null }))).toEqual([
      { key: 'a', value: 'a', label: 'a' },
      { key: '', value: null, label: '' },
    ]);
  });

  test('lists true before false for a Boolean field', () => {
    const entries = createEntries(
      {},
      { draft: 'maybe' },
      { draft: false },
      { draft: 'true' },
      { draft: true },
    );

    expect(getChoices('draft', entries)).toEqual([
      { key: 'true', value: true, label: 'true' },
      { key: 'false', value: false, label: 'false' },
      { key: 'maybe', value: 'maybe', label: 'maybe' },
      { key: '', value: null, label: '' },
    ]);
  });

  test('resolves Relation labels once, keeping unresolved values', () => {
    vi.mocked(getFieldOptions).mockReturnValue(
      /** @type {any} */ ([
        { value: '1', label: 'Zed' },
        { value: 'amy', label: 'Amy' },
      ]),
    );

    const entries = createEntries(
      { author: 1 },
      { author: 'amy' },
      { author: 'gone' },
      { author: 'amy' },
      {},
    );

    expect(getChoices('author', entries)).toEqual([
      { key: 'amy', value: 'amy', label: 'Amy' },
      { key: 'gone', value: 'gone', label: 'gone' },
      { key: '1', value: 1, label: 'Zed' },
      { key: '', value: null, label: '' },
    ]);
    expect(getFieldOptions).toHaveBeenCalledTimes(1);
    expect(getFieldOptions).toHaveBeenCalledWith(
      expect.objectContaining({ locale: 'en', fieldConfig: fields.author }),
    );
  });
});

describe('filterEntriesByValues()', () => {
  const entries = createEntries(
    { tags: ['a', 'b'], title: 1 },
    { tags: ['b'], title: '2' },
    { tags: [], title: '1' },
    { tags: ['c'] },
  );

  /**
   * Filter the entries.
   * @param {any} valueFilters Picked values.
   * @returns {string[]} IDs of the matched entries.
   */
  const filter = (valueFilters) =>
    ids(filterEntriesByValues(entries, createCollection(), valueFilters));

  test('returns the same array when nothing applies', () => {
    const collection = createCollection();

    /** @type {any[]} */ ([
      undefined,
      {},
      { tags: [] },
      { body: ['x'] },
      { tags: ['gone'] },
    ]).forEach((valueFilters) => {
      expect(filterEntriesByValues(entries, collection, valueFilters)).toBe(entries);
    });
  });

  test('matches any value of a field', () => {
    expect(filter({ tags: ['a', 'c'] })).toEqual(['0', '3']);
  });

  test('matches every field', () => {
    expect(filter({ tags: ['b'], title: ['1'] })).toEqual(['0']);
  });

  test('matches numbers and strings alike', () => {
    expect(filter({ title: [1] })).toEqual(['0', '2']);
  });

  test('matches entries without a value', () => {
    expect(filter({ tags: [null] })).toEqual(['2']);
    expect(filter({ title: [null] })).toEqual(['3']);
  });

  test('ignores a stale value along with a live one, or on its own', () => {
    expect(filter({ tags: ['gone', 'c'] })).toEqual(['3']);
    expect(filter({ tags: ['gone'], title: ['2'] })).toEqual(['1']);
  });

  test('keeps a filter whose values are only in the unfiltered entries', () => {
    const collection = createCollection();
    const subset = entries.slice(0, 2);

    expect(filterEntriesByValues(subset, collection, { tags: ['c'] }, entries)).toEqual([]);
    expect(filterEntriesByValues(subset, collection, { tags: ['c'] })).toBe(subset);
  });

  test('can be applied to a field named after a prototype member', () => {
    /** @type {any} */ (fields).constructor = { name: 'constructor' };

    const collection = createCollection([{ field: 'constructor' }]);
    const list = createEntries({ constructor: 'x' });

    expect(filterEntriesByValues(list, collection, {})).toBe(list);
    delete (/** @type {any} */ (fields).constructor);
  });
});

describe('toggleValueFilter() and isValueSelected()', () => {
  test('adds and removes values, dropping empty fields and the property', () => {
    const view = /** @type {any} */ ({ type: 'list' });
    const one = toggleValueFilter(view, 'tags', 'a');
    const two = toggleValueFilter(one, 'title', 1);

    expect(one).toEqual({ type: 'list', valueFilters: { tags: ['a'] } });
    expect(two.valueFilters).toEqual({ tags: ['a'], title: [1] });
    expect(isValueSelected(two, 'title', '1')).toBe(true);
    expect(isValueSelected(two, 'title', null)).toBe(false);
    expect(isValueSelected(view, 'title', 1)).toBe(false);

    const three = toggleValueFilter(two, 'title', '1');

    expect(three.valueFilters).toEqual({ tags: ['a'] });
    expect(toggleValueFilter(three, 'tags', 'b').valueFilters).toEqual({ tags: ['a', 'b'] });
    expect(toggleValueFilter(three, 'tags', 'a')).toEqual({ type: 'list' });
    expect(view).toEqual({ type: 'list' });
  });
});

describe('setValueFilter()', () => {
  test('replaces the values of a field, dropping an empty field and the property', () => {
    const view = /** @type {any} */ ({ type: 'list', valueFilters: { tags: ['a'] } });
    const two = setValueFilter(view, 'title', [1, null]);

    expect(two).toEqual({ type: 'list', valueFilters: { tags: ['a'], title: [1, null] } });
    expect(setValueFilter(two, 'tags', ['b']).valueFilters).toEqual({
      tags: ['b'],
      title: [1, null],
    });
    expect(setValueFilter(two, 'title', []).valueFilters).toEqual({ tags: ['a'] });
    expect(setValueFilter(view, 'tags', [])).toEqual({ type: 'list' });
    expect(setValueFilter({ type: 'list' }, 'tags', [])).toEqual({ type: 'list' });
    expect(view).toEqual({ type: 'list', valueFilters: { tags: ['a'] } });
  });
});

describe('getSelectedChoices()', () => {
  test('gets the picked choices, ignoring values that aren’t among them', () => {
    const menu = /** @type {any} */ ({
      field: 'n',
      choices: [{ value: 1 }, { value: 2 }, { value: null }],
    });

    expect(getSelectedChoices({ valueFilters: { n: ['1', null, 'gone'] } }, menu)).toEqual([
      { value: 1 },
      { value: null },
    ]);
    expect(getSelectedChoices({}, menu)).toEqual([]);
  });
});

describe('getChoiceLabel()', () => {
  const boolean = /** @type {any} */ ({ fieldConfig: { widget: 'boolean' } });
  const string = /** @type {any} */ ({ fieldConfig: {} });

  test('localizes Boolean and unlabelled empty values', () => {
    expect(getChoiceLabel(boolean, { key: 'true', value: true, label: 'true' })).toBe(
      't:boolean.true',
    );
    expect(getChoiceLabel(boolean, { key: 'false', value: false, label: 'false' })).toBe(
      't:boolean.false',
    );
    expect(getChoiceLabel(boolean, { key: 'maybe', value: 'maybe', label: 'maybe' })).toBe('maybe');
    expect(getChoiceLabel(string, { key: '', value: null, label: '' })).toBe('t:sort_keys.none');
    expect(getChoiceLabel(string, { key: '', value: null, label: 'Unsorted' })).toBe('Unsorted');
    expect(getChoiceLabel(string, { key: 'true', value: true, label: 'true' })).toBe('true');
  });

  test('has a limit for the choices listed in a submenu', () => {
    expect(MAX_SUBMENU_CHOICES).toBe(20);
  });
});

describe('clearFilters()', () => {
  test('empties the fixed filters and drops the value filters', () => {
    const view = /** @type {any} */ ({
      type: 'grid',
      filters: [{ field: 'draft', pattern: true }],
      valueFilters: { tags: ['a'] },
    });

    expect(clearFilters(view)).toStrictEqual({ type: 'grid', filters: [] });
  });
});

describe('valueFilterFields', () => {
  test('is empty without an entry collection', () => {
    expect(valueFilterFields.current).toEqual([]);
  });
});

describe('valueFilterFields of a selected collection', () => {
  test.each([
    ['entry', 1],
    ['file', 0],
  ])('has the value filters of an entry collection only: %s', async (type, count) => {
    vi.resetModules();

    const { selectedCollection: selected } = await import('$lib/services/contents/collection');
    const { getField: getFieldMock } = await import('$lib/services/contents/entry/fields');

    vi.mocked(getFieldMock).mockImplementation(({ keyPath }) => fields[keyPath]);
    selected.current = /** @type {any} */ ({
      ...createCollection([{ field: 'tags' }]),
      _type: type,
    });

    const module = await import('./value-filters');

    expect(module.valueFilterFields.current).toHaveLength(count);
  });
});
