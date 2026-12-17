import { describe, expect, test } from 'vitest';

import {
  createPropertyList,
  customizeItem,
  getAvailableProperties,
  getItemName,
  getItemProperty,
  isPropertyList,
} from './properties';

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
    expect(createPropertyList('alt')).toEqual(['src', 'alt']);
    expect(createPropertyList('src')).toEqual(['src']);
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
