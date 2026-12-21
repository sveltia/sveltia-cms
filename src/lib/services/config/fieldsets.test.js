import { beforeEach, describe, expect, test, vi } from 'vitest';

import { expandConfigFieldsets, isFieldsetInclude } from './fieldsets';

const { mockAddMessage } = vi.hoisted(() => ({ mockAddMessage: vi.fn() }));

vi.mock('$lib/services/config/parser/utils/validator', () => ({ addMessage: mockAddMessage }));

const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

/**
 * Expand the fieldsets in a configuration with one collection.
 * @param {Record<string, any>} fieldsets Fieldsets.
 * @param {any} fields Fields of the collection.
 * @returns {any} Expanded fields.
 */
const expandFields = (fieldsets, fields) => {
  /** @type {any} */
  const config = { fieldsets, collections: [{ name: 'posts', folder: 'posts', fields }] };

  expandConfigFieldsets(config, collectors);

  return config.collections[0].fields;
};

/**
 * Get the messages reported, with the key path of the field each is about.
 * @returns {any[]} String key, values and key path of each message.
 */
const getMessages = () =>
  mockAddMessage.mock.calls.map(([{ strKey, values, context }]) => [
    strKey,
    values,
    context.typedKeyPath,
  ]);

const link = [{ name: 'label' }, { name: 'url' }];

describe('isFieldsetInclude()', () => {
  test('tells an include from a field', () => {
    expect(isFieldsetInclude({ include: 'link' })).toBe(true);
    expect(isFieldsetInclude({ include: '' })).toBe(true);
    expect(isFieldsetInclude({ name: 'files', widget: 'custom', include: '*.pdf' })).toBe(false);
    expect(isFieldsetInclude({ include: ['link'] })).toBe(false);
    expect(isFieldsetInclude({ name: 'link' })).toBe(false);
    expect(isFieldsetInclude('link')).toBe(false);
    expect(isFieldsetInclude(null)).toBe(false);
    expect(isFieldsetInclude(undefined)).toBe(false);
  });
});

describe('expandConfigFieldsets()', () => {
  beforeEach(() => {
    mockAddMessage.mockReset();
  });

  test('replaces the includes wherever fields are defined, and removes the option', () => {
    const include = { include: 'link' };

    /** @type {any} */
    const config = {
      fieldsets: { link },
      collections: [
        {
          name: 'posts',
          folder: 'posts',
          fields: [{ name: 'title' }, { ...include }, { name: 'body' }],
          index_file: { fields: [{ ...include }] },
        },
        { name: 'news', folder: 'news', fields: [{ name: 'title' }], index_file: true },
        { name: 'pages', files: [{ name: 'about', file: 'a.md', fields: [{ ...include }] }] },
        { divider: true },
      ],
      singletons: [{ name: 'home', file: 'h.md', fields: [{ ...include }] }, { divider: true }],
    };

    expandConfigFieldsets(config, collectors);

    expect(config).toEqual({
      collections: [
        {
          name: 'posts',
          folder: 'posts',
          fields: [{ name: 'title' }, ...link, { name: 'body' }],
          index_file: { fields: link },
        },
        { name: 'news', folder: 'news', fields: [{ name: 'title' }], index_file: true },
        { name: 'pages', files: [{ name: 'about', file: 'a.md', fields: link }] },
        { divider: true },
      ],
      singletons: [{ name: 'home', file: 'h.md', fields: link }, { divider: true }],
    });
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('replaces the includes in nested fields and variable types', () => {
    const blocks = [{ name: 'hero', widget: 'object', fields: [{ include: 'link' }] }];

    expect(
      expandFields({ link, blocks }, [
        { name: 'cta', widget: 'object', fields: [{ include: 'link' }] },
        {
          name: 'rows',
          widget: 'list',
          field: { name: 'row', widget: 'object', fields: [{ include: 'link' }] },
        },
        {
          name: 'sections',
          widget: 'list',
          types: [{ include: 'blocks' }, { name: 'quote', fields: [{ include: 'link' }] }],
        },
        { name: 'box', widget: 'object', types: [{ include: 'blocks' }, { name: 'empty' }] },
      ]),
    ).toEqual([
      { name: 'cta', widget: 'object', fields: link },
      { name: 'rows', widget: 'list', field: { name: 'row', widget: 'object', fields: link } },
      {
        name: 'sections',
        widget: 'list',
        types: [
          { name: 'hero', widget: 'object', fields: link },
          { name: 'quote', fields: link },
        ],
      },
      {
        name: 'box',
        widget: 'object',
        types: [{ name: 'hero', widget: 'object', fields: link }, { name: 'empty' }],
      },
    ]);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('gives each include a copy of the fields', () => {
    const [a, b] = expandFields({ link }, [
      { name: 'a', widget: 'object', fields: [{ include: 'link' }] },
      { name: 'b', widget: 'object', fields: [{ include: 'link' }] },
    ]);

    expect(a.fields).toEqual(b.fields);
    expect(a.fields[0]).not.toBe(b.fields[0]);
    expect(a.fields[0]).not.toBe(link[0]);
  });

  test('replaces the includes of a fieldset in another one', () => {
    expect(
      expandFields({ link, card: [{ name: 'title' }, { include: 'link' }] }, [{ include: 'card' }]),
    ).toEqual([{ name: 'title' }, ...link]);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('accepts any variable type written in a field of a fieldset', () => {
    const blocks = {
      name: 'blocks',
      widget: 'list',
      types: [{ name: 'divider' }, { name: 'hero', fields: [{ name: 'heading' }] }],
    };

    expect(expandFields({ page: [blocks] }, [{ include: 'page' }])).toEqual([blocks]);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('leaves the options of other fields alone', () => {
    const fields = [
      { name: 'cover', widget: 'image', fields: ['src', { property: 'alt' }] },
      { name: 'files', widget: 'custom', include: 'link', fields: [{ include: 'link' }] },
    ];

    expect(expandFields({ link }, structuredClone(fields))).toEqual(fields);
  });

  test('reports a fieldset that doesn’t exist', () => {
    expect(
      expandFields({ link }, [
        { name: 'title' },
        { include: 'links' },
        { name: 'cta', widget: 'object', fields: [{ include: 'constructor' }] },
        {
          name: 'blocks',
          widget: 'list',
          types: [{ include: 'nope' }, { name: 'hero', fields: [{ include: 'missing' }] }],
        },
        {
          name: 'outer',
          widget: 'object',
          fields: [{ name: 'inner', widget: 'object', fields: [{ include: 'gone' }] }],
        },
      ]),
    ).toEqual([
      { name: 'title' },
      { name: 'cta', widget: 'object', fields: [] },
      { name: 'blocks', widget: 'list', types: [{ name: 'hero', fields: [] }] },
      {
        name: 'outer',
        widget: 'object',
        fields: [{ name: 'inner', widget: 'object', fields: [] }],
      },
    ]);
    expect(getMessages()).toEqual([
      ['fieldset_not_found', { name: 'links' }, undefined],
      ['fieldset_not_found', { name: 'constructor' }, 'cta'],
      ['fieldset_not_found', { name: 'nope' }, 'blocks.*'],
      ['fieldset_not_found', { name: 'missing' }, 'blocks.*<hero>'],
      ['fieldset_not_found', { name: 'gone' }, 'outer.inner'],
    ]);
  });

  test('tells where an include is', () => {
    /** @type {any} */
    const config = {
      collections: [
        { name: 'posts', fields: [], index_file: { fields: [{ include: 'x' }] } },
        { name: 'pages', files: [{ name: 'about', fields: [{ include: 'x' }] }] },
      ],
      singletons: [{ name: 'home', fields: [{ include: 'x' }] }],
    };

    const { collections, singletons } = config;

    expandConfigFieldsets(config, collectors);
    expect(mockAddMessage.mock.calls.map(([{ context }]) => context)).toEqual([
      { collection: collections[0], isIndexFile: true },
      { collection: collections[1], collectionFile: collections[1].files[0] },
      { collectionFile: singletons[0] },
    ]);
  });

  test('reports a fieldset that includes itself', () => {
    expect(
      expandFields(
        {
          card: [
            { name: 'title' },
            { name: 'footer', widget: 'object', fields: [{ include: 'actions' }] },
          ],
          actions: [{ include: 'card' }],
          self: [{ include: 'self' }],
        },
        [{ include: 'card' }, { include: 'self' }],
      ),
    ).toEqual([{ name: 'title' }, { name: 'footer', widget: 'object', fields: [] }]);
    expect(getMessages()).toEqual([
      ['circular_fieldset', { path: 'card → actions → card' }, 'footer'],
      ['circular_fieldset', { path: 'self → self' }, undefined],
    ]);
  });

  test('reports the fields that can’t be variable types', () => {
    expect(
      expandFields(
        {
          link,
          mixed: [
            { name: 'hero', widget: 'object', fields: link },
            { name: 'box', widget: 'object', types: [{ name: 'a' }] },
            { include: 'link' },
            'stray',
          ],
        },
        [{ name: 'blocks', widget: 'list', types: [{ include: 'mixed' }, { name: 'quote' }] }],
      ),
    ).toEqual([
      {
        name: 'blocks',
        widget: 'list',
        types: [{ name: 'hero', widget: 'object', fields: link }, 'stray', { name: 'quote' }],
      },
    ]);
    expect(getMessages()).toEqual([
      ['fieldset_invalid_type', { fieldset: 'mixed', name: 'box' }, 'blocks.*'],
      ['fieldset_invalid_type', { fieldset: 'link', name: 'label' }, 'blocks.*'],
      ['fieldset_invalid_type', { fieldset: 'link', name: 'url' }, 'blocks.*'],
    ]);
  });

  test('replaces the includes along with the properties of an SEO field', () => {
    expect(
      expandFields(
        {
          social: [{ name: 'creator' }, { include: 'more' }],
          more: [{ name: 'card', widget: 'select' }, null],
        },
        [
          {
            name: 'seo',
            widget: 'seo',
            fields: ['title', { name: 'description' }, { include: 'social' }],
          },
        ],
      ),
    ).toEqual([
      {
        name: 'seo',
        widget: 'seo',
        fields: [
          'title',
          { name: 'description' },
          // A field without a type would be taken for a property
          { name: 'creator', widget: 'string' },
          { name: 'card', widget: 'select' },
          null,
        ],
      },
    ]);
  });

  test('leaves out the errors without the collectors', () => {
    /** @type {any} */
    const config = { singletons: [{ name: 'home', fields: [{ include: 'private' }] }] };

    expandConfigFieldsets(config);
    expect(config).toEqual({ singletons: [{ name: 'home', fields: [] }] });
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('handles options of another type, which the schema reports', () => {
    expect(
      expandFields({ link: 'label' }, [
        null,
        'title',
        { include: 'link' },
        { name: 'cta', widget: 'object', fields: 'link', types: {}, field: 'a' },
        { name: 'tags', widget: 'list', field: { include: 'link' } },
      ]),
    ).toEqual([
      null,
      'title',
      { name: 'cta', widget: 'object', fields: 'link', types: {}, field: 'a' },
      { name: 'tags', widget: 'list', field: { include: 'link' } },
    ]);
    expect(expandFields(/** @type {any} */ ([]), 'title')).toBe('title');
    expect(mockAddMessage).not.toHaveBeenCalled();

    /** @type {any} */
    const config = { collections: [{ name: 'pages', files: 'about' }], singletons: [] };

    expandConfigFieldsets(config, collectors);
    expect(config).toEqual({ collections: [{ name: 'pages', files: 'about' }], singletons: [] });
  });
});
