import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { cmsConfig, collectors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { fieldConfigCacheMap } from '$lib/services/contents/entry/fields';
import {
  getFieldComponentDefs,
  getReferencingComponentIds,
  getReferencingRichTextFields,
  isRichTextField,
} from '$lib/services/contents/entry/relations/components';
import { AUTHOR_CARD, BOX, MENTION, registerComponents } from '$lib/test/component-references';

vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: {} },
  collectors: { relationFields: new Set(), richTextFields: new Set() },
}));

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getCollection: vi.fn(),
}));

/** @type {any} */
const posts = { name: 'posts', _type: 'entry', _file: { extension: 'md' } };
/** @type {any} */
const root = { rootFieldConfig: { name: 'body', widget: 'markdown' }, syntax: undefined };
const target = { collectionName: 'authors' };

/**
 * Get the IDs of the components that can reference the authors.
 * @param {any} [fieldConfig] Root field configuration.
 * @returns {string[]} IDs.
 */
const getIds = (fieldConfig = root.rootFieldConfig) => {
  const context = { ...root, rootFieldConfig: fieldConfig };
  const defs = getFieldComponentDefs({ fieldConfig, root: context });

  return [...getReferencingComponentIds({ defs, root: context, target })].sort();
};

/**
 * Register a rich text field of the posts collection as the parser does.
 * @param {any} [fieldConfig] Field configuration.
 * @param {any} [context] Context overrides.
 */
const collect = (fieldConfig = { name: 'body', widget: 'markdown' }, context = {}) => {
  collectors.richTextFields.add({
    fieldConfig,
    context: { collection: posts, typedKeyPath: fieldConfig.name, ...context },
  });
};

beforeEach(() => {
  customComponentRegistry.clear();
  collectors.richTextFields.clear();
  fieldConfigCacheMap.clear();
  cmsConfig.current = /** @type {any} */ ({});
  vi.mocked(getCollection).mockReturnValue(posts);
});

describe('isRichTextField()', () => {
  test('accepts both widget names', () => {
    expect(isRichTextField(/** @type {any} */ ({ widget: 'markdown' }))).toBe(true);
    expect(isRichTextField(/** @type {any} */ ({ widget: 'richtext' }))).toBe(true);
    expect(isRichTextField(/** @type {any} */ ({ widget: 'string' }))).toBe(false);
    expect(isRichTextField(/** @type {any} */ ({}))).toBe(false);
  });
});

describe('getReferencingComponentIds()', () => {
  test('finds nothing without a component', () => {
    expect(getIds()).toEqual([]);
  });

  test('finds components with a Relation field targeting the collection', () => {
    registerComponents(AUTHOR_CARD, MENTION, {
      ...AUTHOR_CARD,
      id: 'tag-card',
      fields: [{ name: 'tag', widget: 'relation', collection: 'tags' }],
    });

    expect(getIds()).toEqual(['x-author-card', 'x-mention']);
  });

  test('looks into objects, lists and variable types', () => {
    const relation = { name: 'author', widget: 'relation', collection: 'authors' };

    registerComponents(
      { ...AUTHOR_CARD, id: 'o', fields: [{ name: 'o', widget: 'object', fields: [relation] }] },
      { ...AUTHOR_CARD, id: 'l', fields: [{ name: 'l', widget: 'list', field: relation }] },
      {
        ...AUTHOR_CARD,
        id: 't',
        fields: [{ name: 't', widget: 'list', types: [{ name: 'a', fields: [relation] }] }],
      },
    );

    expect(getIds()).toEqual(['x-l', 'x-o', 'x-t']);
  });

  test('includes components holding a referencing one, however deep', () => {
    registerComponents(
      {
        ...BOX,
        id: 'outer',
        fields: [{ name: 'body', widget: 'markdown', editor_components: ['box'] }],
      },
      { ...BOX, fields: [{ name: 'body', widget: 'markdown', editor_components: ['mention'] }] },
      MENTION,
    );

    expect(getIds({ name: 'body', widget: 'markdown', editor_components: ['outer'] })).toEqual([
      'x-box',
      'x-mention',
      'x-outer',
    ]);
  });

  test('ends for components allowing one another', () => {
    registerComponents(BOX, { ...BOX, id: 'panel' });
    expect(getIds()).toEqual([]);

    registerComponents(MENTION);
    expect(getIds()).toEqual(['x-box', 'x-mention', 'x-panel']);
  });

  test('respects the components a field allows and nesting options', () => {
    registerComponents(BOX, MENTION);

    expect(getIds({ name: 'body', widget: 'markdown', editor_components: ['box'] })).toEqual([
      'x-box',
      'x-mention',
    ]);
    expect(
      getIds({
        name: 'body',
        widget: 'markdown',
        editor_components: ['box'],
        allow_nested_components: false,
      }),
    ).toEqual([]);
    expect(
      getIds({ name: 'body', widget: 'markdown', allow_nested_components: 'exclude_self' }),
    ).toEqual(['x-box', 'x-mention']);
  });
});

describe('getReferencingRichTextFields()', () => {
  test('returns fields whose components can reference the collection', () => {
    registerComponents(AUTHOR_CARD);
    collect();

    expect(getReferencingRichTextFields(target)).toEqual([
      {
        fieldConfig: { name: 'body', widget: 'markdown' },
        sourceCollection: posts,
        sourceCollectionFile: undefined,
        isIndexFile: false,
        keyPath: 'body',
        valuePattern: undefined,
      },
    ]);
    expect(getReferencingRichTextFields({ collectionName: 'tags' })).toEqual([]);
  });

  test('finds a component registered after the configuration is parsed', () => {
    collect();
    expect(getReferencingRichTextFields(target)).toEqual([]);

    registerComponents(AUTHOR_CARD);
    expect(getReferencingRichTextFields(target)).toHaveLength(1);
  });

  test('leaves out a field not allowing the component', () => {
    registerComponents(AUTHOR_CARD);
    collect({ name: 'body', widget: 'markdown', editor_components: ['image'] });

    expect(getReferencingRichTextFields(target)).toEqual([]);
  });

  test('leaves out fields without a collection, such as those of components', () => {
    registerComponents(AUTHOR_CARD);
    collectors.richTextFields.add({
      fieldConfig: { name: 'body', widget: 'markdown' },
      context: { componentName: 'x-box' },
    });
    collect(undefined, { collection: { name: 'gone' } });
    vi.mocked(getCollection).mockReturnValue(undefined);

    expect(getReferencingRichTextFields(target)).toEqual([]);
  });

  test('gives the pattern of a field within a list', () => {
    registerComponents(AUTHOR_CARD);
    collect(undefined, { typedKeyPath: 'blocks.*<text>.body' });

    const [field] = getReferencingRichTextFields(target);

    expect(field.keyPath).toBe('blocks.*.body');
    expect(field.valuePattern?.test('blocks.2.body')).toBe(true);
  });
});
