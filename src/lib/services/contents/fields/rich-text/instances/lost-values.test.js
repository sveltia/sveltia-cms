import { describe, expect, test } from 'vitest';

import { isBlank, losesValues } from './lost-values';

describe('isBlank()', () => {
  test('takes a value holding nothing as blank', () => {
    expect([undefined, null, '', [], {}, { a: [''] }].every(isBlank)).toBe(true);
    expect([0, false, 'a', ['a'], new Date(0)].some(isBlank)).toBe(false);
  });
});

describe('losesValues()', () => {
  test('finds nothing when values are only added, changed or blank', () => {
    expect(losesValues({ a: 'x', b: { c: '' }, d: [1] }, { a: 'y', d: [2, 3], e: 1 })).toBe(false);
  });

  test('finds a nested property or list item that’s gone', () => {
    expect(losesValues({ a: { b: 'x', c: 'y' } }, { a: { b: 'x' } })).toBe(true);
    expect(losesValues({ a: ['x', 'y'] }, { a: ['x'] })).toBe(true);
    expect(losesValues({ a: false }, {})).toBe(true);
  });
});
