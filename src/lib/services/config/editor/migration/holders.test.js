import { describe, expect, test } from 'vitest';

import { getHolders, hasOwnFields } from './holders';
import { markOrigins } from './origins';

describe('hasOwnFields()', () => {
  test('tells whether an index file has fields', () => {
    expect(hasOwnFields({ fields: [] })).toBe(true);
    expect(hasOwnFields({ field_groups: [] })).toBe(true);
    expect(hasOwnFields({})).toBe(false);
    expect(hasOwnFields(true)).toBe(false);
  });
});

describe('getHolders()', () => {
  test('lists the collections, files, singletons and index files', () => {
    const config = markOrigins({
      collections: [
        { divider: true },
        { name: 'a', index_file: true },
        { name: 'b', index_file: { fields: [] } },
        { name: 'c', files: [{ name: 'd' }, { divider: true }] },
      ],
      singletons: [{ name: 'e' }],
      collection_groups: [
        { name: 'x', collections: [{ name: 'f' }], singletons: [{ name: 'g' }] },
        { name: 'y' },
      ],
    });

    /**
     * List the holders.
     * @param {boolean} sharedIndex Whether to list shared index files.
     * @returns {string[]} Result.
     */
    const list = (sharedIndex) =>
      getHolders(config, { sharedIndex }).map(({ collectionName, fileName, isIndexFile }) =>
        [collectionName, fileName, isIndexFile && 'index'].filter(Boolean).join('/'),
      );

    expect(list(false)).toEqual([
      'a',
      'b',
      'b/index',
      'c/d',
      'f',
      '_singletons/e',
      '_singletons/g',
    ]);
    expect(list(true)).toEqual([
      'a',
      'a/index',
      'b',
      'b/index',
      'c/d',
      'f',
      '_singletons/e',
      '_singletons/g',
    ]);
  });

  test('gives no key to something without an ID', () => {
    expect(getHolders({ collections: [{ name: 'a', index_file: { fields: [] } }] })).toMatchObject([
      { key: undefined },
      { key: undefined },
    ]);
    expect(getHolders({})).toEqual([]);
  });
});
