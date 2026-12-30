/* eslint-disable jsdoc/require-jsdoc */

// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config';
import { fieldConfigCacheMap } from '$lib/services/contents/entry/fields';
import {
  createComponentReferenceScanner,
  mayHaveInstances,
} from '$lib/services/contents/entry/relations/component-references';
import { getFieldComponentDefs } from '$lib/services/contents/entry/relations/components';
import { getComponentDef } from '$lib/services/contents/fields/rich-text/components/definitions';
import {
  AUTHOR_CARD,
  BOX,
  HTML_CARD,
  MENTION,
  registerComponents,
} from '$lib/test/component-references';
import { createMockEntry } from '$lib/test/factories';

vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: {} },
  collectors: { relationFields: new Set(), richTextFields: new Set() },
}));

// Counts the calls made by the scanner
vi.mock('$lib/services/contents/entry/relations/components', async (importOriginal) => {
  const original = /** @type {Record<string, any>} */ (await importOriginal());

  return { ...original, getFieldComponentDefs: vi.fn(original.getFieldComponentDefs) };
});

/** @type {any} */
let posts;

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getCollection: vi.fn(() => posts),
}));

/**
 * Scan a post.
 * @param {Record<string, any>} content Flattened content.
 * @param {object} [options] Options.
 * @param {any} [options.fieldConfig] Configuration of the `body` field.
 * @param {string} [options.extension] File extension of the collection.
 * @param {any[]} [options.fields] Fields of the collection.
 * @param {string} [options.keyPath] Key path of the rich text field.
 * @param {RegExp} [options.valuePattern] Pattern of the key path.
 * @param {string} [options.value] Value to look for. `throw` makes the predicate throw on it.
 * @returns {any[]} References.
 */
const scan = (
  content,
  {
    fieldConfig = { name: 'body', widget: 'markdown' },
    extension = 'md',
    fields = [fieldConfig],
    keyPath = 'body',
    valuePattern,
    value,
  } = {},
) => {
  posts = {
    name: 'posts',
    _type: 'entry',
    fields,
    _file: { extension },
    _i18n: { defaultLocale: '_default' },
  };
  fieldConfigCacheMap.clear();

  const findReferences = createComponentReferenceScanner({
    target: { collectionName: 'authors' },
    isReference: (_field, v) => {
      if (value === 'throw' && v === 'a') {
        throw new Error('predicate');
      }

      return value === undefined || value === 'throw' || String(v) === value;
    },
  });

  return findReferences({
    entry: createMockEntry({ slug: 'a', content: { _default: content } }),
    fields: [
      {
        fieldConfig,
        sourceCollection: posts,
        isIndexFile: false,
        keyPath,
        valuePattern,
      },
    ],
    locale: '_default',
  });
};

/**
 * Get the values found.
 * @param {any[]} references References.
 * @returns {any[]} Values.
 */
const values = (references) => references.map(({ value }) => value);

beforeEach(() => {
  customComponentRegistry.clear();
  cmsConfig.current = /** @type {any} */ ({});
});

describe('mayHaveInstances()', () => {
  /**
   * Check a value against a registered component.
   * @param {string} value Value.
   * @param {any} definition Component.
   * @returns {boolean} Result.
   */
  const check = (value, definition) => {
    registerComponents(definition);

    return mayHaveInstances(value, [/** @type {any} */ (getComponentDef(`x-${definition.id}`))]);
  };

  test('tests a block pattern at the start of each line', () => {
    const unflagged = { ...AUTHOR_CARD, pattern: /^::author\[(?<author>[\w-]*)\]\n?[\s\S]*?$/ };

    expect(check('text\n\n::author[a]\n\nmore', AUTHOR_CARD)).toBe(true);
    expect(check('text\n\n::author[a]', unflagged)).toBe(true);
    expect(check('text ::author[a]', AUTHOR_CARD)).toBe(false);
    expect(check('', AUTHOR_CARD)).toBe(false);
  });

  test('tests an inline pattern within the lines', () => {
    expect(check('a\n- hi @(jane)', MENTION)).toBe(true);
    expect(check('nothing', MENTION)).toBe(false);
  });

  test('always scans an anchored inline pattern', () => {
    expect(check('nothing', { ...MENTION, pattern: /^@\((?<author>\w+)\)$/ })).toBe(true);
  });

  test('tests a tag component with the whole value', () => {
    const tag = {
      id: 'chip',
      label: 'Chip',
      jsx: { name: 'Chip', inline: true },
      fields: [{ name: 'author', widget: 'relation', collection: 'authors' }],
    };

    expect(check('a <Chip author="jane" />', tag)).toBe(true);
    expect(check('a', tag)).toBe(false);
  });
});

describe('createComponentReferenceScanner()', () => {
  test('finds block and inline components', () => {
    registerComponents(AUTHOR_CARD, MENTION);

    const references = scan({ body: 'Hi @(john)\r\n\r\n::author[jane]' });

    expect(values(references)).toEqual(['john', 'jane']);
    expect(references[1]).toMatchObject({
      keyPath: 'body',
      format: 'markdown',
      locale: '_default',
      relationKeyPath: 'author',
      relationFieldConfig: AUTHOR_CARD.fields[0],
      steps: [{ def: { id: 'x-author-card' }, props: { author: 'jane' } }],
    });
    expect(references[1].steps[0].instance.index).toBe(12);
  });

  test('applies the predicate', () => {
    registerComponents(MENTION);

    expect(values(scan({ body: '@(a) @(b)' }, { value: 'b' }))).toEqual(['b']);
  });

  test('skips code and values without content', () => {
    registerComponents(AUTHOR_CARD, MENTION);

    expect(scan({ body: '```\n::author[jane]\n```\n\n`@(jane)`' })).toEqual([]);
    expect(scan({})).toEqual([]);
    expect(scan({ body: 42 })).toEqual([]);
    expect(scan({ body: 'plain' })).toEqual([]);
  });

  test('skips protected instances', () => {
    registerComponents(AUTHOR_CARD);

    expect(scan({ body: '<style>\n::author[jane]\n</style>' })).toEqual([]);
  });

  test('reads nested components, objects, lists and multiple values', () => {
    registerComponents(
      {
        ...BOX,
        fields: [{ name: 'body', widget: 'markdown', editor_components: ['list'] }],
      },
      {
        id: 'list',
        label: 'List',
        fields: [
          {
            name: 'people',
            widget: 'list',
            fields: [
              {
                name: 'info',
                widget: 'object',
                fields: [
                  { name: 'who', widget: 'relation', collection: 'authors', multiple: true },
                ],
              },
            ],
          },
          {
            name: 'one',
            widget: 'list',
            field: { name: 'a', widget: 'relation', collection: 'authors' },
          },
          { name: 'single', widget: 'relation', collection: 'authors', multiple: true },
          { name: 'num', widget: 'relation', collection: 'authors' },
        ],
        pattern: /^<people>$/m,
        toBlock: () => '<people>',
        fromBlock: () => ({
          people: [{ info: { who: ['a', null, {}] } }, 'odd', { info: 'odd' }],
          one: ['b'],
          single: 'c',
          num: 5,
        }),
      },
    );

    const references = scan(
      { body: '<box>\n<people>\n</box>' },
      { fieldConfig: { name: 'body', widget: 'markdown', editor_components: ['box'] } },
    );

    expect(values(references)).toEqual(['a', 'b', 'c', 5]);
    expect(references.map((r) => r.relationKeyPath)).toEqual([
      'people.0.info.who.0',
      'one.0',
      'single',
      'num',
    ]);
    expect(references[0].steps).toMatchObject([
      { def: { id: 'x-box' } },
      { def: { id: 'x-list' }, propKeyPath: 'body' },
    ]);
  });

  test('ignores values that fromBlock cannot give', () => {
    const fail = () => {
      throw new Error('fromBlock');
    };

    registerComponents(AUTHOR_CARD, { ...MENTION, fromBlock: fail });

    expect(values(scan({ body: '@(a)\n\n::author[jane]' }))).toEqual(['jane']);

    registerComponents({ ...AUTHOR_CARD, fromBlock: fail });
    expect(scan({ body: '::author[jane]' })).toEqual([]);
  });

  test('survives an instance that cannot be read', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    registerComponents(AUTHOR_CARD, MENTION);

    expect(values(scan({ body: '@(a)\n\n::author[jane]' }, { value: 'throw' }))).toEqual(['jane']);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  test('survives a field that cannot be scanned', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    registerComponents(HTML_CARD, { ...HTML_CARD, id: 'bad', htmlSelector: '[' });

    expect(
      scan(
        { body: '<p></p>' },
        { fieldConfig: { name: 'body', widget: 'richtext', format: 'html' } },
      ),
    ).toEqual([]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  test('stops at a component whose value holds itself', () => {
    registerComponents({
      ...BOX,
      fields: [
        { name: 'body', widget: 'markdown' },
        { name: 'author', widget: 'relation', collection: 'authors' },
      ],
      pattern: /^<box>$/m,
      fromBlock: () => ({ body: '<box>', author: 'a' }),
    });

    expect(scan({ body: '<box>' })).toHaveLength(16);
  });

  test('reads a tag component in MDX', () => {
    registerComponents({
      id: 'chip',
      label: 'Chip',
      jsx: { name: 'Chip', inline: true },
      fields: [{ name: 'author', widget: 'relation', collection: 'authors' }],
    });

    expect(
      values(
        scan({ body: 'Hi <Chip author="jane" />\n\n`<Chip author="no" />`' }, { extension: 'mdx' }),
      ),
    ).toEqual(['jane']);
  });

  test('reads HTML, with nested instances', () => {
    registerComponents(HTML_CARD, {
      id: 'html-box',
      label: 'HTML Box',
      fields: [{ name: 'body', widget: 'richtext', format: 'html' }],
      pattern: /^<x-box>[\s\S]*<\/x-box>$/m,
      toBlock: () => '',
      htmlSelector: 'x-box',
      fromBlockHTML: (/** @type {HTMLElement} */ el) => ({ body: el.innerHTML }),
      toBlockHTML: () => '',
    });

    const fieldConfig = { name: 'body', widget: 'richtext', format: 'html' };

    const references = scan(
      {
        body:
          '<div><x-card data-author="a"></x-card></div>' +
          '<x-box><x-card data-author="b"></x-card></x-box>',
      },
      { fieldConfig },
    );

    expect(values(references)).toEqual(['a', 'b']);
    expect(references[0]).toMatchObject({ format: 'html' });
    expect(references[0].steps[0].element.tagName).toBe('X-CARD');
  });

  test('leaves out HTML components that cannot hold a reference', () => {
    registerComponents(HTML_CARD, {
      ...HTML_CARD,
      id: 'note',
      fields: [{ name: 'text' }],
      htmlSelector: 'x-note',
      fromBlockHTML: () => ({ text: 'a' }),
    });

    const fieldConfig = { name: 'body', widget: 'richtext', format: 'html' };

    expect(
      values(scan({ body: '<x-note><x-card data-author="a"></x-card></x-note>' }, { fieldConfig })),
    ).toEqual([]);
  });

  test('finds nothing without fields', () => {
    registerComponents(AUTHOR_CARD);

    const findReferences = createComponentReferenceScanner({
      target: { collectionName: 'authors' },
      isReference: () => true,
    });

    expect(
      findReferences({
        entry: createMockEntry({ slug: 'a', content: { _default: { body: '::author[a]' } } }),
        fields: [],
        locale: '_default',
      }),
    ).toEqual([]);
  });

  test('leaves out fields of a component that cannot be used', () => {
    registerComponents(AUTHOR_CARD);

    expect(
      scan(
        { body: '::author[jane]' },
        { fieldConfig: { name: 'body', widget: 'markdown', editor_components: ['image'] } },
      ),
    ).toEqual([]);
  });

  test('takes the configuration of each value from its variable type', () => {
    registerComponents(AUTHOR_CARD);

    const fields = [
      {
        name: 'blocks',
        widget: 'list',
        types: [
          { name: 'a', fields: [{ name: 'body', widget: 'markdown' }] },
          {
            name: 'b',
            fields: [{ name: 'body', widget: 'markdown', editor_components: ['image'] }],
          },
          { name: 'c', fields: [{ name: 'body', widget: 'string' }] },
        ],
      },
    ];

    const references = scan(
      {
        'blocks.0.type': 'a',
        'blocks.0.body': '::author[a]',
        'blocks.1.type': 'b',
        'blocks.1.body': '::author[b]',
        'blocks.2.type': 'c',
        'blocks.2.body': '::author[c]',
      },
      {
        fields,
        keyPath: 'blocks.*.body',
        valuePattern: /^blocks\.\d+\.body$/,
      },
    );

    expect(values(references)).toEqual(['a']);
    expect(references[0].keyPath).toBe('blocks.0.body');
  });
});

describe('component definitions reused by a scanner', () => {
  /**
   * Scan the same body of two posts with one scanner.
   * @param {string} body Body.
   * @returns {any[]} References found in both.
   */
  const scanTwice = (body) => {
    const fieldConfig = { name: 'body', widget: 'markdown' };

    posts = {
      name: 'posts',
      _type: 'entry',
      fields: [fieldConfig],
      _file: { extension: 'md' },
      _i18n: { defaultLocale: '_default' },
    };
    fieldConfigCacheMap.clear();

    const findReferences = createComponentReferenceScanner({
      target: { collectionName: 'authors' },
      isReference: () => true,
    });

    return ['a', 'b'].flatMap((slug) =>
      findReferences({
        entry: createMockEntry({ slug, content: { _default: { body } } }),
        fields: [
          /** @type {any} */ ({
            fieldConfig,
            sourceCollection: posts,
            isIndexFile: false,
            keyPath: 'body',
          }),
        ],
        locale: '_default',
      }),
    );
  };

  test('works them out once per field and chain of components', () => {
    registerComponents(BOX, MENTION);
    vi.mocked(getFieldComponentDefs).mockClear();

    const references = scanTwice('<box>\n@(john)\n</box>\n\n<box>\n@(jane)\n</box>');

    expect(values(references)).toEqual(['john', 'jane', 'john', 'jane']);
    // Once for the field of the entry, and once for the field within the box
    expect(getFieldComponentDefs).toHaveBeenCalledTimes(2);
  });

  test('keeps the ones excluding a component from being nested in itself apart', () => {
    registerComponents(BOX, MENTION);
    vi.mocked(getFieldComponentDefs).mockClear();

    scanTwice('<box>\n<box>\n@(john)\n</box>\n</box>');

    expect(
      vi.mocked(getFieldComponentDefs).mock.calls.map(([args]) => args.parentComponentNames),
    ).toEqual([undefined, ['x-box']]);
  });
});
