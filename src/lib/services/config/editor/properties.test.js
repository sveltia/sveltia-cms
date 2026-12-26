import { describe, expect, test } from 'vitest';

import {
  createPropertyList,
  customizeItem,
  getAvailableProperties,
  getItemName,
  getItemProperty,
  getUnusedOptions,
  isFieldItem,
  isPropertyList,
} from './properties';

const IMAGE_PROPERTIES = ['src', 'alt', 'title'];
const SEO_PROPERTIES = ['title', 'description', 'image', 'noindex'];

describe('isPropertyList()', () => {
  test('accepts a list of names and objects, or no list', () => {
    expect(isPropertyList(undefined)).toBe(true);
    expect(isPropertyList(['src', { name: 'alt' }])).toBe(true);
    expect(isPropertyList(true)).toBe(false);
    expect(isPropertyList(['src', 1])).toBe(false);
  });
});

describe('getItemProperty() and getItemName()', () => {
  test('tell the property from the name it’s saved under', () => {
    expect(getItemProperty('alt')).toBe('alt');
    expect(getItemName('alt')).toBe('alt');
    expect(getItemProperty({ name: 'alt' })).toBe('alt');
    expect(getItemProperty({ name: 'url', property: 'src' })).toBe('src');
    expect(getItemName({ name: 'url', property: 'src' })).toBe('url');
    expect(getItemName({ property: 'src' })).toBe('src');
    expect(getItemProperty({})).toBe('');
    expect(getItemName({})).toBe('');
    expect(getItemName({ include: 'social' })).toBe('social');
  });
});

describe('isFieldItem()', () => {
  test('tells a field or a fieldset from a property', () => {
    expect(isFieldItem({ name: 'creator', widget: 'string' })).toBe(true);
    expect(isFieldItem({ include: 'social' })).toBe(true);
    expect(isFieldItem({ name: 'metaTitle', property: 'title' })).toBe(false);
    expect(isFieldItem('title')).toBe(false);
  });
});

describe('getUnusedOptions()', () => {
  test('lists the options another property of an SEO field is for', () => {
    expect(getUnusedOptions({ name: 'metaTitle', property: 'title' }, SEO_PROPERTIES)).toEqual([
      'fields',
      'media_folder',
      'public_folder',
    ]);
    expect(getUnusedOptions({ name: 'image' }, SEO_PROPERTIES)).toEqual(['length', 'fallback']);
    expect(getUnusedOptions({ name: 'alt' }, IMAGE_PROPERTIES)).toEqual([]);
  });
});

describe('getUnusedOptions() for a DateTime field', () => {
  test('hides the time zone choices from the date', () => {
    const properties = ['datetime', 'timezone'];

    expect(getUnusedOptions('datetime', properties)).toEqual(['options']);
    expect(getUnusedOptions({ name: 'tz', property: 'timezone' }, properties)).toEqual([]);
  });
});

describe('getAvailableProperties()', () => {
  test('leaves out those in the list, also under another name', () => {
    expect(
      getAvailableProperties([{ name: 'url', property: 'src' }, 'alt'], ['src', 'alt', 'title']),
    ).toEqual(['title']);
  });
});

describe('createPropertyList()', () => {
  test('starts with the image itself', () => {
    expect(createPropertyList('alt', IMAGE_PROPERTIES)).toEqual(['src', 'alt']);
    expect(createPropertyList('src', IMAGE_PROPERTIES)).toEqual(['src']);
  });

  test('starts with the date for a DateTime field', () => {
    const properties = ['datetime', 'timezone'];

    expect(createPropertyList('timezone', properties)).toEqual(['datetime', 'timezone']);
    expect(createPropertyList('datetime', properties)).toEqual(['datetime']);
  });

  test('keeps the default properties of an SEO field', () => {
    expect(createPropertyList('noindex', SEO_PROPERTIES)).toEqual([
      'title',
      'description',
      'noindex',
    ]);
    expect(createPropertyList('title', SEO_PROPERTIES)).toEqual(['title', 'description']);
  });
});

describe('customizeItem()', () => {
  test('turns a name into an object and back', () => {
    expect(customizeItem('alt', true)).toEqual({ name: 'alt' });
    expect(customizeItem({ name: 'text', property: 'alt', required: true }, false)).toBe('alt');
  });

  test('keeps an object without a name', () => {
    const item = { required: true };

    expect(customizeItem(item, false)).toBe(item);
  });
});
