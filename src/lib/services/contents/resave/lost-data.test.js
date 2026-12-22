import { describe, expect, test, vi } from 'vitest';

import { parseEntryFile } from '$lib/services/contents/file/parse';

import { findLostKeys, listLostKeys } from './lost-data';

vi.mock('$lib/services/contents/file/parse', () => ({
  parseEntryFile: vi.fn(async ({ text }) => JSON.parse(text)),
}));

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

describe('findLostKeys()', () => {
  test('parses both files without remembering anything about them', async () => {
    const folder = { collectionName: 'posts' };

    expect(
      await findLostKeys({ path: 'a.json', original: '{"a":1,"b":2}', data: '{"a":1}', folder }),
    ).toEqual(['b']);
    expect(parseEntryFile).toHaveBeenCalledWith(
      { path: 'a.json', text: '{"a":1}', folder },
      { detached: true },
    );
  });
});
