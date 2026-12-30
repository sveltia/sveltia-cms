import { describe, expect, test } from 'vitest';

import {
  fitIncludedItem,
  getFieldsetLoop,
  isFieldsetInclude,
  isValidFieldsetDepth,
} from './fieldset-include';

describe('isFieldsetInclude()', () => {
  test('tells an include from a field', () => {
    expect(isFieldsetInclude({ include: 'link' })).toBe(true);
    expect(isFieldsetInclude({ include: '' })).toBe(true);
    expect(isFieldsetInclude({ name: 'files', widget: 'custom', include: '*.pdf' })).toBe(false);
    expect(isFieldsetInclude({ include: ['link'] })).toBe(false);
    expect(isFieldsetInclude({ name: 'link' })).toBe(false);
    expect(isFieldsetInclude('link')).toBe(false);
    expect(isFieldsetInclude(null)).toBe(false);
    expect(isFieldsetInclude(undefined)).toBe(false);
  });
});

describe('fitIncludedItem()', () => {
  test('gives a type to a field going in an SEO field', () => {
    expect(fitIncludedItem({ name: 'note' }, { widget: 'seo' })).toEqual({
      name: 'note',
      widget: 'string',
    });
  });

  test('leaves anything else as it is', () => {
    const seo = { widget: 'seo' };
    const field = { name: 'note' };
    const typed = { name: 'note', widget: 'text' };
    const include = { include: 'link' };

    expect(fitIncludedItem(field, { widget: 'object' })).toBe(field);
    expect(fitIncludedItem(field, undefined)).toBe(field);
    expect(fitIncludedItem(typed, seo)).toBe(typed);
    expect(fitIncludedItem(include, seo)).toBe(include);
    expect(fitIncludedItem('title', seo)).toBe('title');
  });
});

describe('isValidFieldsetDepth()', () => {
  test('accepts an integer in the range only', () => {
    expect([2, 10].every((value) => isValidFieldsetDepth(value))).toBe(true);
    expect([1, 11, 2.5, '3', undefined].some((value) => isValidFieldsetDepth(value))).toBe(false);
  });
});

describe('getFieldsetLoop()', () => {
  test('returns the previous includes and the depths of the loop', () => {
    const entered = [
      { name: 'a', maxDepth: 2 },
      { name: 'a', maxDepth: 3 },
      { name: 'b', maxDepth: 4 },
    ];

    expect(getFieldsetLoop(entered, 'a', 5)).toEqual({
      previous: entered.slice(0, 2),
      loopDepths: [4, 5],
    });
  });

  test('returns nothing without a loop', () => {
    expect(getFieldsetLoop([{ name: 'a', maxDepth: 2 }], 'b', 5)).toEqual({
      previous: [],
      loopDepths: [],
    });
  });
});
