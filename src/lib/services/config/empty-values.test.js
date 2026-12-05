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
      singletons: [null],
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
      singletons: [],
    });
  });

  test('removes the empty options telling the types of collections apart', () => {
    /** @type {Record<string, any>} */
    const config = {
      collections: [
        { name: 'posts', folder: 'content/posts', files: null, file: null },
        { name: 'pages', files: [], folder: null },
        { divider: null },
        'posts',
      ],
    };

    removeEmptyValues(config);
    expect(config).toEqual({
      collections: [
        { name: 'posts', folder: 'content/posts' },
        { name: 'pages', files: [] },
        { divider: null },
        'posts',
      ],
    });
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

    /** @type {Record<string, any>} */
    const other = { collections: 'posts' };

    removeEmptyValues(other);
    expect(other).toEqual({ collections: 'posts' });
  });
});
