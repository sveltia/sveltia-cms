// @ts-nocheck
import { Map as ImmutableMap, Set as ImmutableSet, List, OrderedMap, Record, Seq } from 'immutable';
import { describe, expect, it, vi } from 'vitest';

import { convertImmutable, copyAsPlain, unwrapImmutable } from './immutable';

describe('unwrapImmutable', () => {
  it('converts a collection or record, but not the values in it', () => {
    const inner = ImmutableMap({ a: 1 });
    const PointRecord = Record({ x: 0 });

    expect(unwrapImmutable(ImmutableMap({ inner })).inner).toBe(inner);
    expect(unwrapImmutable(List([inner]))[0]).toBe(inner);
    expect(unwrapImmutable(ImmutableSet([1]))).toEqual([1]);
    expect(unwrapImmutable(Seq({ a: 1 }))).toEqual({ a: 1 });
    expect(unwrapImmutable(PointRecord({ x: 1 }))).toEqual({ x: 1 });
  });

  it('returns `undefined` for anything else', () => {
    [null, undefined, 'a', 1, {}, [], new Date(), new Map()].forEach((value) => {
      expect(unwrapImmutable(value)).toBeUndefined();
    });
  });
});

describe('convertImmutable', () => {
  it('converts collections at any depth, also within plain objects and arrays', () => {
    const map = ImmutableMap({ lat: 6, tags: List(['a']) });

    expect(convertImmutable(map)).toStrictEqual({ lat: 6, tags: ['a'] });
    expect(convertImmutable({ geo: map })).toStrictEqual({ geo: { lat: 6, tags: ['a'] } });
    expect(convertImmutable([map, 1])).toStrictEqual([{ lat: 6, tags: ['a'] }, 1]);
    expect(convertImmutable(List([{ list: [{ map }] }]))).toStrictEqual([
      { list: [{ map: { lat: 6, tags: ['a'] } }] },
    ]);
  });

  it('keeps the key order', () => {
    expect(Object.keys(convertImmutable({ b: OrderedMap({ z: 1, y: 2 }), a: 1 }))).toEqual([
      'b',
      'a',
    ]);
    expect(Object.keys(convertImmutable(OrderedMap({ z: 1, y: 2 })))).toEqual(['z', 'y']);
  });

  it('works for another copy of the library, going by its markers', () => {
    // The `toJS()` method of version 3 leaves a collection in a plain object alone
    const toJS = vi.fn();
    const entries = vi.fn(() => [['geo', { point: ImmutableMap({ x: 1 }) }]].values());

    const foreignMap = {
      '@@__IMMUTABLE_ITERABLE__@@': true,
      '@@__IMMUTABLE_KEYED__@@': true,
      entries,
      toJS,
    };

    expect(convertImmutable(foreignMap)).toStrictEqual({ geo: { point: { x: 1 } } });
    expect(toJS).not.toHaveBeenCalled();
  });

  it('converts any other object with a `toJS()` method', () => {
    const toJS = vi.fn(() => ({ a: List([1]) }));

    expect(convertImmutable([{ toJS }])).toStrictEqual([{ a: [1] }]);
  });

  it('returns a value without any collection as is', () => {
    const file = new File([], 'a.txt');

    const values = [
      null,
      undefined,
      '',
      0,
      false,
      new Date(),
      file,
      [],
      {},
      { b: [null, undefined, { file }], a: new Date() },
      Object.assign(Object.create(null), { a: 1 }),
    ];

    values.forEach((value) => {
      expect(convertImmutable(value)).toBe(value);
    });
  });

  it('returns a circular value without any collection as is', () => {
    const value = { list: [] };

    value.list.push(value);

    expect(convertImmutable(value)).toBe(value);
  });

  it('keeps files and dates next to a collection', () => {
    const file = new File([], 'a.txt');
    const date = new Date();
    const result = convertImmutable({ file, date, none: null, map: ImmutableMap({ file }) });

    expect(result.file).toBe(file);
    expect(result.date).toBe(date);
    expect(result.none).toBeNull();
    expect(result.map.file).toBe(file);
  });
});

describe('copyAsPlain', () => {
  it('copies a value whether or not there’s a collection in it', () => {
    const value = { list: [{ a: 1 }], map: ImmutableMap({ b: [1] }) };
    const result = copyAsPlain(value);

    expect(result).toStrictEqual({ list: [{ a: 1 }], map: { b: [1] } });
    expect(result.list).not.toBe(value.list);
    expect(result.list[0]).not.toBe(value.list[0]);
  });

  it('keeps a class instance as is', () => {
    /** A class instance, like that of a date library. */
    class Custom {
      value = 1;
    }

    const instance = new Custom();

    expect(copyAsPlain(instance)).toBe(instance);
    expect(copyAsPlain([instance])[0]).toBe(instance);
  });
});
