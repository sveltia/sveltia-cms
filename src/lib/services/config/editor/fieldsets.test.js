import { describe, expect, test, vi } from 'vitest';

import {
  addFieldset,
  checkNewFieldsetName,
  extractFieldset,
  getAvailableFieldsets,
  getExtractableItems,
  getFieldsetHolder,
  getFieldsetNames,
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

  test('leaves out those that would include themselves', () => {
    const config = buildConfig();

    expect(getAvailableFieldsets(config, { list: [], isType: false, currentName: 'link' })).toEqual(
      ['unused'],
    );
    expect(getAvailableFieldsets(config, { list: [], isType: false, currentName: 'card' })).toEqual(
      ['link', 'unused'],
    );

    // Already invalid
    config.fieldsets.loop = [{ include: 'loop' }, { include: 'missing' }];
    expect(
      getAvailableFieldsets(config, { list: [], isType: false, currentName: 'unused' }),
    ).toEqual(['link', 'card', 'loop']);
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
