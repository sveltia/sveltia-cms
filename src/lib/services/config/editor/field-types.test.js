import { beforeEach, describe, expect, test, vi } from 'vitest';

import { BUILTIN_FIELD_TYPES } from '$lib/services/contents/fields';

import {
  changeFieldType,
  createField,
  getChildKind,
  getFieldDefinition,
  getFieldType,
  getFieldTypeDocsURL,
  getFieldTypeIcon,
  getFieldTypeOptions,
} from './field-types';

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

describe('getFieldType()', () => {
  test('returns the type, String by default', () => {
    expect(getFieldType({ name: 'a', widget: 'number' })).toBe('number');
    expect(getFieldType({ name: 'a' })).toBe('string');
    expect(getFieldType({ name: 'a', widget: '' })).toBe('string');
    expect(getFieldType({ name: 'a', widget: 1 })).toBe('string');
  });
});

describe('getFieldTypeOptions()', () => {
  test('lists the built-in and registered types, along with an unknown current one', () => {
    registry.set('rating', {});

    const types = getFieldTypeOptions('mystery');

    expect(types).toContain('string');
    expect(types).toContain('object');
    expect(types.at(-2)).toBe('rating');
    expect(types.at(-1)).toBe('mystery');
    expect(getFieldTypeOptions('string').filter((type) => type === 'string')).toHaveLength(1);
    expect(getFieldTypeOptions()).not.toContain('mystery');
  });
});

describe('getFieldTypeIcon()', () => {
  test('gives each built-in type an icon of its own, Markdown sharing that of RichText', () => {
    const icons = BUILTIN_FIELD_TYPES.map(getFieldTypeIcon);

    expect(icons).not.toContain('extension');
    expect(getFieldTypeIcon('string')).toBe('text_fields');
    expect(getFieldTypeIcon('markdown')).toBe(getFieldTypeIcon('richtext'));
    expect(new Set(icons).size).toBe(BUILTIN_FIELD_TYPES.length - 1);
  });

  test('gives a custom type a puzzle piece', () => {
    expect(getFieldTypeIcon('rating')).toBe('extension');
    expect(getFieldTypeIcon('toString')).toBe('extension');
  });
});

describe('getFieldTypeDocsURL()', () => {
  test('links a built-in type to its page, and nothing else', () => {
    registry.set('rating', {});

    expect(getFieldTypeDocsURL('string')).toBe('https://sveltiacms.app/docs/fields/string');
    expect(getFieldTypeDocsURL('richtext')).toBe('https://sveltiacms.app/docs/fields/richtext');
    expect(getFieldTypeDocsURL('rating')).toBeUndefined();
    expect(getFieldTypeDocsURL('mystery')).toBeUndefined();
  });
});

describe('getChildKind()', () => {
  test('tells which children a field or variable type has', () => {
    expect(getChildKind({ item: { name: 'a', widget: 'list', types: [] }, isType: false })).toBe(
      'types',
    );
    expect(getChildKind({ item: { name: 'a', widget: 'list', field: {} }, isType: false })).toBe(
      'field',
    );
    expect(getChildKind({ item: { name: 'a', widget: 'object', fields: [] }, isType: false })).toBe(
      'fields',
    );
    expect(getChildKind({ item: { name: 'a', widget: 'object' }, isType: false })).toBeUndefined();
  });

  test('only looks for the subfields of a variable type', () => {
    expect(getChildKind({ item: { name: 't', fields: [] }, isType: true })).toBe('fields');
    expect(
      getChildKind({ item: { name: 't', types: [], field: {} }, isType: true }),
    ).toBeUndefined();
  });

  test('finds nothing in a field of another type', () => {
    expect(getChildKind({ item: { name: 'a', fields: [] }, isType: false })).toBeUndefined();
  });
});

describe('getFieldDefinition()', () => {
  test('returns the definition of a variable type', () => {
    expect(getFieldDefinition({ item: { name: 'a' }, isType: true })).toBe('VariableFieldType');
  });

  test('tells the kinds of List and Object fields apart', () => {
    /**
     * Get the definition of a field.
     * @param {Record<string, any>} item Field.
     * @returns {string} Definition name.
     */
    const get = (item) => getFieldDefinition({ item: { name: 'a', ...item }, isType: false });

    expect(get({ widget: 'list', types: [] })).toBe('ListFieldWithTypes');
    expect(get({ widget: 'list', field: { name: 'b' } })).toBe('ListFieldWithSubField');
    expect(get({ widget: 'list', fields: [] })).toBe('ListFieldWithSubFields');
    expect(get({ widget: 'list' })).toBe('SimpleListField');
    expect(get({ widget: 'object', types: [] })).toBe('ObjectFieldWithTypes');
    expect(get({ widget: 'object', fields: [] })).toBe('ObjectFieldWithSubFields');
  });

  test('finds the definitions of other types in the schema', () => {
    expect(getFieldDefinition({ item: { name: 'a' }, isType: false })).toBe('StringField');
    expect(getFieldDefinition({ item: { name: 'a', widget: 'number' }, isType: false })).toBe(
      'NumberField',
    );
    expect(getFieldDefinition({ item: { name: 'a', widget: 'hidden' }, isType: false })).toBe(
      'HiddenField',
    );
    expect(getFieldDefinition({ item: { name: 'a', widget: 'rating' }, isType: false })).toBe(
      'CustomField',
    );
  });

  test('falls back to a custom field without the schema', () => {
    mockGetRawConfigSchema.mockReturnValue(undefined);

    expect(getFieldDefinition({ item: { name: 'a' }, isType: false })).toBe('CustomField');
  });

  test('skips a group the schema lacks or a member without a type', () => {
    mockGetRawConfigSchema.mockReturnValue({
      definitions: { VisibleField: { anyOf: [{ $ref: '#/definitions/Missing' }, null] } },
    });

    expect(getFieldDefinition({ item: { name: 'a' }, isType: false })).toBe('CustomField');
  });
});

describe('createField()', () => {
  test('creates a field with the options its type requires, empty', () => {
    expect(createField({ name: 'title', label: 'Title' })).toEqual({
      name: 'title',
      label: 'Title',
      widget: 'string',
    });
    expect(createField({ name: 'author', type: 'relation' })).toEqual({
      name: 'author',
      widget: 'relation',
      collection: '',
      search_fields: [],
      options: {},
      multiple: false,
      max: 0,
      either: false,
    });
    expect(createField({ name: 'choice', type: 'select' })).toEqual({
      name: 'choice',
      widget: 'select',
      options: '',
    });
    expect(createField({ name: 'meta', type: 'object' })).toEqual({
      name: 'meta',
      widget: 'object',
      fields: [],
    });
  });

  test('creates a variable type', () => {
    expect(createField({ name: 'quote', label: 'Quote', type: 'string', isType: true })).toEqual({
      name: 'quote',
      label: 'Quote',
      widget: 'object',
      fields: [],
    });
  });

  test('creates a field of any type without the schema', () => {
    mockGetRawConfigSchema.mockReturnValue(undefined);

    expect(createField({ name: 'a', type: 'relation' })).toEqual({ name: 'a', widget: 'relation' });
  });
});

describe('changeFieldType()', () => {
  test('removes the options the new type doesn’t take and adds those it requires', () => {
    const item = { name: 'count', label: 'Count', hint: 'Hint', maxlength: 3 };

    changeFieldType(item, 'number');
    expect(item).toEqual({ name: 'count', label: 'Count', hint: 'Hint', widget: 'number' });

    changeFieldType(item, 'select');
    expect(item).toEqual({
      name: 'count',
      label: 'Count',
      hint: 'Hint',
      widget: 'select',
      options: '',
    });
  });

  test('removes the `fields` option when changing to or from an Image field', () => {
    const image = { name: 'a', widget: 'image', fields: ['src', 'alt'] };
    const object = { name: 'b', widget: 'object', fields: [{ name: 'c' }] };

    changeFieldType(image, 'list');
    expect(image).toEqual({ name: 'a', widget: 'list' });

    changeFieldType(object, 'image');
    expect(object).not.toHaveProperty('fields');
  });

  test('removes the properties of an SEO field, but keeps its fields', () => {
    const creator = { name: 'creator', widget: 'string' };
    const include = { include: 'social' };

    const seo = {
      name: 'a',
      widget: 'seo',
      fields: ['title', { name: 'noindex' }, creator, include],
    };

    changeFieldType(seo, 'seo');
    expect(seo.fields).toHaveLength(4);
    changeFieldType(seo, 'object');
    expect(seo).toEqual({ name: 'a', widget: 'object', fields: [creator, include] });

    // An Image field only has properties
    const other = { name: 'a', widget: 'seo', fields: ['title', creator] };

    changeFieldType(other, 'image');
    expect(other).not.toHaveProperty('fields');

    const plain = { name: 'a', widget: 'seo', fields: ['title'] };

    changeFieldType(plain, 'list');
    expect(plain).not.toHaveProperty('fields');
  });

  test('removes the properties of a DateTime field', () => {
    const date = { name: 'a', widget: 'datetime', fields: ['datetime', 'timezone'] };

    changeFieldType(date, 'string');
    expect(date).toEqual({ name: 'a', widget: 'string' });
  });

  test('keeps the subfields in an SEO field', () => {
    const object = { name: 'a', widget: 'object', fields: [{ name: 'title' }, { include: 'b' }] };

    changeFieldType(object, 'seo');
    // A field without a type would be taken for a property
    expect(object).toEqual({
      name: 'a',
      widget: 'seo',
      fields: [{ name: 'title', widget: 'string' }, { include: 'b' }],
    });

    const list = { name: 'a', widget: 'list', field: { name: 'b' } };

    changeFieldType(list, 'seo');
    expect(list).toHaveProperty('fields', [{ name: 'b', widget: 'string' }]);

    const empty = { name: 'a', widget: 'object', fields: [] };

    changeFieldType(empty, 'seo');
    expect(empty).not.toHaveProperty('fields');
  });

  test('turns the single subfield of a List field into a subfield of an Object field', () => {
    const sub = { name: 'b' };
    const item = { name: 'a', widget: 'list', field: sub };

    changeFieldType(item, 'object');
    expect(item).toEqual({ name: 'a', widget: 'object', fields: [sub] });

    const withFields = { name: 'a', widget: 'list', field: sub, fields: [] };

    changeFieldType(withFields, 'object');
    expect(withFields).toEqual({ name: 'a', widget: 'object', fields: [] });
  });

  test('makes an Object field without subfields a plain list', () => {
    const item = { name: 'a', widget: 'object', fields: [] };
    const typed = { name: 'b', widget: 'object', types: [] };

    changeFieldType(item, 'list');
    expect(item).toEqual({ name: 'a', widget: 'list' });
    changeFieldType(typed, 'list');
    expect(typed).toEqual({ name: 'b', widget: 'list' });
  });

  test('keeps the subfields when the new type can have them', () => {
    const sub = { name: 'b' };
    const item = { name: 'a', widget: 'object', fields: [sub] };

    changeFieldType(item, 'list');
    expect(item).toEqual({ name: 'a', widget: 'list', fields: [sub] });
  });

  test('keeps every option of a custom type, or without the schema', () => {
    const item = { name: 'a', maxlength: 3 };

    changeFieldType(item, 'rating');
    expect(item).toEqual({ name: 'a', widget: 'rating', maxlength: 3 });

    mockGetRawConfigSchema.mockReturnValue(undefined);
    changeFieldType(item, 'number');
    expect(item).toEqual({ name: 'a', widget: 'number', maxlength: 3 });
  });
});
