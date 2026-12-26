import { describe, expect, test } from 'vitest';

import {
  getCollectionGroups,
  getCollectionHolders,
  getCollectionItems,
} from './collection-holders';

describe('getCollectionGroups() and getCollectionHolders()', () => {
  test('return the groups that are objects, the latter after the configuration', () => {
    const group = { name: 'about' };
    const config = { collection_groups: [group, null, 'blog'] };

    expect(getCollectionGroups(config)).toEqual([group]);
    expect(getCollectionHolders(config)).toEqual([config, group]);
  });

  test('handle a configuration without groups, or with something else in their place', () => {
    const config = { collection_groups: 'about' };

    expect(getCollectionGroups({})).toEqual([]);
    expect(getCollectionGroups(config)).toEqual([]);
    expect(getCollectionHolders(config)).toEqual([config]);
  });
});

describe('getCollectionItems()', () => {
  test('returns the items of the root and the groups, skipping what isn’t an object', () => {
    const config = {
      collections: [{ name: 'a' }, null, { divider: true }],
      singletons: [{ name: 'b' }],
      collection_groups: [
        { name: 'x', collections: [{ name: 'c' }, 'd'], singletons: 'e' },
        { name: 'y', singletons: [{ name: 'f' }] },
      ],
    };

    expect(getCollectionItems(config, 'collections')).toEqual([
      { name: 'a' },
      { divider: true },
      { name: 'c' },
    ]);
    expect(getCollectionItems(config, 'singletons')).toEqual([{ name: 'b' }, { name: 'f' }]);
    expect(getCollectionItems({}, 'collections')).toEqual([]);
  });
});
