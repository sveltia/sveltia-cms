import { describe, expect, test } from 'vitest';

import { getCollectionGroups, getCollectionHolders } from './collection-holders';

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
