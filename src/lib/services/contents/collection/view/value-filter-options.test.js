import { describe, expect, it } from 'vitest';

import { isValueFilter, isValueFilterField } from './value-filter-options';

describe('Test isValueFilter()', () => {
  it('should accept an item with nothing but a field to filter by', () => {
    expect(isValueFilter({ field: 'category' })).toBe(true);
    expect(isValueFilter({ name: 'category', label: 'Category', field: 'category' })).toBe(true);
    // An option set to `undefined`, which only the JS API can do, is as good as none
    expect(isValueFilter({ field: 'category', pattern: undefined, eq: undefined })).toBe(true);
  });

  it('should reject a fixed filter', () => {
    expect(isValueFilter({ field: 'featured', pattern: true })).toBe(false);
    expect(isValueFilter({ field: 'featured', pattern: false })).toBe(false);
    expect(isValueFilter({ field: 'title', pattern: '' })).toBe(false);
    expect(isValueFilter({ field: 'date', gte: '{{today}}' })).toBe(false);
    expect(isValueFilter({ field: 'title', empty: false })).toBe(false);
  });

  it('should reject an item without a valid field', () => {
    expect(isValueFilter({})).toBe(false);
    expect(isValueFilter({ label: 'Empty' })).toBe(false);
    expect(isValueFilter({ field: '' })).toBe(false);
    expect(isValueFilter({ field: 123 })).toBe(false);
  });

  it('should reject a non-object', () => {
    expect(isValueFilter(undefined)).toBe(false);
    expect(isValueFilter(null)).toBe(false);
    expect(isValueFilter('category')).toBe(false);
    expect(isValueFilter([{ field: 'category' }])).toBe(false);
  });
});

describe('Test isValueFilterField()', () => {
  it('should accept a field with a type whose values can be offered', () => {
    ['boolean', 'relation', 'select', 'string', 'list'].forEach((widget) => {
      expect(isValueFilterField(/** @type {any} */ ({ name: 'field', widget }))).toBe(true);
    });
  });

  it('should treat a field without a widget as a String field', () => {
    expect(isValueFilterField({ name: 'title' })).toBe(true);
  });

  it('should reject a field with another type', () => {
    ['text', 'markdown', 'number', 'datetime', 'image', 'object', 'custom'].forEach((widget) => {
      expect(isValueFilterField(/** @type {any} */ ({ name: 'field', widget }))).toBe(false);
    });
  });

  it('should reject a List field with subfields', () => {
    const subField = { name: 'value', widget: 'string' };

    [{ field: subField }, { fields: [subField] }, { types: [{ name: 'type' }] }].forEach(
      (options) => {
        expect(
          isValueFilterField(/** @type {any} */ ({ name: 'list', widget: 'list', ...options })),
        ).toBe(false);
      },
    );
  });
});
