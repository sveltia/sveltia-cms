import { describe, expect, test, vi } from 'vitest';

import { checkConfig } from '$lib/services/config/check';

import {
  addFieldset,
  checkNewFieldsetName,
  closesFieldsetLoop,
  extractFieldset,
  getAvailableFieldsets,
  getExtractableItems,
  getFieldsetHolder,
  getFieldsetNames,
  isFieldsetDeletable,
  isFieldsetUsed,
  removeFieldset,
  renameFieldset,
  resolveIncludes,
} from './fieldsets';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key), locale: { current: 'en' } }));

/**
 * Build a configuration including the `link` fieldset everywhere one can be included.
 * @returns {Record<string, any>} Configuration.
 */
const buildConfig = () => ({
  fieldsets: {
    link: [{ name: 'label' }, { name: 'url' }],
    card: [{ name: 'title' }, { include: 'link' }],
    unused: [{ name: 'note' }],
  },
  collections: [
    {
      name: 'posts',
      folder: 'posts',
      fields: [
        { include: 'link' },
        { name: 'cta', widget: 'object', fields: [{ include: 'link' }] },
        {
          name: 'rows',
          widget: 'list',
          field: { name: 'row', widget: 'object', fields: [{ include: 'link' }] },
        },
        {
          name: 'blocks',
          widget: 'list',
          types: [{ name: 'hero', fields: [{ include: 'link' }] }],
        },
        // Not a list of subfields
        { name: 'custom', widget: 'custom', fields: [{ include: 'link' }] },
      ],
      index_file: { fields: [{ include: 'link' }] },
    },
    { name: 'pages', files: [{ name: 'about', fields: [{ include: 'link' }] }, null] },
    { divider: true },
    null,
  ],
  singletons: [{ name: 'home', fields: [{ include: 'link' }] }],
});

/**
 * Get the lists in the configuration from {@link buildConfig} that include the `link` fieldset.
 * @param {Record<string, any>} config Configuration.
 * @returns {any[][]} Lists.
 */
const getLists = ({ fieldsets, collections: [posts, pages], singletons }) => [
  posts.fields.slice(0, -4),
  posts.fields.at(-4).fields,
  posts.fields.at(-3).field.fields,
  posts.fields.at(-2).types[0].fields,
  posts.index_file.fields,
  pages.files[0].fields,
  singletons[0].fields,
  fieldsets.card.slice(1),
];

describe('getFieldsetNames()', () => {
  test('lists the names', () => {
    expect(getFieldsetNames(buildConfig())).toEqual(['link', 'card', 'unused']);
    expect(getFieldsetNames({})).toEqual([]);
    expect(getFieldsetNames({ fieldsets: null })).toEqual([]);
  });
});

describe('checkNewFieldsetName()', () => {
  test('tells what’s wrong with the name', () => {
    const config = buildConfig();

    expect(checkNewFieldsetName('', config)).toBe('empty');
    expect(checkNewFieldsetName('a b', config)).toBe('invalid');
    expect(checkNewFieldsetName('link', config)).toBe('taken');
    expect(checkNewFieldsetName('seo', config)).toBeUndefined();
  });
});

describe('getFieldsetHolder()', () => {
  test('gives the fields of the fieldset and replaces them', () => {
    const config = buildConfig();
    const holder = getFieldsetHolder(config, 'link');

    expect(holder.fields).toBe(config.fieldsets.link);
    holder.fields = [];
    expect(config.fieldsets.link).toEqual([]);
    delete config.fieldsets;
    expect(holder.fields).toBeUndefined();
  });
});

describe('addFieldset()', () => {
  test('adds the fieldset, creating the option if needed', () => {
    /** @type {Record<string, any>} */
    const config = {};

    addFieldset(config, 'seo');
    addFieldset(config, 'link', [{ name: 'url' }]);
    expect(config).toEqual({ fieldsets: { seo: [], link: [{ name: 'url' }] } });
  });
});

describe('isFieldsetUsed()', () => {
  test('looks for includes everywhere', () => {
    expect(isFieldsetUsed(buildConfig(), 'link')).toBe(true);
    expect(isFieldsetUsed(buildConfig(), 'unused')).toBe(false);
    expect(
      isFieldsetUsed({ fieldsets: { a: [{ include: 'b' }], b: [], c: null }, singletons: {} }, 'b'),
    ).toBe(true);
    expect(isFieldsetUsed({}, 'link')).toBe(false);
  });
});

describe('fieldsets used in collection groups', () => {
  test('are found and renamed there', () => {
    const config = {
      fieldsets: { link: [] },
      collection_groups: [{ name: 'a', singletons: [{ fields: [{ include: 'link' }] }] }],
    };

    expect(isFieldsetUsed(config, 'link')).toBe(true);
    renameFieldset(config, 'link', 'anchor');
    expect(config.collection_groups[0].singletons[0].fields).toEqual([{ include: 'anchor' }]);
  });
});

describe('renameFieldset()', () => {
  test('renames the fieldset in place, and every include of it', () => {
    const config = buildConfig();

    renameFieldset(config, 'link', 'anchor');
    expect(Object.keys(config.fieldsets)).toEqual(['anchor', 'card', 'unused']);
    getLists(config).forEach((list) => {
      expect(list).toEqual([{ include: 'anchor' }]);
    });
    expect(config.collections[0].fields.at(-1).fields).toEqual([{ include: 'link' }]);

    renameFieldset(config, 'unused', 'note');
    expect(Object.keys(config.fieldsets)).toEqual(['anchor', 'card', 'note']);
  });

  test('renames an include along with the properties of an SEO field', () => {
    /** @type {any} */
    const config = {
      fieldsets: { link: [] },
      singletons: [
        {
          name: 'home',
          fields: [{ name: 'seo', widget: 'seo', fields: ['title', { include: 'link' }] }],
        },
      ],
    };

    renameFieldset(config, 'link', 'anchor');
    expect(config.singletons[0].fields[0].fields).toEqual(['title', { include: 'anchor' }]);
  });
});

describe('companion files', () => {
  test('have their includes found, renamed and replaced', () => {
    /** @type {Record<string, any>} */
    const config = {
      fieldsets: { link: [{ name: 'url' }] },
      collections: [{ name: 'a', companion_files: [{ name: 'b', fields: [{ include: 'link' }] }] }],
    };

    const [{ companion_files: files }] = config.collections;

    expect(isFieldsetUsed(config, 'link')).toBe(true);
    renameFieldset(config, 'link', 'url');
    expect(files[0].fields).toEqual([{ include: 'url' }]);
    removeFieldset(config, 'url');
    expect(files[0].fields).toEqual([{ name: 'url' }]);
  });
});

describe('removeFieldset()', () => {
  test('gives a type to a field put among the properties of an SEO field', () => {
    /** @type {any} */
    const config = {
      fieldsets: { link: [{ name: 'label' }] },
      singletons: [
        {
          name: 'home',
          fields: [{ name: 'seo', widget: 'seo', fields: ['title', { include: 'link' }] }],
        },
      ],
    };

    removeFieldset(config, 'link');
    expect(config.singletons[0].fields[0].fields).toEqual([
      'title',
      { name: 'label', widget: 'string' },
    ]);
  });

  test('puts a copy of the fields in place of every include', () => {
    const config = buildConfig();
    const { link } = config.fieldsets;

    removeFieldset(config, 'link');
    expect(Object.keys(config.fieldsets)).toEqual(['card', 'unused']);
    getLists(config).forEach((list) => {
      expect(list).toEqual(link);
      expect(list[0]).not.toBe(link[0]);
    });
  });

  test('keeps the order of the other fields, and the includes of other fieldsets', () => {
    /** @type {Record<string, any>} */
    const config = {
      fieldsets: { a: [{ name: 'a1' }, { include: 'b' }], b: [{ name: 'b1' }] },
      singletons: [{ fields: [{ name: 'x' }, { include: 'a' }, { name: 'y' }] }],
    };

    removeFieldset(config, 'a');
    expect(config.singletons[0].fields).toEqual([
      { name: 'x' },
      { name: 'a1' },
      { include: 'b' },
      { name: 'y' },
    ]);
  });

  test('removes the option along with the last fieldset', () => {
    /** @type {Record<string, any>} */
    const config = { fieldsets: { a: null }, singletons: [{ fields: [{ include: 'a' }] }] };

    removeFieldset(config, 'a');
    expect(config).toEqual({ singletons: [{ fields: [] }] });
  });
});

describe('resolveIncludes()', () => {
  test('puts the items of the fieldsets in place of the includes', () => {
    const config = buildConfig();

    config.fieldsets.loop = [{ name: 'a' }, { include: 'loop' }];
    expect(
      resolveIncludes(config, [
        { name: 'x' },
        { include: 'card' },
        { include: 'loop' },
        { include: 'missing' },
      ]),
    ).toEqual([
      { name: 'x' },
      { name: 'title' },
      { name: 'label' },
      { name: 'url' },
      { name: 'a' },
    ]);
    expect(resolveIncludes({}, [{ include: 'missing' }])).toEqual([]);
    expect(resolveIncludes(config, undefined)).toEqual([]);
  });
});

describe('getAvailableFieldsets()', () => {
  test('leaves out those already in the list', () => {
    const config = buildConfig();

    expect(getAvailableFieldsets(config, { list: null, isType: false })).toEqual([
      'link',
      'card',
      'unused',
    ]);
    expect(
      getAvailableFieldsets(config, {
        list: [{ name: 'a' }, { include: 'link' }],
        isType: false,
      }),
    ).toEqual(['unused']);
  });

  test('leaves out those with a name taken in the list', () => {
    const config = buildConfig();

    // Directly, or through another fieldset on either side
    expect(getAvailableFieldsets(config, { list: [{ name: 'title' }], isType: false })).toEqual([
      'link',
      'unused',
    ]);
    expect(getAvailableFieldsets(config, { list: [{ name: 'url' }], isType: false })).toEqual([
      'unused',
    ]);
    config.fieldsets.other = [{ name: 'label' }];
    expect(getAvailableFieldsets(config, { list: [{ include: 'card' }], isType: false })).toEqual([
      'unused',
    ]);
  });

  test('offers those that would include themselves, except in the top-level list', () => {
    const config = buildConfig();
    const args = { list: [], isType: false };

    // In a List or Object field, a fieldset can include itself
    expect(getAvailableFieldsets(config, { ...args, currentName: 'link' })).toEqual([
      'link',
      'card',
      'unused',
    ]);
    expect(
      getAvailableFieldsets(config, { ...args, currentName: 'link', isTopLevel: true }),
    ).toEqual(['unused']);
    // `card` includes `link`, not the other way round
    expect(
      getAvailableFieldsets(config, { ...args, currentName: 'card', isTopLevel: true }),
    ).toEqual(['link', 'unused']);
    // Outside a fieldset, there’s nothing to include itself
    expect(getAvailableFieldsets(config, { ...args, isTopLevel: true })).toEqual([
      'link',
      'card',
      'unused',
    ]);

    // Already invalid
    config.fieldsets.loop = [{ include: 'loop' }, { include: 'missing' }];
    expect(
      getAvailableFieldsets(config, { ...args, currentName: 'unused', isTopLevel: true }),
    ).toEqual(['link', 'card', 'loop']);
  });

  test('follows only the top-level lists for the top-level list of a fieldset', () => {
    const config = {
      fieldsets: {
        blocks: [{ name: 'title' }],
        direct: [{ include: 'blocks' }],
        chain: [{ include: 'direct' }],
        // Through an Object field, which is fine
        wrapped: [{ name: 'w', widget: 'object', fields: [{ include: 'blocks' }] }],
        outer: [{ include: 'wrapped' }],
        broken: null,
      },
    };

    const args = { list: [], isType: false, currentName: 'blocks' };

    expect(getAvailableFieldsets(config, { ...args, isTopLevel: true })).toEqual([
      'wrapped',
      'outer',
      'broken',
    ]);
    expect(getAvailableFieldsets(config, args)).toEqual([
      'blocks',
      'direct',
      'chain',
      'wrapped',
      'outer',
      'broken',
    ]);
  });

  test('offers the fieldset itself for a list of variable types', () => {
    const config = {
      fieldsets: {
        blocks: [
          {
            name: 'box',
            widget: 'object',
            fields: [{ name: 'children', widget: 'list', types: [] }],
          },
        ],
      },
    };

    expect(
      getAvailableFieldsets(config, {
        list: config.fieldsets.blocks[0].fields[0].types,
        isType: true,
        currentName: 'blocks',
      }),
    ).toEqual(['blocks']);
  });

  test('only offers those holding Object fields for variable types', () => {
    const hero = { name: 'hero', widget: 'object', fields: [{ name: 'heading' }] };

    const config = {
      fieldsets: {
        blocks: [hero],
        nested: [{ include: 'blocks' }, { ...hero, name: 'b' }],
        mixed: [hero, { name: 'title' }],
        typed: [{ name: 'box', widget: 'object', types: [] }],
        empty: [],
        invalid: null,
        broken: [{ include: 'missing' }],
        loop: [{ include: 'loop' }],
        stray: [null],
      },
    };

    expect(getAvailableFieldsets(config, { list: [], isType: true })).toEqual(['blocks', 'nested']);
  });
});

describe('closesFieldsetLoop()', () => {
  const config = {
    fieldsets: {
      a: [{ name: 'x', widget: 'object', fields: [{ include: 'b' }] }],
      b: [{ name: 'y' }],
      c: [{ include: 'a' }],
      seo: [{ name: 'meta', widget: 'seo', fields: [{ include: 'b' }] }],
      lone: [{ include: 'missing' }],
      broken: {},
    },
  };

  test('tells whether an include would lead back to the fieldset being edited', () => {
    // Itself
    expect(closesFieldsetLoop(config, 'b', 'b')).toBe(true);
    // Directly, at any depth, or through an SEO field
    expect(closesFieldsetLoop(config, 'a', 'b')).toBe(true);
    expect(closesFieldsetLoop(config, 'c', 'b')).toBe(true);
    expect(closesFieldsetLoop(config, 'seo', 'b')).toBe(true);

    expect(closesFieldsetLoop(config, 'b', 'a')).toBe(false);
    expect(closesFieldsetLoop(config, 'lone', 'b')).toBe(false);
    expect(closesFieldsetLoop(config, 'broken', 'b')).toBe(false);
    expect(closesFieldsetLoop(config, 'missing', 'b')).toBe(false);
  });

  test('is `false` outside a fieldset', () => {
    expect(closesFieldsetLoop(config, 'b')).toBe(false);
    expect(closesFieldsetLoop({}, 'b')).toBe(false);
  });
});

/**
 * Check a configuration whose collection includes the `b` fieldset.
 * @param {Record<string, any>} fieldsets Fieldsets.
 * @returns {Promise<string[]>} Errors.
 */
const getErrors = async (fieldsets) => {
  const collectors = {
    errors: new Set(),
    warnings: new Set(),
    mediaFields: new Set(),
    relationFields: new Set(),
    richTextFields: new Set(),
    formatLocales: new Set(),
  };

  await checkConfig(
    /** @type {any} */ ({
      backend: { name: 'github', repo: 'owner/repo' },
      media_folder: 'uploads',
      fieldsets,
      collections: [{ name: 'posts', folder: 'posts', fields: [{ include: 'b' }] }],
    }),
    collectors,
    { validateSchema: vi.fn() },
  );

  return [...collectors.errors];
};

describe('includes added by the configuration editor', () => {
  /**
   * Build fieldsets where `a` includes `b` inside an Object field.
   * @returns {Record<string, any>} Fieldsets.
   */
  const buildFieldsets = () => ({
    a: [{ name: 'x', widget: 'object', fields: [{ include: 'b' }] }],
    b: [{ name: 'children', widget: 'list', required: false, fields: [{ name: 'note' }] }],
  });

  test('are accepted with `max_depth` when they close a loop', async () => {
    // One at a time, as the checks are asynchronous
    // eslint-disable-next-line no-restricted-syntax
    for (const include of ['a', 'b']) {
      const fieldsets = buildFieldsets();
      const list = fieldsets.b[0].fields;

      expect(
        getAvailableFieldsets({ fieldsets }, { list, isType: false, currentName: 'b' }),
      ).toContain(include);
      expect(closesFieldsetLoop({ fieldsets }, include, 'b')).toBe(true);

      const added = /** @type {Record<string, any>} */ ({ include });

      list.push(added);
      // eslint-disable-next-line no-await-in-loop
      expect(await getErrors(fieldsets)).toContainEqual(
        expect.stringContaining('circular_fieldset'),
      );

      added.max_depth = 3;
      // eslint-disable-next-line no-await-in-loop
      expect(await getErrors(fieldsets)).toEqual([]);
    }
  });

  test('are accepted in a list of variable types', async () => {
    const hero = { name: 'hero', widget: 'object', fields: [{ name: 'heading' }] };

    const fieldsets = {
      b: [
        {
          name: 'box',
          widget: 'object',
          fields: [{ name: 'children', widget: 'list', required: false, types: [hero] }],
        },
      ],
    };

    const list = fieldsets.b[0].fields[0].types;

    expect(getAvailableFieldsets({ fieldsets }, { list, isType: true, currentName: 'b' })).toEqual([
      'b',
    ]);
    list.push(/** @type {any} */ ({ include: 'b', max_depth: 3 }));
    expect(await getErrors(fieldsets)).toEqual([]);
  });

  test('would not be accepted in the top-level list', async () => {
    const fieldsets = { b: [{ name: 'title' }, { include: 'b', max_depth: 3 }] };

    expect(await getErrors(fieldsets)).toEqual([expect.stringContaining('fieldset_in_own_list')]);
  });
});

describe('getExtractableItems()', () => {
  test('lists the items a fieldset can hold', () => {
    const title = { name: 'title' };
    const include = { include: 'link' };
    const hero = { name: 'hero', fields: [] };

    expect(getExtractableItems([title, null, include], false)).toEqual([title, include]);
    expect(
      getExtractableItems([hero, include, title, { ...hero, description: 'Big' }], true),
    ).toEqual([hero, include]);
    expect(getExtractableItems(undefined, false)).toEqual([]);
    expect(getExtractableItems('title', false)).toEqual([]);
  });
});

describe('extractFieldset()', () => {
  test('moves the fields and includes the fieldset in place of the first one', () => {
    const config = buildConfig();
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => ({ name }));
    const list = [a, b, c, d];

    config.singletons[0].fields = list;

    const include = extractFieldset(config, {
      name: 'seo',
      list,
      // In the order of the list, not in the one they were checked
      items: [d, b],
      isType: false,
    });

    expect(config.singletons[0].fields).toEqual([a, { include: 'seo' }, c]);
    expect(include).toBe(config.singletons[0].fields[1]);
    expect(config.fieldsets.seo).toEqual([b, d]);
  });

  test('makes Object fields of the variable types', () => {
    /** @type {Record<string, any>} */
    const config = {};
    const hero = { name: 'hero', fields: [{ name: 'heading' }] };
    const list = [hero, { include: 'more' }];

    extractFieldset(config, { name: 'blocks', list, items: [...list], isType: true });
    expect(list).toEqual([{ include: 'blocks' }]);
    expect(config).toEqual({
      fieldsets: { blocks: [{ ...hero, widget: 'object' }, { include: 'more' }] },
    });
  });
});

/**
 * Build a configuration whose `blocks` fieldset includes itself, and whose `a` and `b` fieldsets
 * include each other.
 * @returns {Record<string, any>} Configuration.
 */
const buildRecursiveConfig = () => ({
  fieldsets: {
    blocks: [
      { name: 'title' },
      { name: 'children', widget: 'list', fields: [{ include: 'blocks', max_depth: 5 }] },
    ],
    a: [{ name: 'x', widget: 'object', fields: [{ include: 'b', max_depth: 2 }] }],
    b: [{ name: 'y', widget: 'object', fields: [{ include: 'a' }] }],
    plain: [{ name: 'z', widget: 'object', fields: [{ include: 'blocks', max_depth: 3 }] }],
  },
  singletons: [{ name: 'home', fields: [{ include: 'plain' }] }],
});

describe('fieldsets including themselves', () => {
  test('isFieldsetDeletable() refuses one in a loop that is included elsewhere', () => {
    const config = buildRecursiveConfig();

    // Included by another fieldset
    expect(isFieldsetDeletable(config, 'blocks')).toBe(false);
    expect(isFieldsetDeletable(config, 'a')).toBe(false);
    expect(isFieldsetDeletable(config, 'b')).toBe(false);
    // Not part of a loop, although it includes a fieldset that is
    expect(isFieldsetDeletable(config, 'plain')).toBe(true);
    expect(isFieldsetDeletable({}, 'blocks')).toBe(true);
  });

  test('isFieldsetDeletable() refuses one in a loop included by a collection', () => {
    const config = buildRecursiveConfig();

    delete (/** @type {any} */ (config.fieldsets).plain);
    config.singletons[0].fields = [{ include: 'blocks' }];

    expect(isFieldsetDeletable(config, 'blocks')).toBe(false);
  });

  test('lets one included only by itself be deleted, without copying its fields', () => {
    const { blocks } = buildRecursiveConfig().fieldsets;
    const config = { fieldsets: { blocks }, singletons: [{ name: 'home', fields: [] }] };

    expect(isFieldsetUsed(config, 'blocks')).toBe(false);
    expect(isFieldsetDeletable(config, 'blocks')).toBe(true);

    removeFieldset(config, 'blocks');
    expect(config).toEqual({ singletons: [{ name: 'home', fields: [] }] });
  });

  test('renameFieldset() renames the includes, keeping the depth limit', () => {
    const config = buildRecursiveConfig();

    renameFieldset(config, 'blocks', 'sections');

    expect(/** @type {any} */ (config.fieldsets).sections[1].fields).toEqual([
      { include: 'sections', max_depth: 5 },
    ]);
    expect(config.fieldsets.plain[0].fields).toEqual([{ include: 'sections', max_depth: 3 }]);
  });

  test('removeFieldset() keeps the depth limit of the includes it copies', () => {
    const config = buildRecursiveConfig();

    removeFieldset(config, 'plain');
    expect(config.singletons[0].fields).toEqual([
      { name: 'z', widget: 'object', fields: [{ include: 'blocks', max_depth: 3 }] },
    ]);
  });

  test('extractFieldset() keeps the depth limit', () => {
    const config = buildRecursiveConfig();
    const list = config.fieldsets.blocks;

    extractFieldset(config, { name: 'nested', list, items: [list[1]], isType: false });

    expect(config.fieldsets.blocks).toEqual([{ name: 'title' }, { include: 'nested' }]);
    expect(/** @type {any} */ (config.fieldsets).nested[0].fields).toEqual([
      { include: 'blocks', max_depth: 5 },
    ]);
    expect(isFieldsetDeletable(config, 'nested')).toBe(false);
  });

  test('resolveIncludes() and getAvailableFieldsets() come to an end', () => {
    const config = buildRecursiveConfig();

    expect(resolveIncludes(config, [{ include: 'blocks' }]).map(({ name }) => name)).toEqual([
      'title',
      'children',
    ]);

    const list = config.fieldsets.blocks[1].fields;

    // `blocks` is in the list already
    expect(getAvailableFieldsets(config, { list, isType: false, currentName: 'blocks' })).toEqual([
      'a',
      'b',
      'plain',
    ]);
    expect(getAvailableFieldsets(config, { list: [], isType: true })).toEqual(['a', 'b', 'plain']);
  });
});

describe('includes in field groups', () => {
  /**
   * Build a configuration including the `link` fieldset in the groups of a collection, a field, a
   * variable type and a fieldset.
   * @returns {Record<string, any>} Configuration.
   */
  const buildGrouped = () => ({
    fieldsets: {
      link: [{ name: 'url' }],
      card: [
        {
          name: 'box',
          widget: 'object',
          field_groups: [{ name: 'a', fields: [{ include: 'link' }] }],
        },
      ],
    },
    collections: [
      {
        name: 'posts',
        field_groups: [
          {
            name: 'main',
            fields: [
              {
                name: 'meta',
                widget: 'object',
                field_groups: [{ name: 'a', fields: [{ include: 'link' }] }],
              },
              {
                name: 'blocks',
                widget: 'list',
                types: [
                  { name: 't', field_groups: [{ name: 'a', fields: [{ include: 'link' }] }] },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  /**
   * Get the lists of the configuration from {@link buildGrouped} including the fieldset.
   * @param {Record<string, any>} config Configuration.
   * @returns {any[][]} Lists.
   */
  const getGroupLists = ({ collections: [posts], fieldsets }) => {
    const [meta, blocks] = posts.field_groups[0].fields;

    return [
      meta.field_groups[0].fields,
      blocks.types[0].field_groups[0].fields,
      fieldsets.card[0].field_groups[0].fields,
    ];
  };

  test('are found, renamed and replaced with the fields', () => {
    const config = buildGrouped();

    expect(isFieldsetUsed(config, 'link')).toBe(true);
    renameFieldset(config, 'link', 'anchor');
    expect(getGroupLists(config)).toEqual([
      [{ include: 'anchor' }],
      [{ include: 'anchor' }],
      [{ include: 'anchor' }],
    ]);
    removeFieldset(config, 'anchor');
    expect(getGroupLists(config)).toEqual([
      [{ name: 'url' }],
      [{ name: 'url' }],
      [{ name: 'url' }],
    ]);
  });

  test('count as a loop', () => {
    expect(closesFieldsetLoop(buildGrouped(), 'card', 'link')).toBe(true);
  });

  test('let a variable type with groups go to a fieldset and back', () => {
    const type = { name: 't', field_groups: [{ name: 'a', fields: [] }] };

    expect(getExtractableItems([type], true)).toEqual([type]);
    expect(
      getAvailableFieldsets(
        { fieldsets: { types: [{ ...type, widget: 'object' }] } },
        { list: [], isType: true },
      ),
    ).toEqual(['types']);
  });
});

describe('fieldsets included in an index file', () => {
  test('renames the includes, and copies the fields as the fieldset is removed', () => {
    const config = {
      fieldsets: { link: [{ name: 'url' }] },
      collections: [
        {
          name: 'posts',
          folder: 'posts',
          fields: [],
          index_file: {
            field_groups: [{ name: 'main', fields: [{ include: 'link' }] }],
          },
        },
      ],
    };

    const indexFile = config.collections[0].index_file;

    expect(isFieldsetUsed(config, 'link')).toBe(true);
    renameFieldset(config, 'link', 'anchor');
    expect(indexFile.field_groups[0].fields).toEqual([{ include: 'anchor' }]);
    removeFieldset(config, 'anchor');
    expect(indexFile.field_groups[0].fields).toEqual([{ name: 'url' }]);
  });
});
