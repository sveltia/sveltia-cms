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
