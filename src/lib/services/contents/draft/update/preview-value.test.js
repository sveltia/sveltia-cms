// @vitest-environment happy-dom
// @ts-nocheck
import { runInNewContext } from 'node:vm';

import { Map as ImmutableMap, Set as ImmutableSet, List, Record } from 'immutable';
import { describe, expect, it } from 'vitest';

import { toPlainValue } from './preview-value';

describe('toPlainValue', () => {
  it('converts Immutable collections to plain values, detached from the caller', () => {
    const inner = { list: List([ImmutableMap({ a: 1 })]) };
    const result = toPlainValue([inner]);

    expect(result).toEqual([{ list: [{ a: 1 }] }]);
    expect(result[0]).not.toBe(inner);
    expect(toPlainValue(ImmutableMap({ b: List([1]) }))).toEqual({ b: [1] });
    expect(toPlainValue(null)).toBeNull();
    expect(toPlainValue('a')).toBe('a');

    expect(toPlainValue(Object.assign(Object.create(null), { a: 1 }))).toEqual({ a: 1 });
  });

  it('converts nested Immutable collections and records', () => {
    const PointRecord = Record({ x: 0 });

    expect(toPlainValue(ImmutableSet([PointRecord({ x: 1 })]))).toEqual([{ x: 1 }]);
    expect(toPlainValue(ImmutableMap({ a: [ImmutableMap({ b: 1 })] }))).toEqual({
      a: [{ b: 1 }],
    });

    /**
     * Stand in for an object of another library with `toJS()`.
     * @returns {object} Plain value.
     */
    const toJS = () => ({ a: 1 });

    expect(toPlainValue({ toJS })).toEqual({ a: 1 });
  });

  it('refuses a value that can’t be stored, however deep, with a reason', () => {
    // Objects of another realm, like those of the preview frame
    const { date, object } = runInNewContext('({ date: new Date(), object: {} })');

    /** A class instance. */
    class Custom {}

    const cyclic = { a: /** @type {any} */ ([]) };

    cyclic.a.push(cyclic);

    /** @type {[any, string][]} */ ([
      [new Date(), 'a `Date` object can’t be stored'],
      [{ a: [date] }, 'a `Date` object can’t be stored'],
      [{ a: new Map() }, 'a `Map` object can’t be stored'],
      [[new Set()], 'a `Set` object can’t be stored'],
      [new Custom(), 'a `Custom` object can’t be stored'],
      [{ file: new File([], 'a') }, 'a `File` object can’t be stored'],
      [{ run: Math.max }, 'a function can’t be stored'],
      [BigInt(1), 'a bigint can’t be stored'],
      [[Symbol('a')], 'a symbol can’t be stored'],
      [cyclic, 'the value is circular'],
    ]).forEach(([value, message]) => {
      expect(() => toPlainValue(value)).toThrow(message);
    });

    const shared = { b: 1 };

    object.a = 'blob:http://localhost/1';
    expect(toPlainValue(object)).toEqual({ a: 'blob:http://localhost/1' });
    // The same object twice isn’t a circle
    expect(toPlainValue([shared, shared])).toEqual([shared, shared]);
  });

  it.each(['__proto__', 'constructor', 'prototype'])('refuses the key “%s” in a value', (key) => {
    const object = JSON.parse(`{"a":[{"${key}":1}]}`);
    const message = `the key \`${key}\` isn’t allowed in a value`;

    expect(() => toPlainValue(object)).toThrow(message);
    expect(() => toPlainValue(ImmutableMap([[key, 1]]))).toThrow(message);
  });
});
