import { beforeEach, describe, expect, test, vi } from 'vitest';

import { checkConfig } from './check';
import { MAX_FIELDSET_DEPTH, MIN_FIELDSET_DEPTH } from './fieldset-include';
import { expandConfigFieldsets, MAX_REPEATED_FIELDSET_ITEMS } from './fieldsets';
import { getFirstKeyPath } from './repeated-key-paths';

const { mockAddMessage } = vi.hoisted(() => ({ mockAddMessage: vi.fn() }));

vi.mock('$lib/services/config/parser/utils/validator', async (importOriginal) => ({
  ...(await importOriginal()),
  addMessage: mockAddMessage,
}));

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
      ['fieldset_in_own_list', { name: 'self', path: 'self → self' }, undefined],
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

/**
 * Get the fieldsets of a list of blocks, where a box holds more blocks.
 * @param {any} [maxDepth] The `max_depth` option of the include that closes the loop.
 * @param {any[]} [boxFields] Fields of a box, before the list of its children.
 * @returns {Record<string, any>} Fieldsets.
 */
const getBlocks = (maxDepth, boxFields = [{ name: 'title' }]) => ({
  blocks: [
    { name: 'text', widget: 'object', fields: [{ name: 'body', widget: 'text' }] },
    {
      name: 'box',
      widget: 'object',
      fields: [
        ...boxFields,
        {
          name: 'children',
          widget: 'list',
          types: [
            { include: 'blocks', ...(maxDepth === undefined ? {} : { max_depth: maxDepth }) },
          ],
        },
      ],
    },
  ],
});

/**
 * Get the fields of a collection with a list of blocks, as a new object each time, as they’re
 * expanded in place.
 * @returns {any[]} Fields.
 */
const getRoot = () => [{ name: 'content', widget: 'list', types: [{ include: 'blocks' }] }];

/**
 * Get the names of the boxes nested in each other, from the types of a list.
 * @param {any[]} types Variable types.
 * @returns {number} Number of boxes on the path.
 */
const countBoxes = (types) => {
  const box = types.find(({ name }) => name === 'box');

  if (!box) {
    return 0;
  }

  const children = box.fields.find((/** @type {any} */ { name }) => name === 'children');

  return 1 + (children ? countBoxes(children.types) : 0);
};

describe('expandConfigFieldsets() with a fieldset that includes itself', () => {
  beforeEach(() => {
    mockAddMessage.mockReset();
  });

  test.each([MIN_FIELDSET_DEPTH, 5, MAX_FIELDSET_DEPTH])(
    'repeats it %i times, then drops the lists left empty',
    (depth) => {
      const [{ types }] = expandFields(getBlocks(depth), getRoot());

      expect(countBoxes(types)).toBe(depth);

      let list = types;

      for (let level = 1; level < depth; level += 1) {
        expect(list.map((/** @type {any} */ { name }) => name)).toEqual(['text', 'box']);
        list = list[1].fields[1].types;
      }

      // The deepest box keeps its title only
      expect(list[1].fields).toEqual([{ name: 'title' }]);
      expect(mockAddMessage).not.toHaveBeenCalled();
    },
  );

  test('gives every level a copy of its own', () => {
    const [{ types }] = expandFields(getBlocks(3), getRoot());
    const inner = types[1].fields[1].types;

    expect(inner[0]).toEqual(types[0]);
    expect(inner[0]).not.toBe(types[0]);
    expect(inner[0].fields).not.toBe(types[0].fields);
  });

  test('removes a variable type left without fields, keeping the other types', () => {
    const [{ types }] = expandFields(getBlocks(2, []), getRoot());
    const second = types[1].fields[0].types;

    expect(types.map((/** @type {any} */ { name }) => name)).toEqual(['text', 'box']);
    expect(second.map((/** @type {any} */ { name }) => name)).toEqual(['text']);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('works with the fields of List and Object fields, directly or not', () => {
    const fieldsets = {
      menu: [
        { name: 'label' },
        { name: 'items', widget: 'list', fields: [{ include: 'menu', max_depth: 3 }] },
      ],
      card: [
        { name: 'title' },
        { name: 'footer', widget: 'object', fields: [{ include: 'actions' }] },
      ],
      actions: [
        { name: 'cta' },
        { name: 'more', widget: 'object', fields: [{ include: 'card', max_depth: 2 }] },
      ],
    };

    expect(expandFields(fieldsets, [{ include: 'menu' }, { include: 'card' }])).toEqual([
      { name: 'label' },
      {
        name: 'items',
        widget: 'list',
        fields: [{ name: 'label' }, { name: 'items', widget: 'list', fields: [{ name: 'label' }] }],
      },
      { name: 'title' },
      {
        name: 'footer',
        widget: 'object',
        fields: [
          { name: 'cta' },
          {
            name: 'more',
            widget: 'object',
            fields: [
              { name: 'title' },
              { name: 'footer', widget: 'object', fields: [{ name: 'cta' }] },
            ],
          },
        ],
      },
    ]);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('bounds an indirect loop wherever it is entered', () => {
    const fieldsets = {
      card: [{ name: 'footer', widget: 'object', fields: [{ name: 'a' }, { include: 'actions' }] }],
      actions: [{ name: 'more', widget: 'object', fields: [{ include: 'card', max_depth: 2 }] }],
    };

    const [more] = expandFields(fieldsets, [{ include: 'actions' }]);

    // `card` is there twice, and `actions` three times, the last of which is left empty and removed
    expect(more.fields[0].fields[1].fields).toEqual([
      { name: 'footer', widget: 'object', fields: [{ name: 'a' }] },
    ]);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('reports the invalid `max_depth` of an indirect loop only', () => {
    const fieldsets = {
      card: [{ name: 'footer', widget: 'object', fields: [{ include: 'actions' }] }],
      actions: [{ name: 'more', widget: 'object', fields: [{ include: 'card', max_depth: 11 }] }],
    };

    expandFields(fieldsets, [{ include: 'card' }, { include: 'actions' }]);
    expect(getMessages().every(([strKey]) => strKey === 'invalid_fieldset_max_depth')).toBe(true);
  });

  test('reports an include without `max_depth` beside one with it', () => {
    const fieldsets = {
      node: [
        { name: 'a', widget: 'object', fields: [{ include: 'node', max_depth: 2 }] },
        { name: 'b', widget: 'object', fields: [{ name: 'c' }, { include: 'node' }] },
      ],
    };

    expandFields(fieldsets, [{ include: 'node' }]);
    expect(getMessages().map(([strKey, values]) => [strKey, values])).toContainEqual([
      'circular_fieldset',
      { path: 'node → node' },
    ]);
  });

  test('cascades the removal up, through the single subfield of a List field too', () => {
    const fieldsets = {
      tree: [
        { name: 'id' },
        {
          name: 'wrapper',
          widget: 'object',
          fields: [
            {
              name: 'rows',
              widget: 'list',
              field: {
                name: 'row',
                widget: 'object',
                types: [{ name: 'node', fields: [{ include: 'tree', max_depth: 2 }] }],
              },
            },
          ],
        },
      ],
    };

    const [, wrapper] = expandFields(fieldsets, [{ include: 'tree' }]);

    expect(wrapper.fields[0].field.types[0].fields).toEqual([{ name: 'id' }]);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('leaves the lists that were empty, or emptied by an error', () => {
    const fieldsets = {
      node: [
        { name: 'id' },
        { name: 'none', widget: 'object', fields: [] },
        { name: 'bad', widget: 'object', fields: [{ include: 'nope' }] },
        {
          name: 'mixed',
          widget: 'object',
          fields: [{ include: 'nope' }, { include: 'node', max_depth: 2 }],
        },
        { name: 'kids', widget: 'list', types: [{ name: 'none', fields: [] }] },
        { name: 'row', widget: 'list', field: { name: 'row', widget: 'object', fields: [] } },
      ],
    };

    const [, , , mixed] = expandFields(fieldsets, [{ include: 'node' }]);
    const inner = mixed.fields;

    expect(inner.map((/** @type {any} */ { name }) => name)).toEqual([
      'id',
      'none',
      'bad',
      'mixed',
      'kids',
      'row',
    ]);
    // Emptied by the limit and by an error
    expect(inner[3].fields).toEqual([]);
    // Reported for each place outside the repeat, but not again within it
    expect(getMessages().map(([strKey, , typedKeyPath]) => [strKey, typedKeyPath])).toEqual([
      ['fieldset_not_found', 'bad'],
      ['fieldset_not_found', 'mixed'],
    ]);
  });

  test('doesn’t limit an include that isn’t in its own fieldset', () => {
    expect(
      expandFields({ link }, [
        { include: 'link', max_depth: 2 },
        { include: 'link', max_depth: 2 },
      ]),
    ).toEqual([...link, ...link]);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('reports a loop without the `max_depth` option', () => {
    const [{ types }] = expandFields(getBlocks(), getRoot());

    expect(countBoxes(types)).toBe(1);
    expect(types[1].fields[1].types).toEqual([]);
    expect(getMessages()).toEqual([
      ['circular_fieldset', { path: 'blocks → blocks' }, 'content.*<box>.children.*'],
    ]);
  });

  test.each([undefined, 3])(
    'reports a fieldset put into its own list, with `max_depth` %s',
    (depth) => {
      const include = depth ? { max_depth: depth } : {};

      expect(
        expandFields(
          {
            self: [{ include: 'self', ...include }],
            a: [{ include: 'b' }],
            b: [{ include: 'a', ...include }],
          },
          [{ include: 'self' }, { include: 'a' }],
        ),
      ).toEqual([]);
      expect(getMessages()).toEqual([
        ['fieldset_in_own_list', { name: 'self', path: 'self → self' }, undefined],
        ['fieldset_in_own_list', { name: 'a', path: 'a → b → a' }, undefined],
      ]);
    },
  );

  test('compares a loop with the latest include of the fieldset', () => {
    const fieldsets = {
      a: [
        { name: 'box', widget: 'object', fields: [{ include: 'a', max_depth: 3 }] },
        { include: 'a', max_depth: 3 },
      ],
    };

    expandFields(fieldsets, [{ include: 'a' }]);

    // The bare include follows a box in each list, so an earlier include is separated by a field
    expect(getMessages().map(([strKey, { path }]) => [strKey, path])).toEqual([
      ['fieldset_in_own_list', 'a → a → a → a'],
      ['fieldset_in_own_list', 'a → a'],
    ]);
  });

  test.each([1, 11, 2.5, '3', true])('reports `max_depth: %s`', (depth) => {
    const [{ types }] = expandFields(getBlocks(depth), getRoot());

    expect(countBoxes(types)).toBe(1);
    expect(types[1].fields[1].types).toEqual([]);
    expect(getMessages()).toEqual([
      [
        'invalid_fieldset_max_depth',
        { name: 'blocks', min: '2', max: '10' },
        'content.*<box>.children.*',
      ],
    ]);
  });

  test('reports an invalid `max_depth` on any include', () => {
    expect(expandFields({ link }, [{ include: 'link', max_depth: 0 }])).toEqual(link);
    expect(getMessages()).toEqual([
      ['invalid_fieldset_max_depth', { name: 'link', min: '2', max: '10' }, undefined],
    ]);
  });

  test('reports a problem in a repeated fieldset once', () => {
    const [{ types }] = expandFields(getBlocks(5, [{ include: 'gone' }]), getRoot());

    expect(countBoxes(types)).toBeGreaterThan(1);
    // The same problem isn’t reported again at the other depths
    expect(mockAddMessage).toHaveBeenCalledTimes(1);
  });

  /**
   * Get fieldsets whose expansion is far too large: 3 includes of itself at each of 10 levels.
   * @returns {Record<string, any>} Fieldsets.
   */
  const getHugeFieldsets = () => ({
    huge: ['a', 'b', 'c'].map((name) => ({
      name,
      widget: 'object',
      fields: [{ name: 'title' }, { include: 'huge', max_depth: 10 }],
    })),
  });

  /**
   * Count the fields in a list, at any depth.
   * @param {any[]} fields Fields.
   * @returns {number} Count.
   */
  const countFields = (fields) =>
    fields.reduce((count, { fields: subfields = [] }) => count + 1 + countFields(subfields), 0);

  test('stops repeating once there are too many fields', () => {
    const fieldsets = { ...getHugeFieldsets(), link };

    /** @type {any} */
    const config = {
      fieldsets,
      singletons: [
        { name: 'a', fields: [{ include: 'huge' }] },
        { name: 'b', fields: [{ include: 'huge' }, { include: 'link' }] },
      ],
    };

    expandConfigFieldsets(config, collectors);

    const [first, second] = config.singletons;

    // A few items more than the limit are those of the lists being expanded when it was hit
    expect(countFields(first.fields)).toBeLessThan(MAX_REPEATED_FIELDSET_ITEMS + 50);
    expect(countFields(first.fields)).toBeGreaterThan(MAX_REPEATED_FIELDSET_ITEMS / 2);
    // The fieldset gives nothing afterwards, but the other includes are still replaced
    expect(second.fields).toEqual(link);
    expect(getMessages()).toEqual([
      ['fieldset_too_large', { name: 'huge', max: '20,000' }, expect.any(String)],
    ]);
  });

  test('stops with many fieldsets including each other, before any is repeated', () => {
    const names = Array.from({ length: 12 }, (_, i) => `set${i}`);

    const fieldsets = Object.fromEntries(
      names.map((name) => [
        name,
        [
          { name: `${name}_title` },
          ...names
            .filter((other) => other !== name)
            .map((other) => ({
              name: `${name}_${other}`,
              widget: 'object',
              fields: [{ include: other, max_depth: 2 }],
            })),
        ],
      ]),
    );

    expect(countFields(expandFields(fieldsets, [{ include: 'set0' }]))).toBeLessThan(
      MAX_REPEATED_FIELDSET_ITEMS + 200,
    );
    expect(getMessages().map(([strKey]) => strKey)).toEqual(['fieldset_too_large']);
  });

  test('doesn’t count the fields outside of a repeat', () => {
    const many = Array.from({ length: MAX_REPEATED_FIELDSET_ITEMS + 1 }, (_, i) => ({
      name: `f${i}`,
    }));

    expect(expandFields({ many }, [{ include: 'many' }])).toHaveLength(many.length);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('gives the same result without the collectors', () => {
    /** @type {any} */
    const config = {
      fieldsets: getHugeFieldsets(),
      singletons: [{ name: 'a', fields: [{ include: 'huge' }] }],
    };

    const copy = structuredClone(config);

    expandConfigFieldsets(config);
    expect(mockAddMessage).not.toHaveBeenCalled();
    expandConfigFieldsets(copy, collectors);
    expect(config).toEqual(copy);
  });
});

describe('expandConfigFieldsets() and the `default` option', () => {
  beforeEach(() => {
    mockAddMessage.mockReset();
  });

  test('takes the names from the fieldsets listed in one that reached the limit', () => {
    const fieldsets = {
      a: [{ name: 'box', widget: 'object', fields: [{ name: 'id' }, { include: 'list' }] }],
      list: [
        {
          name: 'children',
          widget: 'list',
          types: [{ include: 'b', max_depth: 2 }, { name: 'custom' }],
          default: [{ type: 'box' }, { type: 'custom' }, { type: 'other' }, 'stray'],
        },
      ],
      // Bare includes of each other, a missing one, one that isn’t a list, and items without a name
      b: [{ include: 'a' }, { include: 'c' }, { include: 'nope' }, null, { widget: 'x' }],
      d: 'label',
      c: [{ include: 'b' }, { include: 'd' }],
    };

    const [box] = expandFields(fieldsets, [{ include: 'a' }]);
    const [second] = box.fields[1].types;
    const [third] = second.fields[1].types;

    expect(third.fields[1].default).toEqual([{ type: 'custom' }, { type: 'other' }, 'stray']);
  });

  test('drops the default of an Object field naming a type the limit removed', () => {
    const fieldsets = {
      a: [
        {
          name: 'box',
          widget: 'object',
          fields: [
            { name: 'id' },
            {
              name: 'one',
              widget: 'object',
              types: [{ include: 'a', max_depth: 2 }, { name: 'custom' }],
              default: { type: 'box' },
            },
          ],
        },
      ],
    };

    const [box] = expandFields(fieldsets, [{ include: 'a' }]);
    const [second] = box.fields[1].types;

    expect(box.fields[1].default).toEqual({ type: 'box' });
    expect(second.fields[1]).not.toHaveProperty('default');
  });

  test('leaves a default of another shape alone', async () => {
    const fieldsets = {
      a: [
        { name: 'id' },
        { name: 'kids', widget: 'list', default: 'x', fields: [{ include: 'a', max_depth: 2 }] },
        { name: 'kid', widget: 'object', default: 'x', fields: [{ include: 'a', max_depth: 2 }] },
        {
          name: 'keep',
          widget: 'object',
          default: {},
          fields: [{ name: 'x' }, { include: 'a', max_depth: 2 }],
        },
      ],
    };

    const fields = expandFields(fieldsets, [{ include: 'a' }]);

    expect(fields[1].default).toBe('x');
    expect(fields[2].default).toBe('x');
    expect(fields[3].default).toEqual({});
  });
});

describe('expandConfigFieldsets() and the configuration parser', () => {
  beforeEach(() => {
    mockAddMessage.mockReset();
  });

  /**
   * Check a configuration with a list of blocks.
   * @param {Record<string, any>} fieldsets Fieldsets.
   * @param {any[]} [ownFields] Fields of the collection, besides its title.
   * @returns {Promise<{ fields: any[], messages: any[] }>} Fields of the collection, and the
   * messages.
   */
  const check = async (fieldsets, ownFields = getRoot()) => {
    const found = { errors: new Set(), warnings: new Set() };

    const config = /** @type {any} */ (
      await checkConfig(
        /** @type {any} */ ({
          backend: { name: 'github', repo: 'owner/repo' },
          media_folder: 'static',
          fieldsets,
          collections: [
            { name: 'posts', folder: 'posts', fields: [{ name: 'title' }, ...ownFields] },
          ],
        }),
        /** @type {any} */ (found),
        { validateSchema: vi.fn() },
      )
    );

    return {
      fields: config.collections[0].fields,
      messages: getMessages().map(([strKey, , typedKeyPath]) => [strKey, typedKeyPath]),
    };
  };

  const text = { name: 'text', widget: 'object', fields: [{ name: 'body' }] };

  /**
   * Get a List field of blocks, up to 3 levels of them.
   * @param {Record<string, any>} [options] More options.
   * @returns {Record<string, any>} Field.
   */
  const getChildren = (options) => ({
    name: 'children',
    widget: 'list',
    types: [{ include: 'blocks', max_depth: 3 }],
    ...options,
  });

  /**
   * Get the boxes on each level of an expanded `content` field.
   * @param {any[]} fields Fields of the collection.
   * @returns {any[]} Boxes, from the outermost one.
   */
  const getBoxes = (fields) => {
    const boxes = [];
    let box = fields[1].types.find((/** @type {any} */ { name }) => name === 'box');

    while (box) {
      boxes.push(box);
      box = box.fields
        .find((/** @type {any} */ { name }) => name === 'children')
        ?.types.find((/** @type {any} */ { name }) => name === 'box');
    }

    return boxes;
  };

  test('removes a type the limit removed from the `default` option', async () => {
    const defaultValue = [{ type: 'box' }, { type: 'text' }, { type: 'typo' }];
    const children = getChildren({ default: defaultValue });
    const box = { name: 'box', widget: 'object', fields: [children] };
    const { fields, messages } = await check({ blocks: [text, box] });

    expect(getBoxes(fields).map((b) => b.fields[0].default)).toEqual([
      defaultValue,
      defaultValue.slice(1),
    ]);
    // The typo is reported at both levels, and nothing else
    expect(messages).toEqual([
      ['list_field_invalid_default_type', 'content.*<box>.children'],
      ['list_field_invalid_default_type', 'content.*<box>.children.*<box>.children'],
    ]);
    expect(children.default).toBe(defaultValue);
    expect(defaultValue).toHaveLength(3);
  });

  test('drops a `default` option with nothing left', async () => {
    const box = {
      name: 'box',
      widget: 'object',
      fields: [getChildren({ default: [{ type: 'box' }] })],
    };

    const { fields, messages } = await check({ blocks: [text, box] });

    expect(getBoxes(fields)[1].fields[0]).not.toHaveProperty('default');
    expect(messages).toEqual([]);
  });

  test('removes a subfield the limit removed from the `default` option', async () => {
    const inner = {
      name: 'inner',
      widget: 'object',
      fields: [{ name: 'label' }, getChildren()],
      default: { children: [] },
    };

    const list = {
      ...inner,
      name: 'rows',
      widget: 'list',
      default: [{ children: [], label: 'a' }],
    };

    const box = { name: 'box', widget: 'object', fields: [inner, list] };
    const found = await check({ blocks: [text, box] });

    /**
     * Get a box in one of the lists of blocks of another one.
     * @param {any} parent Box.
     * @returns {any} Box.
     */
    const getInner = (parent) =>
      parent.fields[0].fields[1].types.find((/** @type {any} */ { name }) => name === 'box');

    const second = getInner(found.fields[1].types[1]);
    const third = getInner(second);

    expect(second.fields[0].default).toEqual({ children: [] });
    expect(third.fields[0]).not.toHaveProperty('default');
    expect(third.fields[1].default).toEqual([{ label: 'a' }]);
    expect(found.messages).toEqual([]);
  });

  test('removes a type the limit left out of a list that has others', async () => {
    const children = getChildren({
      typeKey: 'kind',
      types: [{ include: 'blocks', max_depth: 3 }, { name: 'custom' }],
      default: [{ kind: 'box' }, { kind: 'custom' }],
    });

    const box = { name: 'box', widget: 'object', fields: [children] };

    const { fields, messages } = await check({
      blocks: [{ include: 'texts' }, box],
      texts: [text],
    });

    const defaults = getBoxes(fields).map((b) => b.fields[0].default);

    expect(defaults).toEqual([
      [{ kind: 'box' }, { kind: 'custom' }],
      [{ kind: 'box' }, { kind: 'custom' }],
      [{ kind: 'custom' }],
    ]);
    expect(messages).toEqual([]);
  });

  test('removes a pruned subfield of a type named by the `default` option', async () => {
    // The deepest box has no `nodes`
    const nodes = {
      name: 'nodes',
      widget: 'object',
      types: [{ include: 'blocks', max_depth: 3 }],
      default: { type: 'box', nodes: {}, oops: 1 },
    };

    const box = { name: 'box', widget: 'object', fields: [{ name: 'id' }, nodes] };
    const { fields, messages } = await check({ blocks: [text, box] });

    /**
     * Get the `nodes` field of the box among the given types.
     * @param {any[]} types Variable types.
     * @returns {any} Field.
     */
    const getNodes = (types) =>
      types.find((/** @type {any} */ { name }) => name === 'box').fields[1];

    const first = getNodes(fields[1].types);
    const second = getNodes(first.types);

    expect(first.default).toEqual(nodes.default);
    // The `box` in the list of the second level has no `nodes`
    expect(second.default).toEqual({ type: 'box', oops: 1 });
    expect(messages.map(([strKey]) => strKey)).toEqual([
      'object_field_invalid_default_key',
      'object_field_invalid_default_key',
    ]);
  });

  test('leaves out the fields whose condition names a removed one', async () => {
    const box = {
      name: 'box',
      widget: 'object',
      fields: [
        { name: 'title' },
        { name: 'caption', condition: { field: 'children', eq: 'x' } },
        { name: 'credit', condition: { all: [{ field: 'caption', ne: '' }] } },
        { name: 'note', condition: { field: 'title', ne: '' } },
        { name: 'bad', condition: [] },
        getChildren(),
      ],
    };

    const { fields, messages } = await check({ blocks: [text, box] });
    /**
     * Get the names of the fields of the box among the given types.
     * @param {any[]} types Variable types.
     * @returns {string[]} Names.
     */
    const getNames = (types) => types[1].fields.map((/** @type {any} */ { name }) => name);
    const second = fields[1].types[1].fields[5].types;
    const third = second[1].fields[5].types;

    expect(getNames(second)).toEqual(['title', 'caption', 'credit', 'note', 'bad', 'children']);
    expect(getNames(third)).toEqual(['title', 'note', 'bad']);
    // Only the condition that is wrong is reported, once per level
    expect(new Set(messages.map(([strKey]) => strKey))).toEqual(new Set(['condition_list']));
  });

  test('doesn’t take a condition for one on an outer field', async () => {
    const node = [
      { name: 'kind' },
      {
        name: 'child',
        widget: 'object',
        fields: [
          { name: 'x', condition: { field: 'kind', eq: 'a' } },
          { name: 'y' },
          { include: 'node', max_depth: 2 },
        ],
      },
    ];

    const { fields, messages } = await check({ node }, [{ include: 'node' }]);
    const [, , child] = fields;

    expect(child.fields.map((/** @type {any} */ { name }) => name)).toEqual([
      'x',
      'y',
      'kind',
      'child',
    ]);
    expect(child.fields[3].fields).toEqual([{ name: 'y' }]);
    expect(messages).toEqual([]);
  });

  test('leaves out the fields whose condition names a removed subfield', async () => {
    const node = [
      { name: 'kind' },
      {
        name: 'child',
        widget: 'object',
        fields: [{ name: 'y' }, { include: 'node', max_depth: 2 }],
      },
      { name: 'x', condition: { field: 'child.kind', eq: 'a' } },
      { name: 'z', condition: { field: 'child.y', eq: 'a' } },
    ];

    const { fields, messages } = await check({ node }, [{ include: 'node' }]);
    const [, , child, x] = fields;

    expect(x.name).toBe('x');
    expect(child.fields.map((/** @type {any} */ { name }) => name)).toEqual([
      'y',
      'kind',
      'child',
      'z',
    ]);
    expect(messages).toEqual([]);

    // A name that is wrong to begin with is reported
    const typo = await check(
      { node: node.with(2, { name: 'x', condition: { field: 'child.oops', eq: 'a' } }) },
      [{ include: 'node' }],
    );

    expect(typo.messages).toEqual([['condition_unknown_field', 'x']]);
  });

  test('leaves out a field outside the repeated part whose condition names a removed one', async () => {
    const node = [
      {
        name: 'a',
        widget: 'object',
        fields: [
          { name: 'g', condition: { field: 'a', eq: 'x' } },
          { include: 'node', max_depth: 2 },
        ],
      },
      { name: 'c' },
    ];

    const { fields, messages } = await check({ node }, [{ include: 'node' }]);

    // The inner `a` would only have `g`, which depends on another `a`
    expect(fields.slice(1)).toEqual([
      { name: 'a', widget: 'object', fields: [{ name: 'c' }] },
      { name: 'c' },
    ]);
    expect(messages).toEqual([]);
  });

  test('leaves out the nested fields whose condition names a removed outer field', async () => {
    const condition = { field: 'kind', eq: 'a' };
    const include = { include: 'node', max_depth: 2 };

    const node = [
      { name: 'kind' },
      {
        name: 'child',
        widget: 'object',
        default: { y: 'b', gone: { v: 1 } },
        fields: [
          { name: 'y' },
          // Goes away along with its only subfield, then the field depending on it
          { name: 'gone', widget: 'object', fields: [{ name: 'v', condition }] },
          { name: 'after', condition: { field: 'gone.v', eq: 1 } },
          { name: 'single', widget: 'list', field: { name: 'v', condition } },
          {
            name: 'wrap',
            widget: 'object',
            default: { v: 1, w: 2 },
            thumbnail: 'v',
            fields: [{ name: 'v', widget: 'image', condition }, { name: 'w' }],
          },
          {
            name: 'mixed',
            widget: 'list',
            default: [
              { type: 'a', v: 1 },
              { type: 'b', v: 1, w: 2 },
            ],
            types: [
              { name: 'a', fields: [{ name: 'v', condition }] },
              { name: 'b', fields: [{ name: 'v', condition }, { name: 'w' }] },
            ],
          },
          // Refers to its own sibling
          {
            name: 'own',
            widget: 'object',
            fields: [{ name: 'kind' }, { name: 'v', condition }],
          },
          include,
        ],
      },
    ];

    const { fields, messages } = await check({ node }, [{ include: 'node' }]);
    const [, , child] = fields;

    expect(child.fields.map((/** @type {any} */ { name }) => name)).toEqual([
      'y',
      'gone',
      'after',
      'single',
      'wrap',
      'mixed',
      'own',
      'kind',
      'child',
    ]);
    expect(child.fields.at(-1)).toEqual({
      name: 'child',
      widget: 'object',
      default: { y: 'b' },
      fields: [
        { name: 'y' },
        { name: 'wrap', widget: 'object', default: { w: 2 }, fields: [{ name: 'w' }] },
        {
          name: 'mixed',
          widget: 'list',
          default: [{ type: 'b', w: 2 }],
          types: [{ name: 'b', fields: [{ name: 'w' }] }],
        },
        { name: 'own', widget: 'object', fields: [{ name: 'kind' }, { name: 'v', condition }] },
      ],
    });
    expect(messages).toEqual([]);
  });

  test('leaves an invalid variable type to the JSON schema when looking for conditions', () => {
    const v = { name: 'v', condition: { field: 'kind', eq: 'a' } };
    const mixed = { name: 'mixed', widget: 'list', types: ['oops', { name: 'a', fields: [v] }] };

    const node = [
      { name: 'kind' },
      { name: 'child', widget: 'object', fields: [mixed, { include: 'node', max_depth: 2 }] },
    ];

    const [, child] = expandFields({ node }, [{ include: 'node' }]);

    expect(child.fields[0]).toEqual(mixed);
    expect(child.fields.at(-1).fields).toEqual([
      { name: 'mixed', widget: 'list', types: ['oops'] },
    ]);
  });

  test('drops a `thumbnail` option whose key path has lost its end', async () => {
    const include = { include: 'node', max_depth: 2 };

    const node = [
      { name: 'pic', widget: 'image' },
      {
        name: 'wrap',
        widget: 'object',
        thumbnail: 'child.pic',
        fields: [{ name: 'child', widget: 'object', fields: [{ name: 'y' }, include] }],
      },
      {
        name: 'page',
        widget: 'object',
        thumbnail: 'seo.image',
        fields: [{ name: 'seo', widget: 'seo', fields: ['image'] }],
      },
    ];

    const { fields, messages } = await check({ node }, [{ include: 'node' }]);
    const inner = fields[2].fields[0].fields;

    expect(fields[2].thumbnail).toBe('child.pic');
    expect(inner[2]).not.toHaveProperty('thumbnail');
    expect(inner[3].thumbnail).toBe('seo.image');
    expect(messages).toEqual([]);
  });

  test('describes a circular condition the same way at every depth', async () => {
    const node = [
      { name: 'p', condition: { field: 'q', eq: 1 } },
      { name: 'q', condition: { field: 'p', eq: 1 } },
      { name: 'c', widget: 'object', fields: [{ name: 'y' }, { include: 'node', max_depth: 3 }] },
    ];

    await check({ node }, [{ include: 'node' }]);

    const calls = mockAddMessage.mock.calls.map(([{ strKey, values }]) => [strKey, values?.path]);

    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((call) => call.join()))).toEqual(
      new Set(['circular_condition,p → q → p']),
    );
  });

  test('handles the `thumbnail` and `map_key_field` options naming a removed subfield', async () => {
    const include = { include: 'node', max_depth: 2 };

    const node = [
      { name: 'id' },
      { name: 'pic', widget: 'image' },
      { name: 'a', widget: 'list', thumbnail: 'pic', fields: [{ name: 'x' }, include] },
      {
        name: 'b',
        widget: 'object',
        thumbnail: 'own<t>.src',
        fields: [{ name: 'own', widget: 'object', fields: [{ name: 'src', widget: 'image' }] }],
      },
      { name: 'c', widget: 'list', map_key_field: 'id', fields: [{ name: 'x' }, include] },
      {
        name: 'd',
        widget: 'list',
        map_key_field: 'id',
        types: [{ name: 't', fields: [{ name: 'x' }, include] }],
      },
      { name: 'e', widget: 'list', map_key_field: 'id', fields: [{ name: 'id' }, { name: 'z' }] },
    ];

    const { fields, messages } = await check({ node }, [{ include: 'node' }]);
    const [, , , a] = fields;
    const inner = a.fields.slice(1);

    expect(a.thumbnail).toBe('pic');
    expect(inner.map((/** @type {any} */ { name }) => name)).toEqual(['id', 'pic', 'a', 'b', 'e']);
    expect(inner[2]).toEqual({ name: 'a', widget: 'list', fields: [{ name: 'x' }] });
    expect(inner[3].thumbnail).toBe('own<t>.src');
    expect(messages).toEqual([]);
  });

  test('handles the `sort_by` option naming a removed subfield', async () => {
    const include = { include: 'node', max_depth: 2 };
    const sortBy = { field: 'pic' };

    const node = [
      { name: 'pic' },
      { name: 'a', widget: 'list', sort_by: sortBy, fields: [{ name: 'x' }, include] },
      { name: 'b', widget: 'list', sort_by: { field: 'x' }, fields: [{ name: 'x' }, include] },
    ];

    const { fields, messages } = await check({ node }, [{ include: 'node' }]);
    const [, , a] = fields;
    const inner = a.fields.slice(1);

    expect(a.sort_by).toEqual(sortBy);
    expect(inner[1]).not.toHaveProperty('sort_by');
    expect(inner[2].sort_by).toEqual({ field: 'x' });
    expect(sortBy).toEqual({ field: 'pic' });
    expect(messages).toEqual([]);
  });

  test('locates a mistake in a repeated field where it first appears', async () => {
    const select = { name: 'sel', widget: 'select', options: [] };
    const box = { name: 'box', widget: 'object', fields: [select, getChildren()] };

    await check({ blocks: [text, box] });

    const contexts = mockAddMessage.mock.calls.map(([{ context }]) => context);

    expect(contexts.map(({ typedKeyPath }) => typedKeyPath)).toEqual([
      'content.*<box>.sel',
      'content.*<box>.children.*<box>.sel',
      'content.*<box>.children.*<box>.children.*<box>.sel',
    ]);
    expect(new Set(contexts.map(getFirstKeyPath))).toEqual(new Set(['content.*<box>.sel']));
  });

  test('reports a fieldset with nothing but its own recursion', async () => {
    const box = { name: 'box', widget: 'object', fields: [getChildren()] };
    const { fields, messages } = await check({ blocks: [box] });

    expect(fields[1].types[0].fields).toEqual([{ name: 'children', widget: 'list', types: [] }]);
    expect(messages).toEqual([['list_field_no_subfields', 'content.*<box>.children']]);
  });

  test('gives a configuration the parser accepts', async () => {
    const found = { errors: new Set(), warnings: new Set() };

    const config = /** @type {any} */ (
      await checkConfig(
        /** @type {any} */ ({
          backend: { name: 'github', repo: 'owner/repo' },
          media_folder: 'static',
          fieldsets: getBlocks(5),
          collections: [
            { name: 'posts', folder: 'posts', fields: [{ name: 'title' }, ...getRoot()] },
          ],
        }),
        /** @type {any} */ (found),
        { validateSchema: vi.fn() },
      )
    );

    expect(countBoxes(config.collections[0].fields[1].types)).toBe(5);
    expect(mockAddMessage).not.toHaveBeenCalled();
    expect([...found.errors]).toEqual([]);
  });
});

describe('expandConfigFieldsets() with field groups', () => {
  beforeEach(() => {
    mockAddMessage.mockReset();
  });

  /**
   * Make a field group.
   * @param {string} name Name.
   * @param {any[]} fields Fields.
   * @param {Record<string, any>} [options] Other options.
   * @returns {any} Group.
   */
  const group = (name, fields, options = {}) => ({ name, fields, ...options });

  test('turns the groups of List and Object fields and variable types into `fields`', () => {
    const fields = expandFields({}, [
      {
        name: 'o',
        widget: 'object',
        field_groups: [group('a', [{ name: 'x' }]), group('b', [{ name: 'y' }], { hidden: true })],
      },
      { name: 'l', widget: 'list', field_groups: [group('a', [{ name: 'x' }])] },
      {
        name: 't',
        widget: 'list',
        types: [{ name: 'hero', field_groups: [group('a', [{ name: 'x' }], { readonly: true })] }],
      },
      { name: 's', widget: 'list', field: { name: 'o', widget: 'object', field_groups: [] } },
    ]);

    expect(fields[0]).toEqual({
      name: 'o',
      widget: 'object',
      fields: [
        { name: 'x', _fieldGroup: 'a' },
        { name: 'y', _fieldGroup: 'b', _fieldGroupHidden: true },
      ],
      _fieldGroups: [
        { name: 'a', label: 'a', hidden: false, readonly: false },
        { name: 'b', label: 'b', hidden: true, readonly: false },
      ],
    });
    expect(fields[1].fields).toEqual([{ name: 'x', _fieldGroup: 'a' }]);
    expect(fields[2].types[0].fields).toEqual([{ name: 'x', readonly: true, _fieldGroup: 'a' }]);
    expect(fields[3].field).toEqual({
      name: 'o',
      widget: 'object',
      fields: [],
      _fieldGroups: [],
    });
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('leaves the `field_groups` option of other field types alone', () => {
    const fields = expandFields({}, [
      { name: 'seo', widget: 'seo', field_groups: [] },
      { name: 'img', widget: 'image', field_groups: [] },
    ]);

    expect(fields).toEqual([
      { name: 'seo', widget: 'seo', field_groups: [] },
      { name: 'img', widget: 'image', field_groups: [] },
    ]);
  });

  test('gives the items of an include in a group the group’s properties, at any depth', () => {
    const fieldsets = {
      inner: [{ name: 'c' }],
      outer: [{ name: 'a' }, { include: 'inner' }, { name: 'o', widget: 'object', fields: [] }],
    };

    const fields = expandFields(fieldsets, [
      {
        name: 'o',
        widget: 'object',
        field_groups: [group('g', [{ include: 'outer' }], { hidden: true, readonly: true })],
      },
      { name: 'p', widget: 'object', fields: [{ include: 'outer' }] },
    ]);

    const props = { readonly: true, _fieldGroup: 'g', _fieldGroupHidden: true };

    expect(fields[0].fields).toEqual([
      { name: 'a', ...props },
      { name: 'c', ...props },
      { name: 'o', widget: 'object', fields: [], ...props },
    ]);
    // The fieldset is left as it is
    expect(fields[1].fields).toEqual([
      { name: 'a' },
      { name: 'c' },
      { name: 'o', widget: 'object', fields: [] },
    ]);
    expect(fieldsets.inner).toEqual([{ name: 'c' }]);
  });

  test('turns the groups of fields from a fieldset into `fields`, and expands their includes', () => {
    const fieldsets = {
      inner: [{ name: 'c' }],
      outer: [
        {
          name: 'o',
          widget: 'object',
          field_groups: [group('g', [{ include: 'inner' }])],
        },
      ],
    };

    const fields = expandFields(fieldsets, [{ include: 'outer' }, { include: 'outer' }]);

    expect(fields[0].fields).toEqual([{ name: 'c', _fieldGroup: 'g' }]);
    expect(fields[1].fields).toEqual([{ name: 'c', _fieldGroup: 'g' }]);
    expect(fieldsets.outer[0]).toHaveProperty('field_groups');
  });

  test('finds a fieldset that includes itself within a nested group', () => {
    const fields = expandFields(
      {
        node: [
          { name: 'title' },
          {
            name: 'child',
            widget: 'object',
            field_groups: [group('g', [{ include: 'node', max_depth: 2 }])],
          },
        ],
      },
      [{ include: 'node' }],
    );

    expect(mockAddMessage).not.toHaveBeenCalled();
    expect(fields[1].fields.map((/** @type {any} */ { name }) => name)).toEqual(['title']);
    expect(fields[1]._fieldGroups).toHaveLength(1);

    // Without `max_depth`, it’s reported as circular
    expandFields(
      {
        node: [
          { name: 'child', widget: 'object', field_groups: [group('g', [{ include: 'node' }])] },
        ],
      },
      [{ include: 'node' }],
    );
    expect(getMessages()[0][0]).toBe('circular_fieldset');
  });

  test('reports a problem with nested groups in the context of the field', () => {
    expandFields({}, [
      { name: 'l', widget: 'list', fields: [], field_groups: [group('a', [])] },
      { name: 'o', widget: 'object', types: [{ name: 't', fields: [], field_groups: [] }] },
    ]);

    expect(getMessages()).toEqual([
      ['field_groups_with_fields', undefined, 'l.*'],
      ['field_groups_with_fields', undefined, 'o<t>'],
    ]);
  });

  test('reports and throws nothing without collectors', () => {
    /** @type {any} */
    const config = {
      collections: [
        {
          name: 'posts',
          folder: 'posts',
          fields: [
            { name: 'o', widget: 'object', fields: [], field_groups: [group('a', [])] },
            { name: 'p', widget: 'object', field_groups: [group('a', []), group('a', []), {}] },
          ],
        },
      ],
    };

    expect(() => expandConfigFieldsets(config)).not.toThrow();
    expect(config.collections[0].fields[1].fields).toEqual([]);
  });
});
