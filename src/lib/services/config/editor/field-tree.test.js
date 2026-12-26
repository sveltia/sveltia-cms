import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  addField,
  addFieldGroup,
  canHaveFieldGroups,
  checkNewFieldGroupName,
  checkNewFieldName,
  findFieldLocation,
  findOwnFieldGroup,
  getChildListKey,
  getFieldAddParent,
  getFieldChildList,
  getFieldChildren,
  getFieldGroupItems,
  getFieldListItems,
  getFieldTreeOptions,
  getNestedGroupingHolder,
  getSiblingItems,
  getTopFieldList,
  getTopFieldNodes,
  getTopFields,
  groupFields,
  hasFieldGroups,
  moveFieldToGroup,
  removeEmptyFieldLists,
  removeField,
  ungroupFields,
} from './field-tree';
import { changeFieldType, getChildKind, getFieldDefinition } from './field-types';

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
  ObjectFieldWithFieldGroups: field(
    'object',
    { field_groups: { type: 'array' }, collapsed: { type: 'boolean' } },
    ['widget', 'field_groups'],
  ),
  ListFieldWithFieldGroups: field(
    'list',
    { field_groups: { type: 'array' }, summary: { type: 'string' } },
    ['widget', 'field_groups'],
  ),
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
    expect(getChildListKey({ item: { include: 'a' }, isType: false })).toBeUndefined();
    expect(getChildListKey({ item: { include: 'a' }, isType: true })).toBeUndefined();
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

describe('child shapes of a field with invalid or conflicting options', () => {
  /**
   * Describe how each function of the field tree sees a List field.
   * @param {Record<string, any>} options Options of the field other than its name and type.
   * @returns {Record<string, any>} What each function returns.
   */
  const inspect = (options) => {
    const node = { item: { name: 'a', widget: 'list', ...options }, isType: false };
    const childList = getFieldChildList(node);

    return {
      kind: getChildKind(node),
      children: getFieldChildren(node).map(({ item, isType }) => ({ name: item.name, isType })),
      childList: Object.keys(options).find((key) => options[key] === childList),
      childListKey: getChildListKey(node),
      definition: getFieldDefinition(node),
    };
  };

  const simpleList = {
    kind: undefined,
    children: [],
    childList: undefined,
    childListKey: 'fields',
    definition: 'SimpleListField',
  };

  test.each([
    { options: { types: {} }, expected: simpleList },
    { options: { types: 'x' }, expected: simpleList },
    { options: { fields: 'x' }, expected: simpleList },
    { options: { fields: {} }, expected: simpleList },
    { options: { field: [] }, expected: simpleList },
    { options: { field: 'x' }, expected: simpleList },
    {
      options: { field: { name: 'b' }, fields: [{ name: 'c' }] },
      expected: {
        kind: 'field',
        children: [{ name: 'b', isType: false }],
        childList: undefined,
        childListKey: undefined,
        definition: 'ListFieldWithSubField',
      },
    },
    {
      options: { field: { name: 'b' }, types: [{ name: 't' }] },
      expected: {
        kind: 'types',
        children: [{ name: 't', isType: true }],
        childList: 'types',
        childListKey: 'types',
        definition: 'ListFieldWithTypes',
      },
    },
    {
      options: { fields: [{ name: 'c' }], types: [{ name: 't' }] },
      expected: {
        kind: 'types',
        children: [{ name: 't', isType: true }],
        childList: 'types',
        childListKey: 'types',
        definition: 'ListFieldWithTypes',
      },
    },
    {
      options: { field: [], fields: [{ name: 'c' }] },
      expected: {
        kind: 'fields',
        children: [{ name: 'c', isType: false }],
        childList: 'fields',
        childListKey: 'fields',
        definition: 'ListFieldWithSubFields',
      },
    },
  ])('sees $options the same way everywhere', ({ options, expected }) => {
    expect(inspect(options)).toEqual(expected);
  });

  test('removing the last subfield refits a List field left with invalid options only', () => {
    const sub = { name: 'b' };
    const item = { name: 'a', widget: 'list', fields: [sub], types: {}, summary: 's' };

    removeField({ fields: [item] }, sub);
    expect(item).toEqual({ name: 'a', widget: 'list' });
  });

  test('turning a List field into an Object field keeps the single subfield it shows', () => {
    const sub = { name: 'b' };
    const item = { name: 'a', widget: 'list', field: sub, fields: 'x' };

    changeFieldType(item, 'object');
    expect(item).toEqual({ name: 'a', widget: 'object', fields: [sub] });
  });
});

describe('getFieldTreeOptions()', () => {
  test('leaves the properties of an image to the settings form', () => {
    expect(getFieldTreeOptions({ item: { widget: 'object' }, isType: false })).toContain('fields');
    expect(getFieldTreeOptions({ item: { widget: 'image' }, isType: true })).toContain('fields');
    expect(getFieldTreeOptions({ item: { widget: 'datetime' }, isType: false })).not.toContain(
      'fields',
    );
    expect(getFieldTreeOptions({ item: { widget: 'image' }, isType: false })).toEqual([
      'widget',
      'field_groups',
      'types',
      'field',
    ]);
  });
});

describe('an SEO field, which has properties along with ordinary fields', () => {
  const creator = { name: 'creator', widget: 'string' };
  const include = { include: 'social' };

  test('only has the fields and fieldsets in the tree', () => {
    const item = {
      name: 'seo',
      widget: 'seo',
      fields: ['title', { name: 'metaDescription', property: 'description' }, creator, include],
    };

    const node = { item, isType: false };

    expect(getFieldChildren(node).map((child) => child.item)).toEqual([creator, include]);
    // Their position in the whole list is what changes
    expect(getFieldChildList(node)).toBe(item.fields);
    expect(getChildListKey(node)).toBe('fields');
    expect(getFieldChildren({ item: { name: 'seo', widget: 'seo' }, isType: false })).toEqual([]);
    // The whole list goes in the settings form as well
    expect(getFieldTreeOptions(node)).not.toContain('fields');
  });

  test('keeps the default properties when a field is added', () => {
    const seo = { name: 'seo', widget: 'seo' };

    addField(seo, 'fields', { ...creator });
    expect(seo).toHaveProperty('fields', ['title', 'description', creator]);

    // An empty list means the default properties as well
    const empty = { name: 'seo', widget: 'seo', fields: [] };

    expect(getFieldListItems(empty, 'fields')).toEqual(['title', 'description']);
    addField(empty, 'fields', { ...include });
    expect(empty).toHaveProperty('fields', ['title', 'description', include]);
    expect(getFieldListItems(empty, 'fields')).toBe(empty.fields);
    // The default properties themselves aren’t changed
    expect(getFieldListItems({ widget: 'seo' }, 'fields')).toEqual(['title', 'description']);
    expect(getFieldListItems({ widget: 'object' }, 'fields')).toBeUndefined();
  });

  test('goes back to the default properties when it’s left without anything', () => {
    const item = { ...creator };
    const seo = { name: 'seo', widget: 'seo', fields: [item] };

    expect(removeField({ fields: [seo] }, item)).toBe(true);
    expect(seo).toEqual({ name: 'seo', widget: 'seo' });
  });
});

describe('field groups', () => {
  /**
   * Create a collection whose fields are in two groups.
   * @returns {Record<string, any>} Collection.
   */
  const createGrouped = () => ({
    name: 'posts',
    folder: 'content/posts',
    field_groups: [
      { name: 'content', label: 'Content', fields: [{ name: 'title' }, { name: 'body' }] },
      { name: 'meta', fields: [{ name: 'author' }] },
    ],
    summary: '{{title}}',
  });

  test('lists the groups as the top level of the tree', () => {
    const holder = createGrouped();
    const nodes = getTopFieldNodes({ ...holder, field_groups: [...holder.field_groups, null] });

    expect(hasFieldGroups(holder)).toBe(true);
    expect(nodes).toEqual([
      { item: holder.field_groups[0], isType: false, isGroup: true },
      { item: holder.field_groups[1], isType: false, isGroup: true },
    ]);
    expect(getTopFieldList(holder)).toBe(holder.field_groups);
    // A group holds top-level fields, but no subfields
    expect(getFieldChildren(nodes[0]).map(({ item }) => item.name)).toEqual(['title', 'body']);
    expect(getFieldChildList(nodes[0])).toBe(holder.field_groups[0].fields);
    expect(getChildListKey(nodes[0])).toBeUndefined();
    expect(getChildKind(nodes[0])).toBe('fields');
    expect(getFieldDefinition(nodes[0])).toBe('FieldGroup');
    expect(getFieldTreeOptions(nodes[0])).toEqual(['fields']);
  });

  test('gets the groups, leaving out what isn’t one', () => {
    const holder = createGrouped();

    expect(getFieldGroupItems({ field_groups: [null, ...holder.field_groups, 'seo'] })).toEqual(
      holder.field_groups,
    );
    expect(getFieldGroupItems({ fields: [] })).toEqual([]);
    expect(checkNewFieldGroupName('meta', { field_groups: [null, { name: 'meta' }] })).toBe(
      'taken',
    );
  });

  test('lists the fields as the top level of the tree without groups', () => {
    const holder = { name: 'pages', fields: [{ name: 'title' }] };

    expect(hasFieldGroups(holder)).toBe(false);
    expect(getTopFieldNodes(holder)).toEqual([{ item: holder.fields[0], isType: false }]);
    expect(getTopFieldList(holder)).toBe(holder.fields);
  });

  test('finds and removes a group or a field in it', () => {
    const holder = createGrouped();
    const [content, meta] = holder.field_groups;

    expect(findFieldLocation(holder, meta)).toEqual({
      parent: holder,
      key: 'field_groups',
      list: holder.field_groups,
      index: 1,
    });
    expect(findFieldLocation(holder, content.fields[1])).toMatchObject({
      parent: content,
      key: 'fields',
      index: 1,
    });

    expect(removeField(holder, content.fields[1])).toBe(true);
    expect(content.fields).toEqual([{ name: 'title' }]);
    expect(removeField(holder, meta)).toBe(true);
    expect(holder.field_groups).toEqual([content]);
  });

  test('lists the fields as before once the last group is removed, where the groups were', () => {
    const holder = createGrouped();

    removeField(holder, holder.field_groups[1]);
    removeField(holder, holder.field_groups[0]);

    expect(holder).toEqual({
      name: 'posts',
      folder: 'content/posts',
      fields: [],
      summary: '{{title}}',
    });
    expect(Object.keys(holder)).toEqual(['name', 'folder', 'fields', 'summary']);
  });

  test('gets the top-level fields across the groups, and the group of a field', () => {
    const holder = createGrouped();
    const [content, meta] = holder.field_groups;

    expect(getTopFields(holder).map(({ name }) => name)).toEqual(['title', 'body', 'author']);
    expect(getTopFields({ field_groups: [null, { name: 'empty' }] })).toEqual([]);
    expect(getTopFields({ fields: [{ name: 'title' }] })).toEqual([{ name: 'title' }]);
    expect(getTopFields({})).toEqual([]);
    expect(findOwnFieldGroup(holder, meta.fields[0])).toEqual({ holder, group: meta });
    expect(findOwnFieldGroup(holder, content)).toBeUndefined();
    expect(findOwnFieldGroup({ field_groups: [null] }, content)).toBeUndefined();
    expect(findOwnFieldGroup({ fields: [content] }, content)).toBeUndefined();
  });

  test('checks the name of a new group', () => {
    const holder = createGrouped();

    expect(checkNewFieldGroupName('', holder)).toBe('empty');
    expect(checkNewFieldGroupName('a b', holder)).toBe('invalid');
    expect(checkNewFieldGroupName('meta', holder)).toBe('taken');
    expect(checkNewFieldGroupName('seo', holder)).toBeUndefined();
    expect(checkNewFieldGroupName('fields', { fields: [] })).toBeUndefined();
  });

  test('groups the fields, keeping the option where the fields were', () => {
    const fields = [{ name: 'title' }];
    const holder = { name: 'pages', fields, summary: '{{title}}' };

    expect(groupFields(holder, { name: 'main', label: '' })).toEqual({ name: 'main', fields });
    expect(Object.keys(holder)).toEqual(['name', 'field_groups', 'summary']);

    /** @type {Record<string, any>} */
    const empty = { name: 'home', fields: 'invalid' };

    expect(groupFields(empty, { name: 'main', label: 'Main' })).toEqual({
      name: 'main',
      label: 'Main',
      fields: [],
    });

    /** @type {Record<string, any>} */
    const none = { name: 'home' };

    groupFields(none, { name: 'main' });
    expect(none).toEqual({ name: 'home', field_groups: [{ name: 'main', fields: [] }] });
  });

  test('adds a group', () => {
    const holder = createGrouped();

    expect(addFieldGroup(holder, { name: 'seo', label: 'SEO' })).toEqual({
      name: 'seo',
      label: 'SEO',
      fields: [],
    });
    expect(holder.field_groups).toHaveLength(3);
  });

  test('ungroups the fields, keeping the option where the groups were', () => {
    const holder = createGrouped();

    ungroupFields(holder);

    expect(holder).toEqual({
      name: 'posts',
      folder: 'content/posts',
      fields: [{ name: 'title' }, { name: 'body' }, { name: 'author' }],
      summary: '{{title}}',
    });
    expect(Object.keys(holder)).toEqual(['name', 'folder', 'fields', 'summary']);
  });

  test('keeps the fields given along with the groups when ungrouping', () => {
    /** @type {Record<string, any>} */
    const holder = { fields: [{ name: 'title' }], ...createGrouped() };

    ungroupFields(holder);

    expect(holder.fields.map((/** @type {any} */ { name }) => name)).toEqual([
      'title',
      'title',
      'body',
      'author',
    ]);
    expect(holder).not.toHaveProperty('field_groups');
  });

  test('moves a field to another group', () => {
    const holder = createGrouped();
    const [content, meta] = holder.field_groups;
    const [title] = content.fields;

    expect(moveFieldToGroup(holder, title, 'meta')).toBe(title);
    expect(content.fields).toEqual([{ name: 'body' }]);
    expect(meta.fields).toEqual([{ name: 'author' }, { name: 'title' }]);

    // Nothing happens with the same group, an unknown one, or a field outside the groups
    expect(moveFieldToGroup(holder, title, 'meta')).toBeUndefined();
    expect(moveFieldToGroup(holder, title, 'seo')).toBeUndefined();
    expect(moveFieldToGroup(holder, { name: 'other' }, 'content')).toBeUndefined();
    expect(moveFieldToGroup({ fields: [title] }, title, 'content')).toBeUndefined();

    // A group without a list of fields gets one
    holder.field_groups.push({ name: 'seo' });
    moveFieldToGroup(holder, title, 'seo');
    expect(holder.field_groups[2].fields).toEqual([{ name: 'title' }]);
  });
});

describe('nested field groups', () => {
  /**
   * Create a collection with groups in an Object field, a List field and a variable type.
   * @returns {Record<string, any>} Collection.
   */
  const createNested = () => ({
    name: 'posts',
    fields: [
      {
        name: 'meta',
        widget: 'object',
        field_groups: [
          { name: 'seo', fields: [{ name: 'title' }] },
          { name: 'social', fields: [{ name: 'card' }] },
        ],
        collapsed: true,
      },
      {
        name: 'rows',
        widget: 'list',
        field_groups: [{ name: 'main', fields: [{ name: 'text' }] }],
        summary: '{{text}}',
      },
      {
        name: 'blocks',
        widget: 'list',
        types: [{ name: 'hero', field_groups: [{ name: 'main', fields: [{ name: 'image' }] }] }],
      },
    ],
  });

  test('shows the groups of an Object or List field and a variable type as children', () => {
    const holder = createNested();
    const [meta, rows, blocks] = getTopFieldNodes(holder);

    [meta, rows, getFieldChildren(blocks)[0]].forEach((node) => {
      expect(getChildKind(node)).toBe('field_groups');
      expect(getChildListKey(node)).toBe('fields');
      expect(getFieldChildList(node)).toBe(node.item.field_groups);
      getFieldChildren(node).forEach((group) => {
        expect(group.isGroup).toBe(true);
        expect(getFieldChildren(group).map(({ item }) => item.name)).toHaveLength(1);
      });
    });
    expect(getFieldDefinition(meta)).toBe('ObjectFieldWithFieldGroups');
    expect(getFieldDefinition(rows)).toBe('ListFieldWithFieldGroups');
    expect(getFieldTreeOptions(rows)).toContain('field_groups');
    // Only an Object or List field can be grouped
    expect(
      getChildKind({ item: { widget: 'seo', fields: [], field_groups: [] }, isType: false }),
    ).toBe('fields');
  });

  test('finds, removes and lists the items in nested groups', () => {
    const holder = createNested();
    const [meta, rows, blocks] = holder.fields;
    const [seo] = meta.field_groups;
    const { image } = { image: blocks.types[0].field_groups[0].fields[0] };

    expect(findOwnFieldGroup(holder, seo.fields[0])).toEqual({ holder: meta, group: seo });
    expect(findOwnFieldGroup(holder, image)?.holder).toBe(blocks.types[0]);
    expect(findOwnFieldGroup(holder, meta)).toBeUndefined();
    expect(getSiblingItems(holder, seo, 'fields').map((/** @type {any} */ f) => f.name)).toEqual([
      'title',
      'card',
    ]);
    expect(getSiblingItems(holder, rows, 'fields')).toBeUndefined();
    expect(getSiblingItems(holder, holder, 'fields')).toBe(holder.fields);
    expect(getFieldAddParent(meta, 'fields')).toBe(meta.field_groups[1]);
    expect(getFieldAddParent(blocks, 'types')).toBe(blocks);
    expect(getFieldAddParent(holder, 'fields')).toBe(holder);

    const seoField = { widget: 'seo', field_groups: [{ name: 'main' }] };

    expect(getFieldAddParent(seoField, 'fields')).toBe(seoField);
    expect(removeField(holder, image)).toBe(true);
    expect(blocks.types[0].field_groups[0].fields).toEqual([]);
  });

  test('leaves no empty fields list in a List field when the last group goes', () => {
    const holder = createNested();
    const [meta, rows, blocks] = holder.fields;
    const [type] = blocks.types;

    removeField(holder, rows.field_groups[0]);
    expect(rows).toEqual({ name: 'rows', widget: 'list' });

    removeField(holder, meta.field_groups[1]);
    removeField(holder, meta.field_groups[0]);
    expect(Object.keys(meta)).toEqual(['name', 'widget', 'fields', 'collapsed']);
    expect(meta.fields).toEqual([]);

    removeField(holder, type.field_groups[0]);
    expect(type).toEqual({ name: 'hero', fields: [] });
  });

  test('keeps the fields given along with the groups when the last group goes', () => {
    const fields = [{ name: 'title' }];
    const holder = { name: 'a', fields, field_groups: [{ name: 'main', fields: [] }] };

    removeField(holder, holder.field_groups[0]);

    expect(holder).toEqual({ name: 'a', fields });
  });

  test('ungroups a nested holder, dropping an empty list of a List field', () => {
    const holder = createNested();
    const [meta, rows] = holder.fields;

    ungroupFields(meta);
    expect(meta.fields.map((/** @type {any} */ f) => f.name)).toEqual(['title', 'card']);
    expect(Object.keys(meta)).toEqual(['name', 'widget', 'fields', 'collapsed']);

    rows.field_groups[0].fields = [];
    ungroupFields(rows);
    expect(rows).toEqual({ name: 'rows', widget: 'list' });
  });

  test('replaces an empty list of groups as a field is added', () => {
    /** @type {Record<string, any>} */
    const holder = { name: 'rows', widget: 'list', field_groups: [] };

    addField(holder, 'fields', { name: 'a' });
    expect(holder).toEqual({ name: 'rows', widget: 'list', fields: [{ name: 'a' }] });

    /** @type {Record<string, any>} */
    const both = { fields: [{ name: 'b' }], field_groups: [] };

    addField(both, 'fields', { name: 'a' });
    expect(both).toEqual({ fields: [{ name: 'b' }, { name: 'a' }] });
  });

  test('moves a field between the groups of a nested holder', () => {
    const holder = createNested();
    const [meta] = holder.fields;
    const [seo, social] = meta.field_groups;
    const [title] = seo.fields;

    expect(moveFieldToGroup(meta, title, 'social')).toBe(title);
    expect(social.fields.map((/** @type {any} */ f) => f.name)).toEqual(['card', 'title']);
  });

  test('tells what can be grouped', () => {
    /**
     * Check a field.
     * @param {Record<string, any>} item Field.
     * @param {boolean} [isType] Whether it’s a variable type.
     * @returns {boolean} Result.
     */
    const check = (item, isType = false) => canHaveFieldGroups({ item, isType });

    expect(check({ widget: 'object', fields: [] })).toBe(true);
    expect(check({ widget: 'object' })).toBe(true);
    expect(check({ widget: 'object', field_groups: [] })).toBe(true);
    expect(check({ widget: 'list', fields: [] })).toBe(true);
    expect(check({ name: 't', widget: 'object' }, true)).toBe(true);
    expect(check({ name: 't', fields: [] }, true)).toBe(true);
    expect(check({ widget: 'list' })).toBe(false);
    expect(check({ widget: 'list', field: {} })).toBe(false);
    expect(check({ widget: 'list', types: [] })).toBe(false);
    expect(check({ widget: 'object', types: [] })).toBe(false);
    expect(check({ widget: 'seo', fields: [] })).toBe(false);
    expect(check({ widget: 'image' })).toBe(false);
    expect(check({ include: 'link' })).toBe(false);
    expect(canHaveFieldGroups({ item: { name: 'g' }, isType: false, isGroup: true })).toBe(false);
  });

  test('tells which nested holder the group actions of a node apply to', () => {
    const holder = createNested();
    const [meta] = holder.fields;
    const [seo] = meta.field_groups;
    const [title] = seo.fields;
    const grouped = { field_groups: [{ name: 'main', fields: [] }] };

    /**
     * Get the holder for a group.
     * @param {Record<string, any>} root Root holder.
     * @param {Record<string, any>} item Group.
     * @returns {Record<string, any> | undefined} Holder.
     */
    const ofGroup = (root, item) =>
      getNestedGroupingHolder(root, { item, isType: false, isGroup: true });

    expect(ofGroup(holder, seo)).toBe(meta);
    expect(ofGroup(holder, {})).toBeUndefined();
    // The top-level groups have actions of their own
    expect(ofGroup(grouped, grouped.field_groups[0])).toBeUndefined();
    expect(getNestedGroupingHolder(holder, { item: meta, isType: false })).toBe(meta);
    expect(getNestedGroupingHolder(holder, { item: title, isType: false })).toBeUndefined();
    expect(getNestedGroupingHolder(holder, undefined)).toBeUndefined();
  });

  describe('changing the type of a field with groups', () => {
    /**
     * Create a list of field groups.
     * @returns {Record<string, any>[]} Groups.
     */
    const groups = () => [{ name: 'main', fields: [{ name: 'a' }] }];

    test('keeps the groups of an Object or List field', () => {
      /** @type {Record<string, any>} */
      const item = { name: 'a', widget: 'object', field_groups: groups() };

      changeFieldType(item, 'list');
      expect(item).toEqual({ name: 'a', widget: 'list', field_groups: groups() });
      changeFieldType(item, 'object');
      expect(item).toEqual({ name: 'a', widget: 'object', field_groups: groups() });
    });

    test('keeps the fields, but not the groups, for an SEO field', () => {
      /** @type {Record<string, any>} */
      const item = { name: 'a', widget: 'object', field_groups: [...groups(), { name: 'none' }] };

      changeFieldType(item, 'seo');
      expect(item).toEqual({
        name: 'a',
        widget: 'seo',
        fields: [{ name: 'a', widget: 'string' }],
      });
    });

    test('drops the groups a type can’t have, and an empty list of them for a List field', () => {
      /** @type {Record<string, any>} */
      const item = { name: 'a', widget: 'object', field_groups: groups() };

      changeFieldType(item, 'number');
      expect(item).toEqual({ name: 'a', widget: 'number' });

      /** @type {Record<string, any>} */
      const empty = { name: 'a', widget: 'object', field_groups: [] };

      changeFieldType(empty, 'list');
      expect(empty).toEqual({ name: 'a', widget: 'list' });
    });

    test('never removes groups or fields given in conflict with other options', () => {
      /** @type {Record<string, any>} */
      const item = {
        name: 'a',
        widget: 'object',
        fields: [{ name: 'b' }],
        field_groups: groups(),
        types: [],
      };

      changeFieldType(item, 'list');
      expect(item.field_groups).toEqual(groups());
      expect(item.fields).toEqual([{ name: 'b' }]);

      /** @type {Record<string, any>} */
      const single = { name: 'a', widget: 'list', field: { name: 'b' }, field_groups: groups() };

      changeFieldType(single, 'object');
      expect(single).toEqual({ name: 'a', widget: 'object', field_groups: groups() });
    });
  });
});

describe('removeEmptyFieldLists()', () => {
  test('removes the empty lists only', () => {
    const holder = { fields: [], field_groups: [], label: 'Index' };

    removeEmptyFieldLists(holder);
    expect(holder).toEqual({ label: 'Index' });

    const other = { fields: [{ name: 'title' }], field_groups: 'x' };

    removeEmptyFieldLists(other);
    expect(other).toEqual({ fields: [{ name: 'title' }], field_groups: 'x' });
  });
});
