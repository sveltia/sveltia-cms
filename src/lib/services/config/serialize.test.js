import { describe, expect, test, vi } from 'vitest';

import { serialize } from './serialize';

describe('serialize()', () => {
  test('tells apart the values JSON would drop or change', () => {
    const values = [
      {},
      { a: undefined },
      { a: null },
      { a: 'undefined' },
      { a: 'null' },
      { a: NaN },
      { a: Infinity },
      { a: -Infinity },
      { a: 1 },
      { a: '1' },
      { a: 1n },
      { a: true },
      { a: 'true' },
      { a: /x/ },
      { a: /x/i },
      { a: '/x/' },
      { a: 'r["x",""]' },
      { a: new Date(0) },
      { a: new Date(Number.NaN) },
      { a: 'd0' },
      { a: [] },
      // eslint-disable-next-line no-sparse-arrays
      { a: [,] },
      { a: [undefined] },
      { a: [''] },
      { a: {} },
      { 'a:1,b': 2 },
      { a: 1, b: 2 },
    ];

    expect(new Set(values.map((value) => serialize(value))).size).toBe(values.length);
  });

  test('reads the same value the same way', () => {
    /**
     * Make a value.
     * @returns {any} Value.
     */
    const value = () => ({ a: [1, { b: 'c' }], d: Object.create(null) });

    expect(serialize(value())).toBe(serialize(value()));
  });

  test('accepts an object used twice', () => {
    const shared = { a: 1 };

    expect(serialize([shared, shared])).toBe('[2:{"a":1},{"a":1}]');
  });

  test('rejects a circular reference', () => {
    const value = /** @type {any} */ ({ list: [] });

    value.list.push(value);

    expect(() => serialize(value)).toThrow('Circular reference');
  });

  test('rejects what can’t be told apart', () => {
    expect(() => serialize({ a: vi.fn() })).toThrow('Unserializable function');
    expect(() => serialize(Symbol('a'))).toThrow('Unserializable symbol');
    expect(() => serialize(new Map())).toThrow('Unserializable object');
    expect(() => serialize(new Set())).toThrow('Unserializable object');
  });
});
