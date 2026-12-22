import { describe, expect, test } from 'vitest';

import { listLostKeys, losesValues } from './lost-keys';

describe('listLostKeys()', () => {
  test('finds nothing when only the order or the empty values differ', () => {
    expect(
      listLostKeys({ b: 1, a: false, c: '', d: null, e: [], f: { g: '' } }, { a: false, b: 1 }),
    ).toEqual([]);
  });

  test('finds the properties that are gone', () => {
    const date = new Date('2020-01-01');

    expect(listLostKeys({ en: { title: 'a' }, fr: { title: 'b' }, date }, { en: {} })).toEqual([
      'en',
      'fr',
      'date',
    ]);
  });

  test('compares an array item by item', () => {
    expect(listLostKeys([{ a: 1 }, { a: 2, b: 3 }], [{ a: 1 }, { a: 2 }])).toEqual(['b']);
    expect(listLostKeys([{ a: 1 }], [])).toEqual(['a']);
    // An array turned into a map
    expect(listLostKeys([{ key: 'x', a: 1 }], { x: { a: 1 } })).toEqual([]);
  });

  test('finds the lists that have lost items', () => {
    const refs = [{ key: 'a', x: 1 }, { key: 'a', x: 2 }, { x: 3 }, { x: 4 }];

    // Items with the same key, or without one, take the same place in a map
    expect(listLostKeys({ title: 'T', refs }, { title: 'T', refs: { a: { x: 2 } } })).toEqual([
      'refs',
    ]);
    expect(listLostKeys(refs, { a: { x: 2 }, '': { x: 4 } })).toEqual(['list items']);
    // The same number of properties as there are items
    expect(
      listLostKeys({ photo: ['/a.jpg', '/b.jpg'] }, { photo: { src: '/a.jpg', alt: '' } }),
    ).toEqual(['photo']);
    expect(listLostKeys({ photo: ['/a.jpg', '/b.jpg'] }, { photo: '/a.jpg' })).toEqual(['photo']);
    // In an object, and in the items of another list
    expect(listLostKeys({ a: { b: [1, 2] } }, { a: { b: [1] } })).toEqual(['a']);
    expect(listLostKeys({ a: [{ refs }] }, { a: [{ refs: { a: { x: 2 } } }] })).toEqual(['a']);
  });

  test('accepts a list saved in another format with every item', () => {
    // A numeric key goes first
    const refs = [
      { key: 'b', tags: ['x', 'y'] },
      { key: '1', tags: ['z'] },
    ];

    expect(
      listLostKeys({ refs }, { refs: { 1: { tags: ['z'] }, b: { tags: ['x', 'y'] } } }),
    ).toEqual([]);
    expect(listLostKeys({ photo: ['/a.jpg'] }, { photo: { src: '/a.jpg' } })).toEqual([]);
    expect(listLostKeys({ tags: ['a', '', null] }, { tags: ['a'] })).toEqual([]);
    // Only the top-level properties are reported once they’re gone
    expect(listLostKeys({ a: { b: 1, c: [1] } }, { a: { b: 1 } })).toEqual([]);
  });

  test('ignores a file that isn’t made of properties', () => {
    expect(listLostKeys('text', 'other')).toEqual([]);
    expect(listLostKeys(['a'], ['b'])).toEqual([]);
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
