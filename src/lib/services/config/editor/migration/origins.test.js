import { describe, expect, test } from 'vitest';

import { copyOrigin, getOrigin, markOrigins } from './origins';

/**
 * Build a configuration with every kind of object that gets an ID.
 * @returns {Record<string, any>} Configuration.
 */
const buildConfig = () => ({
  fieldsets: { link: [{ name: 'url' }] },
  collections: [
    { divider: true },
    {
      name: 'posts',
      index_file: { fields: [{ name: 'intro' }] },
      fields: [
        { include: 'link' },
        { name: 'list', widget: 'list', field: { name: 'item' } },
        { name: 'blocks', widget: 'list', types: [{ name: 'text', fields: [{ name: 'body' }] }] },
      ],
    },
    { name: 'data', files: [{ name: 'menu', field_groups: [{ fields: [{ name: 'label' }] }] }] },
  ],
  singletons: [{ name: 'home', fields: [{ name: 'title' }] }],
});

describe('markOrigins()', () => {
  test('gives a different ID to each collection, file and field', () => {
    const config = markOrigins(buildConfig());
    const [, posts, data] = config.collections;
    const [, list, blocks] = posts.fields;

    const objects = [
      config.fieldsets.link[0],
      posts,
      posts.index_file,
      posts.index_file.fields[0],
      list,
      list.field,
      blocks,
      blocks.types[0],
      blocks.types[0].fields[0],
      data,
      data.files[0],
      data.files[0].field_groups[0].fields[0],
      config.singletons[0],
      config.singletons[0].fields[0],
    ];

    const ids = objects.map(getOrigin);

    expect(ids.every((id) => typeof id === 'string')).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('copes with missing or unexpected lists', () => {
    expect(markOrigins({})).toEqual({});
    expect(markOrigins({ fieldsets: { a: 1 }, singletons: [null] })).toEqual({
      fieldsets: { a: 1 },
      singletons: [null],
    });
  });

  test('marks what’s in collection groups', () => {
    const { collection_groups: groups } = markOrigins({
      collection_groups: [
        {
          name: 'a',
          collections: [{ name: 'b', fields: [{ name: 'c' }] }],
          singletons: [{ name: 'd', fields: [{ name: 'e' }] }],
        },
        null,
      ],
    });

    const [{ collections, singletons }] = groups;
    const origins = [collections[0], collections[0].fields[0], singletons[0]].map(getOrigin);

    expect(new Set([...origins, getOrigin(singletons[0].fields[0])]).size).toBe(4);
    expect(origins).not.toContain(undefined);
    expect(getOrigin(groups[0])).toBeUndefined();
  });

  test('marks the companion files and their fields', () => {
    const {
      collections: [collection],
    } = markOrigins({
      collections: [{ name: 'a', companion_files: [{ name: 'b', fields: [{ name: 'c' }] }] }],
    });

    const [file] = collection.companion_files;
    const ids = [collection, file, file.fields[0]].map(getOrigin);

    expect(ids).not.toContain(undefined);
    expect(new Set(ids).size).toBe(3);
  });

  test('gives the same IDs to the same configuration', () => {
    const [a, b] = [markOrigins(buildConfig()), markOrigins(buildConfig())];

    expect(getOrigin(a.collections[1].fields[1])).toBe(getOrigin(b.collections[1].fields[1]));
  });

  test('doesn’t show in the properties or the serialized configuration', () => {
    const config = markOrigins(buildConfig());

    expect(JSON.stringify(config)).toBe(JSON.stringify(buildConfig()));
    expect(Object.keys(config.collections[1])).toEqual(Object.keys(buildConfig().collections[1]));
  });

  test('is kept by a spread copy', () => {
    const config = markOrigins(buildConfig());

    expect(getOrigin({ ...config.collections[1] })).toBe(getOrigin(config.collections[1]));
  });
});

describe('getOrigin()', () => {
  test('returns nothing for an unmarked value', () => {
    expect(getOrigin({})).toBeUndefined();
    expect(getOrigin(undefined)).toBeUndefined();
  });
});

describe('copyOrigin()', () => {
  test('copies an ID', () => {
    const { collections } = markOrigins(buildConfig());

    expect(getOrigin(copyOrigin(collections[1], {}))).toBe(getOrigin(collections[1]));
  });

  test('leaves the object as is if there is none', () => {
    const target = {};

    expect(copyOrigin({}, target)).toBe(target);
    expect(getOrigin(target)).toBeUndefined();
  });
});
