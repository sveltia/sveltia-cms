import { describe, expect, test, vi } from 'vitest';

import { createFieldTreeCheck } from './field-tree-check';

describe('createFieldTreeCheck()', () => {
  const match = { name: 'x' };

  test('finds a matching field at any depth', () => {
    const check = createFieldTreeCheck((field) => field?.name === 'x');

    /** @type {any[][]} */
    const lists = [
      [match],
      [{ name: 'o', fields: [match] }],
      [{ name: 'l', field: { name: 'o', fields: [match] } }],
      [{ name: 't', types: [null, { name: 'a' }, { name: 'b', fields: [match] }] }],
    ];

    lists.forEach((list) => {
      expect(check(list)).toBe(true);
    });
    expect(check(/** @type {any[]} */ ([null, { name: 'a', fields: [] }]))).toBe(false);
    expect(check(undefined)).toBe(false);
  });

  test('caches the result of each check by field list', () => {
    const isMatch = vi.fn(() => false);
    const check = createFieldTreeCheck(isMatch);
    const fields = [match];

    expect(check(fields)).toBe(false);
    expect(check(fields)).toBe(false);
    expect(isMatch).toHaveBeenCalledOnce();
    // Another check has a cache of its own
    expect(createFieldTreeCheck(() => true)(fields)).toBe(true);
  });
});
