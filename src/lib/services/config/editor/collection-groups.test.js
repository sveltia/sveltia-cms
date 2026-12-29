import { describe, expect, test } from 'vitest';

import {
  addCollectionGroup,
  checkNewCollectionGroupName,
  dropEmptyCollectionList,
  findCollectionLocation,
  getCollectionAddTarget,
  moveCollectionItemToGroup,
  removeCollectionGroup,
  ungroupCollectionGroup,
} from './collection-groups';

/**
 * Create a configuration with a root collection, two groups and a root singleton.
 * @returns {Record<string, any>} Configuration.
 */
const createConfig = () => ({
  collections: [{ name: 'posts' }],
  collection_groups: [
    { name: 'about', collections: [{ name: 'team' }], singletons: [{ name: 'history' }] },
    { name: 'empty' },
  ],
  singletons: [{ name: 'site' }],
});

describe('findCollectionLocation()', () => {
  test('finds an item in the root, in a group, and a group', () => {
    const config = createConfig();
    const [group] = config.collection_groups;

    expect(findCollectionLocation(config, config.collections[0])).toEqual({
      isGroup: false,
      holder: config,
      listKey: 'collections',
      list: config.collections,
      index: 0,
    });
    expect(findCollectionLocation(config, /** @type {any} */ (group.singletons)[0])).toEqual({
      isGroup: false,
      holder: group,
      listKey: 'singletons',
      list: group.singletons,
      index: 0,
    });
    expect(findCollectionLocation(config, group)).toEqual({
      isGroup: true,
      list: config.collection_groups,
      index: 0,
    });
    expect(findCollectionLocation(config, { name: 'none' })).toBeUndefined();
  });
});

describe('getCollectionAddTarget()', () => {
  test('returns the selected group, the group of the selected item, or the configuration', () => {
    const config = createConfig();
    const [group] = config.collection_groups;

    expect(getCollectionAddTarget(config, undefined)).toBe(config);
    expect(getCollectionAddTarget(config, { name: 'gone' })).toBe(config);
    expect(getCollectionAddTarget(config, group)).toBe(group);
    expect(getCollectionAddTarget(config, /** @type {any} */ (group.collections)[0])).toBe(group);
    expect(getCollectionAddTarget(config, config.singletons[0])).toBe(config);
  });
});

describe('dropEmptyCollectionList()', () => {
  test('keeps a filled list and the root collections without groups', () => {
    const config = { collections: [], singletons: [{}] };

    dropEmptyCollectionList(config, config, 'singletons');
    dropEmptyCollectionList(config, config, 'collections');
    expect(config).toEqual({ collections: [], singletons: [{}] });
  });

  test('deletes the emptied lists of a group, and the root ones with groups', () => {
    const group = { name: 'a', collections: [], singletons: [] };
    const config = { collections: [], singletons: [], collection_groups: [group] };

    dropEmptyCollectionList(config, group, 'collections');
    dropEmptyCollectionList(config, group, 'singletons');
    dropEmptyCollectionList(config, config, 'collections');
    dropEmptyCollectionList(config, config, 'singletons');
    // A list that isn’t there is left alone
    dropEmptyCollectionList(config, config, 'collections');
    expect(config).toEqual({ collection_groups: [{ name: 'a' }] });
  });
});

describe('checkNewCollectionGroupName()', () => {
  test('reports a problem among the groups only', () => {
    const config = createConfig();

    expect(checkNewCollectionGroupName('', config)).toBe('empty');
    expect(checkNewCollectionGroupName('a b', config)).toBe('invalid');
    expect(checkNewCollectionGroupName('about', config)).toBe('taken');
    expect(checkNewCollectionGroupName('posts', config)).toBeUndefined();
  });
});

describe('addCollectionGroup()', () => {
  test('appends a group, creating the list, without an empty label', () => {
    /** @type {Record<string, any>} */
    const config = {};

    expect(addCollectionGroup(config, { name: 'a', label: '' })).toEqual({ name: 'a' });
    expect(addCollectionGroup(config, { name: 'b', label: 'B' })).toEqual({
      name: 'b',
      label: 'B',
    });
    expect(config.collection_groups).toEqual([{ name: 'a' }, { name: 'b', label: 'B' }]);
  });
});

describe('removeCollectionGroup()', () => {
  test('removes a group with its items, then the list of groups', () => {
    const config = createConfig();
    const [first, second] = config.collection_groups;

    removeCollectionGroup(config, first);
    expect(config.collection_groups).toEqual([second]);

    removeCollectionGroup(config, first);
    expect(config.collection_groups).toEqual([second]);

    removeCollectionGroup(config, second);
    expect(config).toEqual({ collections: [{ name: 'posts' }], singletons: [{ name: 'site' }] });
  });

  test('leaves a collections list in a configuration with nothing left', () => {
    const config = { collection_groups: [{ name: 'a' }] };

    removeCollectionGroup(config, config.collection_groups[0]);
    expect(config).toEqual({ collections: [] });

    removeCollectionGroup(config, { name: 'a' });
    expect(config).toEqual({ collections: [] });
  });
});

describe('ungroupCollectionGroup()', () => {
  test('moves the items to the root lists after the ones there', () => {
    const config = createConfig();

    ungroupCollectionGroup(config, config.collection_groups[0]);
    expect(config).toEqual({
      collections: [{ name: 'posts' }, { name: 'team' }],
      collection_groups: [{ name: 'empty' }],
      singletons: [{ name: 'site' }, { name: 'history' }],
    });
  });

  test('creates the root lists', () => {
    const config = { collection_groups: [{ name: 'a', singletons: [{ name: 's' }] }] };

    ungroupCollectionGroup(config, config.collection_groups[0]);
    expect(config).toEqual({ singletons: [{ name: 's' }] });
  });
});

describe('moveCollectionItemToGroup()', () => {
  test('moves an item between the root and the groups, dropping emptied lists', () => {
    const config = createConfig();
    const [about, empty] = config.collection_groups;
    const [posts] = config.collections;

    moveCollectionItemToGroup(config, posts, empty);
    expect(config.collections).toBeUndefined();
    expect(empty).toEqual({ name: 'empty', collections: [posts] });

    moveCollectionItemToGroup(config, posts, about);
    expect(empty).toEqual({ name: 'empty' });
    expect(about.collections).toEqual([{ name: 'team' }, { name: 'posts' }]);

    moveCollectionItemToGroup(config, posts);
    expect(config.collections).toEqual([posts]);
  });

  test('does nothing for the same place, an unknown item or a group', () => {
    const config = createConfig();

    moveCollectionItemToGroup(config, config.collections[0]);
    moveCollectionItemToGroup(config, { name: 'x' });
    moveCollectionItemToGroup(config, config.collection_groups[0]);
    expect(config).toEqual(createConfig());
  });
});
