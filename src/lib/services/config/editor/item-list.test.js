import { describe, expect, test, vi } from 'vitest';

import {
  canSwitchItem,
  createListItem,
  fromWrappedList,
  getListItemName,
  isEmptyOption,
  isItemList,
  switchItem,
  toWrappedList,
} from './item-list';

const { SCHEMA } = vi.hoisted(() => ({
  SCHEMA: {
    definitions: {
      EditorPreviewSize: {
        type: 'object',
        properties: { label: { type: 'string' }, width: { type: 'number' } },
        required: ['label', 'width'],
      },
      RelationFieldFilterOptions: {
        type: 'object',
        properties: { field: { type: 'string' }, values: { type: 'array', items: {} } },
        required: ['field', 'values'],
      },
    },
  },
}));

vi.mock('$lib/services/config/schema/loader', () => ({
  getRawConfigSchema: vi.fn().mockReturnValue(SCHEMA),
}));

describe('isItemList()', () => {
  test('takes a list left out or of objects', () => {
    expect(isItemList(undefined, false)).toBe(true);
    expect(isItemList([], false)).toBe(true);
    expect(isItemList([{ label: 'a' }], false)).toBe(true);
  });

  test('takes strings only if the list does', () => {
    expect(isItemList(['title', { field: 'date' }], true)).toBe(true);
    expect(isItemList(['title'], false)).toBe(false);
  });

  test('refuses other values', () => {
    expect(isItemList('title', true)).toBe(false);
    expect(isItemList({}, true)).toBe(false);
    expect(isItemList([1], true)).toBe(false);
    expect(isItemList([null], false)).toBe(false);
    expect(isItemList([[]], false)).toBe(false);
  });
});

describe('getListItemName()', () => {
  test('gets the string itself', () => {
    expect(getListItemName('title', 'field')).toBe('title');
    expect(getListItemName('', 'field')).toBeUndefined();
  });

  test('gets the label, name or naming property of an object', () => {
    expect(getListItemName({ label: 'Phone', width: 390 }, 'label')).toBe('Phone');
    expect(getListItemName({ name: 'images', media_folder: '/a' }, 'media_folder')).toBe('images');
    expect(getListItemName({ path: 'news' }, 'path')).toBe('news');
    expect(getListItemName({ field: '' }, 'field')).toBeUndefined();
    expect(getListItemName({ field: 5 }, 'field')).toBeUndefined();
    expect(getListItemName({})).toBeUndefined();
  });
});

describe('createListItem()', () => {
  test('creates an empty string for a list taking strings', () => {
    expect(createListItem('EditorPreviewSize', true)).toBe('');
  });

  test('creates an object with its required options, empty', () => {
    expect(createListItem('EditorPreviewSize', false)).toEqual({ label: '', width: 0 });
  });

  test('leaves out a required list, so validation reports it', () => {
    expect(createListItem('RelationFieldFilterOptions', false)).toEqual({ field: '' });
  });
});

describe('canSwitchItem()', () => {
  test('lets a string or an object with only its name be switched', () => {
    expect(canSwitchItem('title', 'field')).toBe(true);
    expect(canSwitchItem({ field: 'title' }, 'field')).toBe(true);
    expect(canSwitchItem({}, 'field')).toBe(true);
  });

  test('keeps an object with other options or a name of another type', () => {
    expect(canSwitchItem({ field: 'title', label: 'Title' }, 'field')).toBe(false);
    expect(canSwitchItem({ label: 'Title' }, 'field')).toBe(false);
    expect(canSwitchItem({ field: 5 }, 'field')).toBe(false);
  });
});

describe('a string standing for more than one property', () => {
  const keys = ['label', 'value'];

  test('is switched only if the properties are all there and equal', () => {
    expect(canSwitchItem('a', 'label', keys)).toBe(true);
    expect(canSwitchItem({ label: 'a', value: 'a' }, 'label', keys)).toBe(true);
    expect(canSwitchItem({ label: '', value: '' }, 'label', keys)).toBe(true);
    expect(canSwitchItem({ label: 'A', value: 'a' }, 'label', keys)).toBe(false);
    expect(canSwitchItem({ label: 'a' }, 'label', keys)).toBe(false);
    expect(canSwitchItem({ label: 'a', value: 'a', other: 'a' }, 'label', keys)).toBe(false);
  });

  test('gives each property the string, and back', () => {
    expect(switchItem('a', 'label', true, keys)).toEqual({ label: 'a', value: 'a' });
    expect(switchItem({ label: 'a', value: 'a' }, 'label', false, keys)).toBe('a');
  });
});

describe('switchItem()', () => {
  test('switches between a name and an object', () => {
    expect(switchItem('title', 'field', true)).toEqual({ field: 'title' });
    expect(switchItem('', 'field', true)).toEqual({ field: '' });
    expect(switchItem({ field: 'title' }, 'field', false)).toBe('title');
    expect(switchItem({}, 'field', false)).toBe('');
  });

  test('keeps an item already of the kind asked for', () => {
    const item = { field: 'title' };

    expect(switchItem(item, 'field', true)).toBe(item);
    expect(switchItem('title', 'field', false)).toBe('title');
  });
});

describe('isEmptyOption()', () => {
  test('tells a value holding nothing', () => {
    [undefined, null, '', [], {}, { a: [], b: null, c: {} }].forEach((value) => {
      expect(isEmptyOption(value)).toBe(true);
    });
    [0, false, 'a', ['a'], { a: 'b' }].forEach((value) => {
      expect(isEmptyOption(value)).toBe(false);
    });
  });
});

describe('wrapped lists', () => {
  const filters = { listKey: 'filters', stringList: false, nameKey: 'field' };
  const sortable = { listKey: 'fields', stringList: true, nameKey: 'field' };

  test('carries the items into an object', () => {
    const list = [{ field: 'year', eq: '2024' }];

    expect(toWrappedList(list, filters)).toEqual({ value: { filters: list }, lossless: true });
    expect(toWrappedList(undefined, filters)).toEqual({ value: { filters: [] }, lossless: true });
  });

  test('carries the names into a list of strings, telling if an item had more', () => {
    expect(toWrappedList(['title', { field: 'date' }, ''], sortable)).toEqual({
      value: { fields: ['title', 'date'] },
      lossless: true,
    });
    expect(toWrappedList([{ field: 'date', default_sort: 'desc' }], sortable)).toEqual({
      value: { fields: ['date'] },
      lossless: false,
    });
    expect(toWrappedList([{}], sortable)).toEqual({ value: { fields: [] }, lossless: false });
  });

  test('takes the list out of an object holding nothing else', () => {
    const list = [{ field: 'title' }];

    expect(fromWrappedList({ filters: list, default: '' }, filters)).toEqual({
      value: list,
      lossless: true,
    });
    expect(fromWrappedList({ fields: ['title'] }, sortable)).toEqual({
      value: ['title'],
      lossless: true,
    });
    expect(fromWrappedList({ filters: [] }, filters)).toEqual({ value: undefined, lossless: true });
    expect(fromWrappedList({}, filters)).toEqual({ value: undefined, lossless: true });
  });

  test('tells when something would be lost', () => {
    expect(fromWrappedList({ filters: [{ field: 'a' }], default: 'a' }, filters).lossless).toBe(
      false,
    );
    expect(fromWrappedList({ filters: 'a' }, filters)).toEqual({
      value: undefined,
      lossless: false,
    });
  });
});
