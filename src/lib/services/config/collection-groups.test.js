import { describe, expect, test } from 'vitest';

import { flattenCollectionGroups } from './collection-groups';

/**
 * Flatten a configuration and collect the messages.
 * @param {any} config Configuration, modified in place.
 * @returns {string[]} Errors.
 */
const flatten = (config) => {
  const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

  flattenCollectionGroups(config, collectors);

  return [...collectors.errors];
};

describe('flattenCollectionGroups()', () => {
  test('moves the grouped items after the root ones, and keeps the groups', () => {
    const posts = { name: 'posts' };
    const site = { name: 'site' };

    /** @type {any} */
    const config = {
      collections: [posts],
      singletons: [site],
      collection_groups: [
        {
          name: 'about',
          label: 'About Page',
          collections: [{ name: 'team' }, { divider: true }],
          singletons: [{ name: 'intro' }],
        },
        { name: 'other', collections: [{ name: 'jobs' }] },
      ],
    };

    expect(flatten(config)).toEqual([]);
    expect(config).toEqual({
      collections: [
        posts,
        { name: 'team', _group: 'about' },
        { divider: true, _group: 'about' },
        { name: 'jobs', _group: 'other' },
      ],
      singletons: [site, { name: 'intro', _group: 'about' }],
      _collectionGroups: [
        { name: 'about', label: 'About Page' },
        { name: 'other', label: 'other' },
      ],
    });
  });

  test('copies an item before marking it, and leaves the root lists as they are', () => {
    const shared = { name: 'team' };
    const root = [{ name: 'posts' }];

    /** @type {any} */
    const config = {
      collections: root,
      collection_groups: [
        { name: 'a', collections: [shared] },
        { name: 'b', collections: [shared] },
      ],
    };

    flatten(config);

    expect(shared).toEqual({ name: 'team' });
    expect(root).toHaveLength(1);
    expect(config.collections.map((/** @type {any} */ c) => c._group)).toEqual([
      undefined,
      'a',
      'b',
    ]);
  });

  test('creates only the lists a group has', () => {
    /** @type {any} */
    const config = { collection_groups: [{ name: 'a', singletons: [{ name: 'x' }] }] };

    flatten(config);

    expect(config).not.toHaveProperty('collections');
    expect(config.singletons).toEqual([{ name: 'x', _group: 'a' }]);
  });

  test('skips what isn’t a list or an object', () => {
    /** @type {any} */
    const config = {
      collections: 'oops',
      collection_groups: [
        null,
        'oops',
        { name: 'a', collections: [null, 'x'], singletons: 'oops' },
        { name: 'b' },
      ],
    };

    expect(flatten(config)).toEqual([]);
    expect(config.collections).toEqual([null, 'x']);
    expect(config).not.toHaveProperty('singletons');
  });

  test.each([undefined, null, 'oops', {}])('drops groups given as %j', (groups) => {
    /** @type {any} */
    const config = { collections: [], collection_groups: groups };

    expect(flatten(config)).toEqual([]);
    expect(config).toEqual({ collections: [] });
  });

  test('leaves a configuration without groups, except for a made-up group list', () => {
    /** @type {any} */
    const config = { collections: [], _collectionGroups: [{ name: 'x', label: 'X' }] };

    flatten(config);

    expect(config).toEqual({ collections: [] });
  });

  test('reports and leaves out a group with an invalid or duplicate name', () => {
    /** @type {any} */
    const config = {
      collection_groups: [
        { name: 'a', collections: [{ name: 'one' }] },
        { name: 'a', collections: [{ name: 'two' }] },
        { name: 'b c', collections: [{ name: 'three' }] },
        { name: '', collections: [{ name: 'four' }] },
        { collections: [{ name: 'five' }] },
      ],
    };

    const errors = flatten(config);

    expect(errors).toHaveLength(3);
    expect(config.collections).toEqual([{ name: 'one', _group: 'a' }]);
    expect(config._collectionGroups).toEqual([{ name: 'a', label: 'a' }]);
  });

  test('doesn’t report anything without collectors', () => {
    /** @type {any} */
    const config = { collection_groups: [{ name: '' }] };

    expect(() => flattenCollectionGroups(config)).not.toThrow();
    expect(config).toEqual({ _collectionGroups: [] });
  });
});
