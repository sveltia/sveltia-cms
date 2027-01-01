import { describe, expect, test } from 'vitest';

import {
  hasNestedInternalProp,
  INTERNAL_PROP_PREFIX,
  isInternalPropKey,
} from '$lib/services/contents/fields/internal-props';

describe('INTERNAL_PROP_PREFIX', () => {
  test('is the prefix of the internal properties', () => {
    expect(INTERNAL_PROP_PREFIX).toBe('__sc_');
  });
});

describe('isInternalPropKey', () => {
  test('matches a name with the prefix', () => {
    expect(isInternalPropKey('__sc_item_id')).toBe(true);
    expect(isInternalPropKey('__sc_component_name')).toBe(true);
  });

  test('does not match any other name', () => {
    expect(isInternalPropKey('title')).toBe(false);
    expect(isInternalPropKey('item__sc_id')).toBe(false);
    expect(isInternalPropKey('')).toBe(false);
  });
});

describe('hasNestedInternalProp', () => {
  test('finds a nested internal property at any depth, including in lists', () => {
    expect(hasNestedInternalProp({ a: { __sc_x: 1 } })).toBe(true);
    expect(hasNestedInternalProp({ a: { b: [[{ __sc_x: 1 }]] } })).toBe(true);
    expect(hasNestedInternalProp([{ __sc_x: 1 }])).toBe(true);
  });

  test('ignores the top-level properties and any other content', () => {
    expect(hasNestedInternalProp({ __sc_x: 'a', b: '__sc_y', c: [null, new Date()] })).toBe(false);
    expect(hasNestedInternalProp(null)).toBe(false);
    expect(hasNestedInternalProp(undefined)).toBe(false);
  });

  test('searches a value referring back to itself once', () => {
    /** @type {Record<string, any>} */
    const value = { name: 'a' };

    value.self = value;

    expect(hasNestedInternalProp({ value })).toBe(false);
  });
});
