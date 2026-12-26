import { describe, expect, test } from 'vitest';

import {
  countObjectListItems,
  getAncestorKeyPaths,
  getContentByPrefix,
  getKeysByPrefix,
  getListIndexKeys,
  getListItemKeyPaths,
  getListItemKeys,
  getListValueKeys,
  getParentKeyPath,
  getTopLevelKey,
  getWildcardKeyPathPattern,
  hasChildKeyPaths,
  hasKeyPath,
  isInRemovedObject,
  isKeyPathWithin,
  ITEM_INDEX_SUFFIX_REGEX,
} from '$lib/services/contents/entry/key-paths';

describe('getKeysByPrefix()', () => {
  test('returns the keys under the prefix in the value map’s own order', () => {
    const valueMap = {
      'item.0.zebra': 'z',
      'item.0.apple': 'a',
      title: 'Hello',
      'item.0.mango': 'm',
    };

    // Insertion order, not alphabetical — callers rely on this to pick the “first” field
    expect(getKeysByPrefix(valueMap, 'item.0.')).toEqual([
      'item.0.zebra',
      'item.0.apple',
      'item.0.mango',
    ]);
  });

  test('does not confuse adjacent numeric indexes', () => {
    const valueMap = {
      'item.1.name': 'one',
      'item.10.name': 'ten',
      'item.11.name': 'eleven',
      'item.2.name': 'two',
    };

    expect(getKeysByPrefix(valueMap, 'item.1.')).toEqual(['item.1.name']);
    expect(getKeysByPrefix(valueMap, 'item.10.')).toEqual(['item.10.name']);
  });

  test('returns an empty array when nothing matches', () => {
    expect(getKeysByPrefix({ title: 'Hello' }, 'item.0.')).toEqual([]);
    expect(getKeysByPrefix({}, 'item.0.')).toEqual([]);
  });

  test('reuses the index for the same value map', () => {
    const valueMap = { 'item.0.name': 'a', 'item.1.name': 'b' };

    expect(getKeysByPrefix(valueMap, 'item.')).toEqual(['item.0.name', 'item.1.name']);
    // Second call goes through the cached index and must agree
    expect(getKeysByPrefix(valueMap, 'item.')).toEqual(['item.0.name', 'item.1.name']);
  });

  test('rereads a value map mutated in place when the `live` option is set', () => {
    /** @type {Record<string, any>} */
    const valueMap = { title: 'Hello' };

    expect(getKeysByPrefix(valueMap, 'tags.', { live: true })).toEqual([]);

    valueMap['tags.0'] = 'a';

    // Without the option, the memoized index would still describe the map as it was above
    expect(getKeysByPrefix(valueMap, 'tags.', { live: true })).toEqual(['tags.0']);

    delete valueMap['tags.0'];

    expect(getKeysByPrefix(valueMap, 'tags.', { live: true })).toEqual([]);
  });
});

describe('getContentByPrefix()', () => {
  test('returns the values under the prefix without it', () => {
    const valueMap = { 'body:c1:heading': 'A', 'body:c12:heading': 'B', 'body:c1:image.src': 'C' };

    expect(getContentByPrefix(valueMap, 'body:c1:')).toEqual({ heading: 'A', 'image.src': 'C' });
    expect(getContentByPrefix(valueMap, 'body:c2:')).toEqual({});
  });

  test('sees a value added later if the value map is live', () => {
    /** @type {Record<string, string>} */
    const valueMap = {};

    expect(getContentByPrefix(valueMap, 'body:c1:', { live: true })).toEqual({});
    valueMap['body:c1:heading'] = 'A';
    expect(getContentByPrefix(valueMap, 'body:c1:', { live: true })).toEqual({ heading: 'A' });
  });
});

describe('getListItemKeys()', () => {
  test('returns the direct numeric children of the key path in value map order', () => {
    const valueMap = {
      title: 'Hello',
      'authors.0': 'a',
      'authors.1': 'b',
      'authors.2': 'c',
    };

    expect(getListItemKeys(valueMap, 'authors')).toEqual(['authors.0', 'authors.1', 'authors.2']);
  });

  test('does not return grandchildren', () => {
    const valueMap = {
      'sections.0.heading': 'One',
      'sections.0.tags.0': 'x',
      'sections.1.heading': 'Two',
    };

    // `sections.0.heading` is not a direct numeric child, but `sections.0.tags.0` is one of
    // `sections.0.tags`
    expect(getListItemKeys(valueMap, 'sections')).toEqual([]);
    expect(getListItemKeys(valueMap, 'sections.0.tags')).toEqual(['sections.0.tags.0']);
  });

  test('returns an empty array for an unknown key path', () => {
    expect(getListItemKeys({ 'authors.0': 'a' }, 'editors')).toEqual([]);
    expect(getListItemKeys({}, 'authors')).toEqual([]);
  });

  test('reuses the index for the same value map', () => {
    const valueMap = { 'authors.0': 'a', 'authors.1': 'b' };

    expect(getListItemKeys(valueMap, 'authors')).toEqual(['authors.0', 'authors.1']);
    // Second call goes through the cached index and must agree
    expect(getListItemKeys(valueMap, 'authors')).toEqual(['authors.0', 'authors.1']);
  });

  test('rereads a value map mutated in place when the `live` option is set', () => {
    /** @type {Record<string, any>} */
    const valueMap = { 'authors.0': 'a' };

    expect(getListItemKeys(valueMap, 'authors', { live: true })).toEqual(['authors.0']);

    valueMap['authors.1'] = 'b';

    // Without the option, the memoized index would still describe the map as it was above
    expect(getListItemKeys(valueMap, 'authors', { live: true })).toEqual([
      'authors.0',
      'authors.1',
    ]);
  });
});

describe('getListIndexKeys() and getListValueKeys()', () => {
  const valueMap = {
    'tags.0': 'a',
    'batches.0.0': 'b',
    'batches.0.1': 'c',
    'batches.1': [],
    'batches.2': 'd',
    'batches.extra': 'e',
  };

  test('return the items of a list, whether they hold a value or only have some below', () => {
    expect(getListIndexKeys(valueMap, 'batches')).toEqual(['batches.0', 'batches.1', 'batches.2']);
    expect(getListIndexKeys(valueMap, 'tags')).toEqual(['tags.0']);
    expect(getListIndexKeys(valueMap, 'other')).toEqual([]);
  });

  test('return the key paths of the values held by the items', () => {
    expect(getListValueKeys(valueMap, 'batches')).toEqual([
      'batches.0.0',
      'batches.0.1',
      'batches.2',
    ]);
    expect(getListValueKeys(valueMap, 'tags')).toEqual(['tags.0']);
  });
});

describe('isKeyPathWithin()', () => {
  test('matches the root itself and its descendants', () => {
    expect(isKeyPathWithin('tag', 'tag')).toBe(true);
    expect(isKeyPathWithin('tag.0', 'tag')).toBe(true);
    expect(isKeyPathWithin('authors.0.name', 'authors')).toBe(true);
  });

  test('doesn’t match a sibling whose name begins with the root’s', () => {
    expect(isKeyPathWithin('tags', 'tag')).toBe(false);
    expect(isKeyPathWithin('tagline', 'tag')).toBe(false);
    expect(isKeyPathWithin('title_suffix', 'title')).toBe(false);
  });
});

describe('getAncestorKeyPaths()', () => {
  test('returns the key paths above the given one, from the outermost one', () => {
    expect(getAncestorKeyPaths('blocks.0.meta.id')).toEqual([
      'blocks',
      'blocks.0',
      'blocks.0.meta',
    ]);
    expect(getAncestorKeyPaths('tags.0')).toEqual(['tags']);
  });

  test('returns nothing for a top-level key path', () => {
    expect(getAncestorKeyPaths('title')).toEqual([]);
  });
});

describe('isInRemovedObject()', () => {
  test('returns whether any ancestor is held as `null`', () => {
    expect(isInRemovedObject({ seo: null }, 'seo.title')).toBe(true);
    expect(isInRemovedObject({ 'seo.image': null }, 'seo.image.meta.alt')).toBe(true);
  });

  test('ignores the value at the key path itself and objects that are there', () => {
    expect(isInRemovedObject({ seo: null }, 'seo')).toBe(false);
    expect(isInRemovedObject({ 'seo.title': 'Title' }, 'seo.title')).toBe(false);
    expect(isInRemovedObject({}, 'seo.title')).toBe(false);
  });
});

describe('getListItemKeyPaths()', () => {
  test('returns each list and item along the key path, from the outermost one', () => {
    expect(getListItemKeyPaths('blocks.1.images.0.alt')).toEqual([
      { listKeyPath: 'blocks', itemKeyPath: 'blocks.1' },
      { listKeyPath: 'blocks.1.images', itemKeyPath: 'blocks.1.images.0' },
    ]);
  });

  test('includes the key path itself if it ends with an index', () => {
    expect(getListItemKeyPaths('tags.10')).toEqual([
      { listKeyPath: 'tags', itemKeyPath: 'tags.10' },
    ]);
  });

  test('ignores a numeric first segment and non-numeric segments', () => {
    expect(getListItemKeyPaths('2024.title')).toEqual([]);
    expect(getListItemKeyPaths('meta.1a.title')).toEqual([]);
    expect(getListItemKeyPaths('title')).toEqual([]);
  });
});

describe('hasChildKeyPaths()', () => {
  test('tells whether the map has a key path below the given one', () => {
    const valueMap = { tag: 'a', 'tags.0': 'b', title: '' };

    expect(hasChildKeyPaths(valueMap, 'tags')).toBe(true);
    expect(hasChildKeyPaths(valueMap, 'tag')).toBe(false);
    expect(hasChildKeyPaths(valueMap, 'title')).toBe(false);
  });

  test('sees a key path added after a previous call', () => {
    /** @type {Record<string, any>} */
    const valueMap = {};

    expect(hasChildKeyPaths(valueMap, 'list')).toBe(false);
    valueMap['list.0.title'] = 'a';
    expect(hasChildKeyPaths(valueMap, 'list')).toBe(true);
  });
});

describe('hasKeyPath()', () => {
  test('tells whether the map has the given key path or one below it', () => {
    const valueMap = { 'tags.0': 'b', title: undefined };

    expect(hasKeyPath(valueMap, 'title')).toBe(true);
    expect(hasKeyPath(valueMap, 'tags')).toBe(true);
    expect(hasKeyPath(valueMap, 'tags.0')).toBe(true);
    expect(hasKeyPath(valueMap, 'tag')).toBe(false);
  });
});

describe('getWildcardKeyPathPattern()', () => {
  test('escapes a key path without wildcards', () => {
    expect(getWildcardKeyPathPattern('title')).toBe('title');
    expect(getWildcardKeyPathPattern('meta.title')).toBe('meta\\.title');
  });

  test('turns each wildcard into a list item index', () => {
    expect(getWildcardKeyPathPattern('list.*.title')).toBe('list\\.\\d+\\.title');
    expect(getWildcardKeyPathPattern('a.*.b.*')).toBe('a\\.\\d+\\.b\\.\\d+');
  });

  test('carries no anchors', () => {
    const regex = new RegExp(getWildcardKeyPathPattern('list.*.title'));

    expect(regex.test('list.0.title')).toBe(true);
    expect(regex.test('page.list.12.title.en')).toBe(true);
    expect(regex.test('list.x.title')).toBe(false);
  });

  test('keeps other regular expression syntax in a key literal', () => {
    const regex = new RegExp(`^${getWildcardKeyPathPattern('a\\d+.*')}$`);

    expect(regex.test('a\\d+.3')).toBe(true);
    expect(regex.test('a5.3')).toBe(false);
  });
});

describe('ITEM_INDEX_SUFFIX_REGEX', () => {
  test('matches a list item key path', () => {
    expect(ITEM_INDEX_SUFFIX_REGEX.test('field.0')).toBe(true);
    expect(ITEM_INDEX_SUFFIX_REGEX.test('field.999')).toBe(true);
    expect(ITEM_INDEX_SUFFIX_REGEX.test('nested.field.0')).toBe(true);
    expect('blocks.0.images.1'.replace(ITEM_INDEX_SUFFIX_REGEX, '')).toBe('blocks.0.images');
  });

  test('doesn’t match any other key path', () => {
    expect(ITEM_INDEX_SUFFIX_REGEX.test('field')).toBe(false);
    expect(ITEM_INDEX_SUFFIX_REGEX.test('field.name')).toBe(false);
    expect(ITEM_INDEX_SUFFIX_REGEX.test('field.0.subfield')).toBe(false);
  });
});

describe('countObjectListItems()', () => {
  test('counts the items by the key paths of their values', () => {
    const valueMap = {
      'gallery.0.src': 'a',
      'gallery.0.alt': '',
      'gallery.10.src': 'b',
      'gallery.1.focus.x': 1,
      'gallery2.2.src': 'c',
      // Not the value of an item
      'gallery.2': 'e',
      'items.0.gallery.0.src': 'd',
    };

    expect(countObjectListItems(valueMap, 'gallery')).toBe(3);
    expect(countObjectListItems(valueMap, 'items.0.gallery')).toBe(1);
    expect(countObjectListItems({ gallery: [] }, 'gallery')).toBe(0);
  });
});

describe('getParentKeyPath()', () => {
  test('returns the key path of the object or list holding a value', () => {
    expect(getParentKeyPath('start.datetime')).toBe('start');
    expect(getParentKeyPath('events.0.start')).toBe('events.0');
    expect(getParentKeyPath('title')).toBe('');
    expect(getParentKeyPath('')).toBe('');
  });
});

describe('getTopLevelKey()', () => {
  test('returns the name of the top-level field of a key path', () => {
    expect(getTopLevelKey('title')).toBe('title');
    expect(getTopLevelKey('blocks.0.title')).toBe('blocks');
    expect(getTopLevelKey('')).toBe('');
  });
});
