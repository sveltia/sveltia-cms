import { describe, expect, test } from 'vitest';

import { removeEmptyValues } from './empty-values';

describe('removeEmptyValues()', () => {
  test('removes the empty items of the lists of objects, at any depth', () => {
    /** @type {Record<string, any>} */
    const config = {
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [
            null,
            { name: 'blocks', widget: 'list', types: [null, { name: 'quote', fields: [null] }] },
          ],
        },
        null,
        { name: 'pages', files: [undefined, { name: 'about', fields: [] }] },
      ],
      singletons: [null, { name: 'home', field_groups: [null, { name: 'hero', fields: [null] }] }],
    };

    removeEmptyValues(config);
    expect(config).toEqual({
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'blocks', widget: 'list', types: [{ name: 'quote', fields: [] }] }],
        },
        { name: 'pages', files: [{ name: 'about', fields: [] }] },
      ],
      singletons: [{ name: 'home', field_groups: [{ name: 'hero', fields: [] }] }],
    });
  });

  test('removes the empty items of the folders of nested entries', () => {
    /** @type {Record<string, any>} */
    const config = {
      collections: [{ name: 'pages', nested: { folders: [null, { path: 'news' }] } }],
    };

    removeEmptyValues(config);
    expect(config.collections[0].nested.folders).toEqual([{ path: 'news' }]);
  });

  test('removes the empty items of the fieldsets', () => {
    /** @type {Record<string, any>} */
    const config = {
      fieldsets: {
        link: [null, { name: 'cta', widget: 'object', fields: [undefined, { name: 'url' }] }],
        invalid: 'url',
      },
    };

    removeEmptyValues(config);
    expect(config).toEqual({
      fieldsets: {
        link: [{ name: 'cta', widget: 'object', fields: [{ name: 'url' }] }],
        invalid: 'url',
      },
    });
  });

  test('removes the empty options telling the types of collections apart', () => {
    /** @type {Record<string, any>} */
    const config = {
      collections: [
        { name: 'posts', folder: 'content/posts', files: null, file: null },
        { name: 'pages', files: [], folder: null },
        { divider: null },
      ],
    };

    removeEmptyValues(config);
    expect(config).toEqual({
      collections: [
        { name: 'posts', folder: 'content/posts' },
        { name: 'pages', files: [] },
        { divider: null },
      ],
    });
  });

  test('removes the collection lists of another type, and their items that aren’t objects', () => {
    /** @type {Record<string, any>} */
    const config = {
      collections: [
        'posts',
        1,
        ['pages'],
        { name: 'pages', files: ['about', { name: 'home', file: 'home.md' }] },
        { name: 'docs', files: 'docs' },
      ],
      singletons: [true, { name: 'settings', file: 'settings.md' }],
    };

    removeEmptyValues(config);
    expect(config).toEqual({
      collections: [
        { name: 'pages', files: [{ name: 'home', file: 'home.md' }] },
        // Reported against the JSON schema, and skipped by the parser
        { name: 'docs', files: 'docs' },
      ],
      singletons: [{ name: 'settings', file: 'settings.md' }],
    });

    /** @type {Record<string, any>} */
    const other = { collections: 'posts', singletons: { name: 'settings' } };

    removeEmptyValues(other);
    expect(other).toEqual({});
  });

  test('leaves other values and lists as they are', () => {
    /** @type {Record<string, any>} */
    const config = {
      collections: [
        { name: 'posts', bulk_edit: { fields: ['title', ''] }, summary_fields: [null] },
      ],
      media_folder: 'static',
    };

    removeEmptyValues(config);
    expect(config).toEqual({
      collections: [
        { name: 'posts', bulk_edit: { fields: ['title', ''] }, summary_fields: [null] },
      ],
      media_folder: 'static',
    });
  });
});
