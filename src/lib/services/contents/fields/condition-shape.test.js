import { describe, expect, test } from 'vitest';

import {
  getConditionRules,
  getConditionShapeError,
  hasAnyCondition,
  hasCondition,
} from './condition-shape';

describe('getConditionShapeError', () => {
  test.each([
    { field: 'a', eq: false },
    { field: 'a', value: ['b'] },
    { field: 'a', pattern: '^b' },
    { all: [{ field: 'a', eq: 1 }] },
    { any: [{ field: 'a', empty: true }] },
  ])('accepts %j', (condition) => {
    expect(getConditionShapeError(condition)).toBeUndefined();
  });

  test.each([
    [[{ field: 'a', eq: 1 }], 'condition_list'],
    ['a', null],
    [1, null],
    [{ all: [], any: [] }, 'condition_all_and_any'],
    [{ all: [{ field: 'a', eq: 1 }], field: 'a' }, 'condition_mixed'],
    [{ any: [{ field: 'a', eq: 1 }], eq: 1 }, 'condition_mixed'],
    [{ all: 'a' }, null],
    [{ all: [] }, 'condition_empty_list'],
    [{ all: [{ any: [] }] }, 'condition_nested'],
    [{ all: [{ all: [] }] }, 'condition_nested'],
    [{ all: [[{ field: 'a', eq: 1 }]] }, 'condition_nested'],
    [{ all: ['a'] }, null],
    [{ eq: 1 }, 'condition_no_field'],
    [{ field: '', eq: 1 }, 'condition_no_field'],
    [{ field: 1, eq: 1 }, 'condition_no_field'],
    [{ any: [{ eq: 1 }] }, 'condition_no_field'],
  ])('reports %j', (condition, strKey) => {
    expect(getConditionShapeError(condition)?.strKey).toBe(strKey);
  });

  test('names the field of a rule without an operator', () => {
    expect(getConditionShapeError({ field: 'a' })).toEqual({
      strKey: 'condition_no_operator',
      field: 'a',
    });
    expect(getConditionShapeError({ all: [{ field: 'a', eq: 1 }, { field: 'b' }] })).toEqual({
      strKey: 'condition_no_operator',
      field: 'b',
    });
  });
});

describe('getConditionRules', () => {
  const rule = { field: 'a', eq: 1 };

  test('wraps a single rule, and tells `all` and `any` apart', () => {
    expect(getConditionRules(rule)).toEqual({ rules: [rule], any: false });
    expect(getConditionRules({ all: [rule] })).toEqual({ rules: [rule], any: false });
    expect(getConditionRules({ any: [rule] })).toEqual({ rules: [rule], any: true });
  });
});

describe('hasAnyCondition', () => {
  const condition = { field: 'a', eq: 1 };

  test('finds a condition at any depth', () => {
    const fields = [
      [{ name: 'a', condition }],
      [{ name: 'a', widget: 'object', fields: [{ name: 'b', condition }] }],
      [{ name: 'a', widget: 'list', field: { name: 'b', condition } }],
      [{ name: 'a', widget: 'list', types: [{ name: 't', fields: [{ name: 'b', condition }] }] }],
    ];

    fields.forEach((item) => {
      expect(hasAnyCondition(/** @type {any} */ (item))).toBe(true);
      // Cached
      expect(hasAnyCondition(/** @type {any} */ (item))).toBe(true);
    });
  });

  test('returns false without one', () => {
    expect(hasAnyCondition(undefined)).toBe(false);
    expect(
      hasAnyCondition([
        { name: 'a', widget: 'object', fields: [{ name: 'b' }] },
        /** @type {any} */ ({ name: 'c', widget: 'list', types: [{ name: 't' }, null] }),
        /** @type {any} */ (null),
      ]),
    ).toBe(false);
  });
});

describe('hasCondition', () => {
  test('tells whether a field has the option itself, well formed or not', () => {
    expect(hasCondition({ name: 'a', condition: { field: 'b', eq: 1 } })).toBe(true);
    expect(hasCondition(/** @type {any} */ ({ name: 'a', condition: null }))).toBe(true);
    expect(hasCondition({ name: 'a' })).toBe(false);
    expect(hasCondition(undefined)).toBe(false);
  });
});
