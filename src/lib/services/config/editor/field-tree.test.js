import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  addField,
  checkNewFieldName,
  findFieldLocation,
  getChildListKey,
  getFieldChildList,
  getFieldChildren,
  removeField,
} from './field-tree';

const { mockGetRawConfigSchema, registry } = vi.hoisted(() => ({
  mockGetRawConfigSchema: vi.fn(),
  registry: new Map(),
}));

vi.mock('$lib/services/config/schema/loader', () => ({
  getRawConfigSchema: mockGetRawConfigSchema,
}));

vi.mock('$lib/services/api/registries', () => ({ customFieldTypeRegistry: registry }));

/**
 * Create a field definition.
 * @param {string} type Field type.
 * @param {Record<string, any>} [properties] Options other than the common ones.
 * @param {string[]} [required] Required options other than `name`.
 * @returns {Record<string, any>} Definition.
 */
const field = (type, properties = {}, required = []) => ({
  type: 'object',
  properties: {
    name: { type: 'string' },
    label: { type: 'string' },
    hint: { type: 'string' },
    widget: { type: 'string', const: type },
    ...properties,
  },
  required: ['name', ...required],
});

const DEFINITIONS = {
  VisibleField: {
    anyOf: [
      { $ref: '#/definitions/StringField' },
      { $ref: '#/definitions/NumberField' },
      { $ref: '#/definitions/RelationField' },
      { $ref: '#/definitions/SelectField' },
      { $ref: '#/definitions/ListField' },
    ],
  },
  HiddenField: field('hidden', { default: {} }, ['widget']),
  StringField: field('string', { maxlength: { type: 'number' } }),
  NumberField: field('number', { min: { type: 'number' } }, ['widget']),
  RelationField: field(
    'relation',
    {
      collection: { type: 'string' },
      search_fields: { type: 'array' },
      options: { type: 'object' },
      multiple: { type: 'boolean' },
      max: { type: 'integer' },
      either: { anyOf: [{ type: 'boolean' }, { type: 'string' }] },
    },
    ['widget', 'collection', 'search_fields', 'options', 'multiple', 'max', 'either'],
  ),
  SelectField: field('select', { options: {} }, ['widget', 'options']),
  ListField: { anyOf: [{ $ref: '#/definitions/SimpleListField' }] },
  SimpleListField: field('list', { min: { type: 'number' }, pattern: { type: 'array' } }, [
    'widget',
  ]),
  ListFieldWithSubFields: field(
    'list',
    { min: { type: 'number' }, fields: { type: 'array' }, summary: { type: 'string' } },
    ['widget', 'fields'],
  ),
  ListFieldWithTypes: field('list', { types: { type: 'array' }, typeKey: { type: 'string' } }, [
    'widget',
    'types',
  ]),
  ObjectFieldWithSubFields: field('object', { fields: { type: 'array' } }, ['widget', 'fields']),
  ObjectFieldWithTypes: field('object', { types: { type: 'array' } }, ['widget', 'types']),
};

beforeEach(() => {
  mockGetRawConfigSchema.mockReturnValue({ definitions: DEFINITIONS });
  registry.clear();
});

describe('getFieldChildren()', () => {
  test('returns the subfields of an Object or List field', () => {
    const sub = { name: 'b' };

    expect(
      getFieldChildren({
        item: { name: 'a', widget: 'object', fields: [sub, null] },
        isType: false,
      }),
    ).toEqual([{ item: sub, isType: false }]);
    expect(
      getFieldChildren({ item: { name: 'a', widget: 'list', field: sub }, isType: false }),
    ).toEqual([{ item: sub, isType: false }]);
    expect(getFieldChildren({ item: { name: 'a', widget: 'list' }, isType: false })).toEqual([]);
  });

  test('returns the variable types of an Object or List field', () => {
    const type = { name: 't', fields: [] };

    expect(
      getFieldChildren({ item: { name: 'a', widget: 'list', types: [type, 'x'] }, isType: false }),
    ).toEqual([{ item: type, isType: true }]);
  });

  test('returns the fields of a variable type, and nothing for other fields', () => {
    const sub = { name: 'b' };

    expect(getFieldChildren({ item: { name: 't', fields: [sub] }, isType: true })).toEqual([
      { item: sub, isType: false },
    ]);
    expect(getFieldChildren({ item: { name: 'a', fields: [sub] }, isType: false })).toEqual([]);
  });
});

describe('getFieldChildList()', () => {
  test('returns the list of the subfields or variable types', () => {
    const fields = [{ name: 'b' }];
    const types = [{ name: 't' }];

    expect(getFieldChildList({ item: { name: 'p', fields }, isType: true })).toBe(fields);
    expect(
      getFieldChildList({ item: { name: 'a', widget: 'object', fields }, isType: false }),
    ).toBe(fields);
    expect(getFieldChildList({ item: { name: 'a', widget: 'list', types }, isType: false })).toBe(
      types,
    );
  });

  test('returns nothing without a list', () => {
    expect(
      getFieldChildList({ item: { name: 'a', widget: 'list', field: {} }, isType: false }),
    ).toBeUndefined();
    expect(getFieldChildList({ item: { name: 'a', fields: [] }, isType: false })).toBeUndefined();
    expect(getFieldChildList({ item: { name: 't' }, isType: true })).toBeUndefined();
  });
});

describe('getChildListKey()', () => {
  test('tells where a new child goes', () => {
    expect(getChildListKey(undefined)).toBe('fields');
    expect(getChildListKey({ item: { name: 't' }, isType: true })).toBe('fields');
    expect(getChildListKey({ item: { name: 'a', widget: 'object' }, isType: false })).toBe(
      'fields',
    );
    expect(getChildListKey({ item: { name: 'a', widget: 'list' }, isType: false })).toBe('fields');
    expect(getChildListKey({ item: { name: 'a', widget: 'list', types: [] }, isType: false })).toBe(
      'types',
    );
    expect(
      getChildListKey({ item: { name: 'a', widget: 'list', field: {} }, isType: false }),
    ).toBeUndefined();
    expect(getChildListKey({ item: { name: 'a' }, isType: false })).toBeUndefined();
  });
});

describe('findFieldLocation() and removeField()', () => {
  /**
   * Build a field tree with a single subfield and variable types.
   * @returns {Record<string, any>} Holder of the top-level fields, and some of the nested items.
   */
  const build = () => {
    const deep = { name: 'deep' };
    const single = { name: 'single', widget: 'object', fields: [deep] };
    const typed = { name: 'typed', fields: [{ name: 'x' }] };

    const holder = {
      name: 'posts',
      fields: [
        { name: 'title' },
        'invalid',
        { name: 'list', widget: 'list', field: single },
        { name: 'blocks', widget: 'list', types: [typed] },
      ],
    };

    return { holder, fields: holder.fields, deep, single, typed };
  };

  test('finds an item at any depth', () => {
    const { holder, fields, deep, single, typed } = build();

    expect(findFieldLocation(holder, fields[0])).toEqual({
      parent: holder,
      key: 'fields',
      list: fields,
      index: 0,
    });
    expect(findFieldLocation(holder, single)).toEqual({ parent: fields[2], key: 'field' });
    expect(findFieldLocation(holder, deep)).toEqual({
      parent: single,
      key: 'fields',
      list: single.fields,
      index: 0,
    });
    expect(findFieldLocation(holder, typed)).toEqual({
      parent: fields[3],
      key: 'types',
      list: fields[3].types,
      index: 0,
    });
    expect(findFieldLocation(holder, typed.fields[0])).toEqual({
      parent: typed,
      key: 'fields',
      list: typed.fields,
      index: 0,
    });
    expect(findFieldLocation(holder, { name: 'other' })).toBeUndefined();
    expect(findFieldLocation({ name: 'empty' }, deep)).toBeUndefined();
  });

  test('removes an item from its list, or a single subfield from its List field', () => {
    const { holder, fields, deep, single } = build();

    expect(removeField(holder, deep)).toBe(true);
    expect(single.fields).toEqual([]);
    expect(removeField(holder, single)).toBe(true);
    expect(fields[2]).toEqual({ name: 'list', widget: 'list' });
    expect(removeField(holder, fields[0])).toBe(true);
    expect(fields).toHaveLength(3);
    expect(removeField(holder, { name: 'other' })).toBe(false);
  });

  test('removes the options a plain list doesn’t take', () => {
    const sub = { name: 'tag' };
    const list = { name: 'tags', widget: 'list', min: 1, summary: '{{tag}}', fields: [sub] };
    const typed = { name: 'quote' };
    const blocks = { name: 'blocks', widget: 'list', typeKey: 'kind', types: [typed] };
    const single = { name: 'a' };
    const one = { name: 'one', widget: 'list', summary: '{{a}}', field: single };
    const parent = { name: 'posts', fields: [list, blocks, one] };

    removeField(parent, sub);
    expect(list).toEqual({ name: 'tags', widget: 'list', min: 1 });
    removeField(parent, typed);
    expect(blocks).toEqual({ name: 'blocks', widget: 'list' });
    removeField(parent, single);
    expect(one).toEqual({ name: 'one', widget: 'list' });
  });

  test('makes a List field without subfields or variable types a simple list', () => {
    const { holder, fields, typed } = build();

    expect(removeField(holder, typed)).toBe(true);
    expect(fields[3]).toEqual({ name: 'blocks', widget: 'list' });

    const sub = { name: 'tag' };
    const list = { name: 'tags', widget: 'list', fields: [sub] };
    const object = { name: 'meta', widget: 'object', fields: [{ name: 'a' }] };
    const parent = { name: 'posts', fields: [list, object] };

    expect(removeField(parent, sub)).toBe(true);
    expect(list).toEqual({ name: 'tags', widget: 'list' });
    // An Object field keeps its empty list, which validation reports
    expect(removeField(parent, object.fields[0])).toBe(true);
    expect(object.fields).toEqual([]);
    expect(removeField(parent, list)).toBe(true);
    expect(removeField(parent, object)).toBe(true);
    expect(parent.fields).toEqual([]);
  });
});

describe('checkNewFieldName()', () => {
  const siblings = [{ name: 'title' }, { name: 'body' }, { label: 'No name' }];

  test('reports an empty, invalid or taken name', () => {
    expect(checkNewFieldName('', siblings)).toBe('empty');
    expect(checkNewFieldName('a.b', siblings)).toBe('invalid');
    expect(checkNewFieldName('__proto__', siblings)).toBe('invalid');
    expect(checkNewFieldName('title', siblings)).toBe('taken');
    expect(checkNewFieldName('date', siblings)).toBeUndefined();
    expect(checkNewFieldName('date', undefined)).toBeUndefined();
  });
});

describe('addField()', () => {
  test('removes the options of a plain list from a List field given a subfield', () => {
    /** @type {Record<string, any>} */
    const list = { name: 'tags', widget: 'list', min: 1, pattern: ['^a', 'A'] };

    addField(list, 'fields', { name: 'tag' });
    expect(list).toEqual({ name: 'tags', widget: 'list', min: 1, fields: [{ name: 'tag' }] });
  });

  test('leaves the options of a collection as they are', () => {
    /** @type {Record<string, any>} */
    const collection = { name: 'posts', folder: 'content/posts' };

    addField(collection, 'fields', { name: 'title' });
    expect(collection).toEqual({
      name: 'posts',
      folder: 'content/posts',
      fields: [{ name: 'title' }],
    });
  });

  test('adds an item to a list, creating it if needed', () => {
    /** @type {Record<string, any>} */
    const holder = { name: 'a', widget: 'list' };

    expect(addField(holder, 'fields', { name: 'b' })).toEqual({ name: 'b' });
    addField(holder, 'fields', { name: 'c' });
    expect(holder.fields).toEqual([{ name: 'b' }, { name: 'c' }]);
  });
});
