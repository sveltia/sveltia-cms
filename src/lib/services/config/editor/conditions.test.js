import { describe, expect, test } from 'vitest';

import {
  addRule,
  deleteRule,
  getOperatorOptions,
  getRuleOperator,
  getValueInput,
  parseCondition,
  setCombinator,
  setRuleOperator,
  setRuleValue,
} from './conditions';

describe('parseCondition', () => {
  test('gets no rules without a condition', () => {
    expect(parseCondition(undefined)).toEqual({ rules: [], combinator: 'all' });
  });

  test('gets the rules as they’re written', () => {
    const rule = { field: 'a', eq: 1 };
    const rules = [rule, { field: '' }];

    expect(parseCondition(rule)).toEqual({ rules: [rule], combinator: 'all' });
    expect(parseCondition({ all: rules })).toEqual({ rules, combinator: 'all' });
    expect(parseCondition({ any: [rule] })).toEqual({ rules: [rule], combinator: 'any' });
  });

  test.each([
    { field: 'a' },
    { field: 'a', eq: '' },
    { field: 'a', ne: false },
    { field: 'a', lte: 2 },
    { field: 'a', in: [] },
    { field: 'a', in: ['x', 2, true] },
    { field: 'a', not_in: ['x'] },
    { field: 'a', empty: false },
    { field: 'a', pattern: '^x' },
    { field: 'a', value: 'x' },
    { field: 'a', value: ['x'] },
    { field: 'a', eq: undefined, ne: 1 },
  ])('can show %o', (rule) => {
    expect(parseCondition(rule)).toBeDefined();
  });

  test.each([
    null,
    'a',
    [],
    {},
    { eq: 1 },
    { field: 1, eq: 1 },
    { field: 'a', eq: null },
    { field: 'a', eq: ['x'] },
    { field: 'a', eq: {} },
    { field: 'a', in: 'x' },
    { field: 'a', in: [''] },
    { field: 'a', in: [' x'] },
    { field: 'a', in: ['x\ny'] },
    { field: 'a', in: [null] },
    { field: 'a', value: [{}] },
    { field: 'a', empty: 'yes' },
    { field: 'a', eq: 1, ne: 2 },
    { field: 'a', eq: 1, value: 2 },
    { field: 'a', eq: 1, extra: true },
    { all: [] },
    { all: 'x' },
    { all: [null] },
    { all: [{ all: [] }] },
    { all: [{ field: 'a' }], any: [{ field: 'b' }] },
    { all: [{ field: 'a' }], field: 'b' },
  ])('can’t show %o', (condition) => {
    expect(parseCondition(condition)).toBeUndefined();
  });
});

describe('editing the rules', () => {
  test('wraps and unwraps the rules as they’re added and deleted', () => {
    /** @type {Record<string, any>} */
    const field = {};

    addRule(field);
    expect(field.condition).toEqual({ field: '' });
    field.condition.field = 'a';
    addRule(field);
    expect(field.condition).toEqual({ all: [{ field: 'a' }, { field: '' }] });
    addRule(field);
    expect(field.condition.all).toHaveLength(3);
    deleteRule(field, 1);
    expect(field.condition).toEqual({ all: [{ field: 'a' }, { field: '' }] });
    deleteRule(field, 0);
    expect(field.condition).toEqual({ field: '' });
    deleteRule(field, 0);
    expect(field).not.toHaveProperty('condition');
  });

  test('keeps the combinator of a list with one rule until a rule is deleted', () => {
    /** @type {Record<string, any>} */
    const field = { condition: { any: [{ field: 'a' }] } };

    addRule(field);
    expect(field.condition).toEqual({ any: [{ field: 'a' }, { field: '' }] });

    field.condition = { any: [{ field: 'a' }] };
    deleteRule(field, 0);
    expect(field).not.toHaveProperty('condition');
  });

  test('changes the combinator, doing nothing for the current one', () => {
    const rules = [{ field: 'a' }, { field: 'b' }];
    const condition = { all: rules };
    /** @type {Record<string, any>} */
    const field = { condition };

    setCombinator(field, 'all');
    expect(field.condition).toBe(condition);
    setCombinator(field, 'any');
    expect(field.condition).toEqual({ any: rules });
  });

  test('gets the operator and the ones offered', () => {
    expect(getRuleOperator({ field: 'a', lt: 1 }, { operator: 'gt' })).toBe('lt');
    expect(getRuleOperator({ field: 'a' }, { operator: 'gt' })).toBe('gt');
    expect(getRuleOperator({ field: 'a' })).toBeUndefined();
    expect(getOperatorOptions(undefined)).toEqual([
      'eq',
      'ne',
      'lt',
      'lte',
      'gt',
      'gte',
      'in',
      'not_in',
      'empty',
      'pattern',
    ]);
    expect(getOperatorOptions('value')).toContain('value');
  });

  test('sets and removes a value, remembering the operator', () => {
    /** @type {Record<string, any>} */
    const rule = { field: 'a' };

    expect(setRuleValue(rule, 'eq', 'x')).toEqual({ operator: 'eq', list: false });
    expect(rule).toEqual({ field: 'a', eq: 'x' });
    expect(setRuleValue(rule, 'eq', undefined, { text: true })).toEqual({
      operator: 'eq',
      list: false,
      text: true,
    });
    expect(rule).toEqual({ field: 'a' });

    rule.value = ['x'];
    expect(setRuleValue(rule, 'value', undefined)).toEqual({ operator: 'value', list: true });
    // The list is still one
    expect(setRuleValue(rule, 'value', undefined, { list: true }).list).toBe(true);
    expect(setRuleValue(rule, 'value', undefined).list).toBe(false);
  });

  test.each([
    [{ eq: 'x' }, 'ne', { ne: 'x' }],
    [{ eq: 3 }, 'gt', { gt: 3 }],
    [{ eq: 3 }, 'pattern', { pattern: '3' }],
    [{ eq: 'x' }, 'in', {}],
    [{ in: ['x'] }, 'not_in', { not_in: ['x'] }],
    [{ in: ['x'] }, 'eq', {}],
    [{ value: ['x'] }, 'in', { in: ['x'] }],
    [{ eq: 'x' }, 'empty', { empty: true }],
    [{ empty: true }, 'eq', {}],
    [{}, 'eq', {}],
    [{}, 'empty', { empty: true }],
  ])('changes the operator of %o to %s', (from, operator, to) => {
    /** @type {Record<string, any>} */
    const rule = { field: 'a', ...from };

    expect(setRuleOperator(rule, operator).operator).toBe(operator);
    expect(rule).toEqual({ field: 'a', ...to });
  });

  test('does nothing for the operator a rule has', () => {
    const rule = { field: 'a', eq: 'x' };

    expect(setRuleOperator(rule, 'eq', { text: true })).toEqual({ text: true, operator: 'eq' });
    expect(rule).toEqual({ field: 'a', eq: 'x' });
  });

  test('changes the operator chosen but not set yet', () => {
    const rule = { field: 'a' };

    expect(setRuleOperator(rule, 'in', { operator: 'eq' })).toEqual({
      operator: 'in',
      list: true,
    });
    expect(rule).toEqual({ field: 'a' });
  });
});

describe('getValueInput', () => {
  const select = {
    widget: 'select',
    options: ['a', { label: 'B', value: 'b' }, 'a', '', '#', '[#,#]'],
  };

  test.each([
    [{ in: ['x'] }, 'in', undefined, 'lines'],
    [{}, 'not_in', undefined, 'lines'],
    [{ value: ['x'] }, 'value', undefined, 'lines'],
    [{ value: 'x' }, 'value', undefined, 'text'],
    [{ empty: true }, 'empty', undefined, 'boolean'],
    [{ pattern: 'x' }, 'pattern', { widget: 'boolean' }, 'text'],
    [{}, 'eq', undefined, 'text'],
    [{}, 'eq', { widget: 'boolean' }, 'boolean'],
    [{ eq: true }, 'eq', { widget: 'boolean' }, 'boolean'],
    [{ eq: 'true' }, 'eq', { widget: 'boolean' }, 'text'],
    [{}, 'lt', { widget: 'number' }, 'number'],
    [{ lt: 1.5 }, 'lt', { widget: 'number' }, 'number'],
    [{ lt: '1' }, 'lt', { widget: 'number' }, 'text'],
    [{ lt: 1e21 }, 'lt', { widget: 'number' }, 'text'],
    [{ lt: Infinity }, 'lt', { widget: 'number' }, 'text'],
    [{}, 'eq', select, 'choice'],
    [{ eq: 'z' }, 'eq', select, 'choice'],
    [{ eq: '' }, 'eq', select, 'text'],
    [{ eq: 1 }, 'eq', select, 'text'],
    [{}, 'eq', { widget: 'select' }, 'text'],
    [{}, 'eq', { widget: 'select', options: [1, 2] }, 'text'],
    [{}, 'eq', { widget: 'select', options: [''] }, 'text'],
    [{}, 'eq', { widget: 'string' }, 'text'],
  ])('gets the input for %o with %s', (rule, operator, target, type) => {
    expect(getValueInput({ field: 'a', ...rule }, operator, target).type).toBe(type);
  });

  test('offers each choice once, without the reserved ones', () => {
    expect(getValueInput({ field: 'a' }, 'eq', select)).toEqual({
      type: 'choice',
      choices: ['a', 'b'],
    });
  });

  test('stays a text input while being typed in, and a list while emptied', () => {
    const target = { widget: 'number' };

    expect(getValueInput({ field: 'a' }, 'eq', target, { text: true }).type).toBe('text');
    expect(getValueInput({ field: 'a' }, 'value', target, { list: true }).type).toBe('lines');
  });
});
