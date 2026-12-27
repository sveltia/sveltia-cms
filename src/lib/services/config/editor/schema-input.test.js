import { describe, expect, test, vi } from 'vitest';

import { getSchemaFormOptions } from './form-options';
import { getSchemaInput } from './schema-input';

const { mockGetRawConfigSchema } = vi.hoisted(() => ({ mockGetRawConfigSchema: vi.fn() }));

vi.mock('$lib/services/config/schema/loader', () => ({
  getRawConfigSchema: mockGetRawConfigSchema,
}));

const DEFINITIONS = {
  Mode: { type: 'string', enum: ['simple', 'preview'] },
  Numbers: { enum: [1, 2] },
  Options: { type: 'object', properties: { a: { type: 'string' } } },
  Property: { type: 'object', properties: { property: { $ref: '#/definitions/Mode' } } },
  Value: { type: ['string', 'number'] },
  Choice: { type: 'object', properties: { label: { type: 'string' } } },
};

const VIEW_DEFINITIONS = {
  Value: { type: ['string', 'number', 'boolean'] },
  Filter: {
    type: 'object',
    properties: {
      field: { type: 'string' },
      eq: { $ref: '#/definitions/Value' },
      in: { type: 'array', items: { $ref: '#/definitions/Value' } },
    },
    required: ['field'],
  },
  Filters: {
    type: 'object',
    properties: {
      filters: { type: 'array', items: { $ref: '#/definitions/Filter' } },
      default: { type: 'string' },
    },
    required: ['filters'],
  },
  Sortable: {
    type: 'object',
    properties: { field: { type: 'string' }, label: { type: 'string' } },
    required: ['field'],
  },
  SortableFields: {
    type: 'object',
    properties: { fields: { type: 'array', items: { type: 'string' } } },
    required: ['fields'],
  },
  CollectionFilter: {
    type: 'object',
    properties: { field: { type: 'string' }, value: { anyOf: [{}, { type: 'array' }] } },
  },
  RelationFieldFilterOptions: {
    type: 'object',
    properties: { field: { type: 'string' }, values: { type: 'array', items: {} } },
    required: ['field', 'values'],
  },
  RelationField: {
    type: 'object',
    properties: {
      default: { type: 'array', items: {} },
      filters: { type: 'array', items: { $ref: '#/definitions/RelationFieldFilterOptions' } },
    },
  },
};

describe('view options', () => {
  test('offers a value whose type the user chooses, and lists of them', () => {
    expect(getSchemaInput({ $ref: '#/definitions/Value' }, VIEW_DEFINITIONS)).toEqual({
      kind: 'value',
    });
    expect(getSchemaInput(VIEW_DEFINITIONS.Filter.properties.in, VIEW_DEFINITIONS)).toEqual({
      kind: 'values',
    });
  });

  test('offers a list of items or an object holding it', () => {
    const list = { type: 'array', items: { $ref: '#/definitions/Filter' } };

    expect(
      getSchemaInput({ anyOf: [{ $ref: '#/definitions/Filters' }, list] }, VIEW_DEFINITIONS),
    ).toEqual({
      kind: 'wrapped',
      definition: 'Filters',
      listKey: 'filters',
      item: { kind: 'items', definition: 'Filter', nameKey: 'field' },
    });

    const strings = {
      type: 'array',
      items: { anyOf: [{ type: 'string' }, { $ref: '#/definitions/Sortable' }] },
    };

    expect(
      getSchemaInput(
        { anyOf: [{ $ref: '#/definitions/SortableFields' }, strings] },
        VIEW_DEFINITIONS,
      ),
    ).toEqual({
      kind: 'wrapped',
      definition: 'SortableFields',
      listKey: 'fields',
      item: { kind: 'items', definition: 'Sortable', nameKey: 'field', text: true },
      stringList: true,
    });
  });

  test('doesn’t offer a choice whose object doesn’t hold the list', () => {
    const list = { type: 'array', items: { $ref: '#/definitions/Filter' } };

    [
      // Its list is of other items
      [{ $ref: '#/definitions/SortableFields' }, list],
      // It requires more than the list
      [{ $ref: '#/definitions/RelationFieldFilterOptions' }, list],
      [{ $ref: '#/definitions/Filters' }, { type: 'array', items: { type: 'number' } }],
    ].forEach((anyOf) => {
      expect(getSchemaInput({ anyOf }, VIEW_DEFINITIONS)).toBeUndefined();
    });
  });

  test('offers untyped values only where they’re known to be strings, numbers or booleans', () => {
    mockGetRawConfigSchema.mockReturnValue({ definitions: VIEW_DEFINITIONS });

    expect(getSchemaFormOptions('CollectionFilter').map(({ key, kind }) => [key, kind])).toEqual([
      ['field', 'string'],
      ['value', 'values'],
    ]);
    expect(getSchemaFormOptions('CollectionFilter')[1].single).toBe(true);
    // The filters require `values`, so they’re only offered because it has an input
    expect(getSchemaFormOptions('RelationField').map(({ key, kind }) => [key, kind])).toEqual([
      ['filters', 'items'],
    ]);
  });
});

describe('getSchemaInput()', () => {
  test('tells a list of objects that get forms of their own', () => {
    const definitions = {
      ...DEFINITIONS,
      Size: {
        type: 'object',
        properties: { label: { type: 'string' }, width: { type: 'number' } },
        required: ['label', 'width'],
      },
    };

    expect(
      getSchemaInput({ type: 'array', items: { $ref: '#/definitions/Size' } }, definitions),
    ).toEqual({ kind: 'items', definition: 'Size', nameKey: 'label' });
    // No required property to name an item by
    expect(
      getSchemaInput({ type: 'array', items: { $ref: '#/definitions/Options' } }, definitions),
    ).toEqual({ kind: 'items', definition: 'Options' });
  });

  test('tells the input of a simple value', () => {
    expect(getSchemaInput({ type: 'string' }, DEFINITIONS)).toEqual({ kind: 'string' });
    expect(getSchemaInput({ type: 'boolean' }, DEFINITIONS)).toEqual({ kind: 'boolean' });
    expect(getSchemaInput({ type: 'number' }, DEFINITIONS)).toEqual({
      kind: 'number',
      integer: false,
    });
    expect(getSchemaInput({ type: 'integer' }, DEFINITIONS)).toEqual({
      kind: 'number',
      integer: true,
    });
  });

  test('tells a list of names that can have options', () => {
    const items = { anyOf: [{ $ref: '#/definitions/Mode' }, { $ref: '#/definitions/Options' }] };

    expect(getSchemaInput({ type: 'array', items }, DEFINITIONS)).toEqual({
      kind: 'properties',
      values: ['simple', 'preview'],
      definition: 'Options',
    });

    // The names can be put together from more than one list
    expect(
      getSchemaInput(
        {
          type: 'array',
          items: {
            anyOf: [
              { anyOf: [{ $ref: '#/definitions/Mode' }, { type: 'string', const: 'link' }] },
              { $ref: '#/definitions/Options' },
            ],
          },
        },
        DEFINITIONS,
      ),
    ).toEqual({
      kind: 'properties',
      values: ['simple', 'preview', 'link'],
      definition: 'Options',
    });

    // Fields can be listed as well if the object names a property
    expect(
      getSchemaInput(
        { type: 'array', items: { anyOf: [...items.anyOf, { $ref: '#/definitions/Property' }] } },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'properties', values: ['simple', 'preview'], definition: 'Property' });

    // Any text, an object not described by a definition, or a third kind of item
    [
      [{ type: 'string' }, { $ref: '#/definitions/Options' }],
      [{ $ref: '#/definitions/Mode' }, { type: 'object' }],
      [...items.anyOf, { type: 'boolean' }],
    ].forEach((anyOf) => {
      expect(getSchemaInput({ type: 'array', items: { anyOf } }, DEFINITIONS)).toBeUndefined();
    });
  });

  test('tells the values to choose from', () => {
    expect(getSchemaInput({ $ref: '#/definitions/Mode' }, DEFINITIONS)).toEqual({
      kind: 'select',
      values: ['simple', 'preview'],
    });
    expect(getSchemaInput({ const: 'one' }, DEFINITIONS)).toEqual({
      kind: 'select',
      values: ['one'],
    });
    expect(
      getSchemaInput(
        { anyOf: [{ const: '' }, { $ref: '#/definitions/Mode' }, { const: 'simple' }] },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'select', values: ['simple', 'preview'] });
  });

  test('tells an object with a definition of its own', () => {
    expect(getSchemaInput({ $ref: '#/definitions/Options' }, DEFINITIONS)).toEqual({
      kind: 'object',
      definition: 'Options',
    });
  });

  test('tells a choice of values or an object', () => {
    // Like the `i18n` option of a collection
    expect(
      getSchemaInput(
        { anyOf: [{ type: 'boolean' }, { $ref: '#/definitions/Options' }] },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'choice', values: ['true', 'false'], definition: 'Options' });
    // Like `stock_assets`, which is `false` or an object
    expect(
      getSchemaInput(
        { anyOf: [{ type: 'boolean', const: false }, { $ref: '#/definitions/Options' }] },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'choice', values: ['false'], definition: 'Options' });
    // Like `publish_mode`
    expect(
      getSchemaInput(
        {
          anyOf: [
            { type: 'string', const: '' },
            { $ref: '#/definitions/Mode' },
            { $ref: '#/definitions/Options' },
          ],
        },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'choice', values: ['simple', 'preview'], definition: 'Options' });
  });

  test('tells a choice that takes any text', () => {
    // A template or an object, like the `slug` option of a collection
    expect(
      getSchemaInput(
        { anyOf: [{ type: 'string' }, { $ref: '#/definitions/Options' }] },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'choice', values: [], text: true, definition: 'Options' });
    // Text or a boolean, like the `pattern` option of a view filter
    expect(
      getSchemaInput({ anyOf: [{ type: 'string' }, { type: 'boolean' }] }, DEFINITIONS),
    ).toEqual({ kind: 'choice', values: ['true', 'false'], text: true });
    // Text of more than one form, like the `pattern` option of a collection filter
    expect(
      getSchemaInput(
        { anyOf: [{ type: 'string' }, { type: 'string', format: 'regex' }] },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'string' });
  });

  test('tells a choice that takes a list of strings', () => {
    // A boolean or a list, like the `required` option of a field
    expect(
      getSchemaInput(
        { anyOf: [{ type: 'boolean' }, { type: 'array', items: { type: 'string' } }] },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'choice', values: ['true', 'false'], list: true });
    // Text or a list, like the `default` option of a File field
    expect(
      getSchemaInput(
        { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'choice', values: [], text: true, list: true });
  });

  test('leaves out a choice it can’t offer', () => {
    // A list as well
    expect(
      getSchemaInput(
        { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'number' } }] },
        DEFINITIONS,
      ),
    ).toBeUndefined();
    // More than one object, or only one
    expect(
      getSchemaInput(
        { anyOf: [{ $ref: '#/definitions/Options' }, { $ref: '#/definitions/Options' }] },
        DEFINITIONS,
      ),
    ).toBeUndefined();
    expect(
      getSchemaInput({ anyOf: [{ $ref: '#/definitions/Options' }] }, DEFINITIONS),
    ).toBeUndefined();
  });

  test('tells a list of names or objects, like the columns of a table', () => {
    const definitions = {
      Path: { type: 'string' },
      Column: {
        type: 'object',
        properties: { field: { $ref: '#/definitions/Path' }, label: { type: 'string' } },
        required: ['field'],
      },
    };

    const column = { $ref: '#/definitions/Column' };
    const expected = { kind: 'items', definition: 'Column', nameKey: 'field', text: true };

    expect(
      getSchemaInput(
        { type: 'array', items: { anyOf: [{ type: 'string' }, column] } },
        definitions,
      ),
    ).toEqual(expected);
    // The string can be a definition of its own
    expect(
      getSchemaInput(
        { type: 'array', items: { anyOf: [{ $ref: '#/definitions/Path' }, column] } },
        definitions,
      ),
    ).toEqual(expected);
  });

  test('offers no input for a list whose items couldn’t be completed', () => {
    /**
     * Get the schema of a list.
     * @param {Record<string, any>} items Schema of the items.
     * @returns {Record<string, any>} Schema.
     */
    const list = (items) => ({ type: 'array', items });
    /**
     * Get a reference to a definition.
     * @param {string} name Definition name.
     * @returns {Record<string, any>} Reference.
     */
    const ref = (name) => ({ $ref: `#/definitions/${name}` });

    const definitions = {
      // A required property without an input
      Filter: {
        type: 'object',
        properties: { field: { type: 'string' }, values: { type: 'array', items: {} } },
        required: ['field', 'values'],
      },
      // Requires a list of itself
      Loop: {
        type: 'object',
        properties: { name: { type: 'string' }, loop: list(ref('Loop')) },
        required: ['loop'],
      },
      // A string can’t stand for a required number
      Pair: {
        type: 'object',
        properties: { a: { type: 'string' }, b: { type: 'number' } },
        required: ['a', 'b'],
      },
      // Nor for none
      Flag: { type: 'object', properties: { a: { type: 'boolean' } } },
      CollectionFile: { type: 'object', properties: { name: { type: 'string' } } },
      AiProviderConfig: { type: 'object', properties: { vendor: { type: 'string' } } },
      Other: { type: 'object', properties: {} },
    };

    [
      list(ref('Filter')),
      list(ref('Loop')),
      list({ anyOf: [{ type: 'string' }, ref('Pair')] }),
      list({ anyOf: [{ type: 'string' }, ref('Flag')] }),
      list({ anyOf: [ref('Pair'), ref('Flag')] }),
      list(ref('CollectionFile')),
      list(ref('AiProviderConfig')),
      { type: 'array', items: [ref('Other')] },
      { type: 'array' },
    ].forEach((schema) => {
      expect(getSchemaInput(schema, definitions)).toBeUndefined();
    });
  });

  test('tells a list of strings', () => {
    expect(getSchemaInput({ type: 'array', items: { type: 'string' } }, DEFINITIONS)).toEqual({
      kind: 'strings',
    });
    expect(
      getSchemaInput({ type: 'array', items: { $ref: '#/definitions/Value' } }, DEFINITIONS),
    ).toEqual({ kind: 'strings' });
    // A list of values or of objects, like the options of a Select field
    expect(
      getSchemaInput(
        {
          anyOf: [
            { type: 'array', items: { $ref: '#/definitions/Value' } },
            { type: 'array', items: { $ref: '#/definitions/Choice' } },
          ],
        },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'strings' });
  });

  test('leaves out companion files, which have an editor of their own', () => {
    const items = { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] };

    expect(
      getSchemaInput(
        { type: 'array', items: { $ref: '#/definitions/CompanionFile' } },
        { CompanionFile: items },
      ),
    ).toBeUndefined();
  });

  test('leaves out a list the editor doesn’t handle', () => {
    expect(
      getSchemaInput({ type: 'array', items: { type: 'number' } }, DEFINITIONS),
    ).toBeUndefined();
    expect(getSchemaInput({ type: 'array' }, DEFINITIONS)).toBeUndefined();
    // A tuple
    expect(
      getSchemaInput(
        { type: 'array', items: [{ type: 'string' }, { type: 'string' }] },
        DEFINITIONS,
      ),
    ).toBeUndefined();
    expect(
      getSchemaInput(
        { anyOf: [{ type: 'array', items: { $ref: '#/definitions/Choice' } }] },
        DEFINITIONS,
      ),
    ).toBeUndefined();
  });

  test('leaves out a value the editor doesn’t handle', () => {
    expect(getSchemaInput({ $ref: '#/definitions/Missing' }, DEFINITIONS)).toBeUndefined();
    expect(getSchemaInput({ $ref: '#/definitions/Numbers' }, DEFINITIONS)).toBeUndefined();
    expect(getSchemaInput({ const: true }, DEFINITIONS)).toBeUndefined();
    // An object without a definition of its own
    expect(getSchemaInput({ type: 'object', properties: {} }, DEFINITIONS)).toBeUndefined();
    expect(getSchemaInput({ type: ['string', 'number'] }, DEFINITIONS)).toBeUndefined();
    expect(getSchemaInput({ type: ['string', 'boolean', 'null'] }, DEFINITIONS)).toBeUndefined();
  });

  test('tells a choice of a boolean and constant strings, as a choice to keep booleans', () => {
    // Like the `collapsed` option of an Object field
    expect(
      getSchemaInput({ anyOf: [{ type: 'boolean' }, { type: 'string', const: 'auto' }] }, {}),
    ).toEqual({ kind: 'choice', values: ['true', 'false', 'auto'] });

    // Like the field `i18n` option of some field types, which is a choice within a choice
    const definitions = {
      Strategy: {
        anyOf: [
          { type: 'boolean' },
          { type: 'string', const: 'duplicate' },
          { type: 'string', const: 'none' },
        ],
      },
    };

    expect(getSchemaInput({ $ref: '#/definitions/Strategy' }, definitions)).toEqual({
      kind: 'choice',
      values: ['true', 'false', 'duplicate', 'none'],
    });
    expect(
      getSchemaInput(
        {
          anyOf: [
            { $ref: '#/definitions/Strategy' },
            { type: 'string', const: 'duplicate_if_empty' },
          ],
        },
        definitions,
      ),
    ).toEqual({
      kind: 'choice',
      values: ['true', 'false', 'duplicate', 'none', 'duplicate_if_empty'],
    });
    // Strings only stay a plain list
    expect(
      getSchemaInput(
        {
          anyOf: [
            { type: 'string', const: 'a' },
            { type: 'string', const: 'b' },
          ],
        },
        {},
      ),
    ).toEqual({ kind: 'select', values: ['a', 'b'] });
  });

  test('tells a string or a boolean', () => {
    // Like the `date_format` option of a DateTime field
    expect(getSchemaInput({ type: ['string', 'boolean'] }, {})).toEqual({
      kind: 'choice',
      values: ['true', 'false'],
      text: true,
    });
    expect(getSchemaInput({ type: ['boolean', 'string'] }, {})).toEqual({
      kind: 'choice',
      values: ['true', 'false'],
      text: true,
    });
  });

  test('tells a pair of numbers', () => {
    const pair = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };

    // Like the `center` option of a Map field
    expect(getSchemaInput(pair, {})).toEqual({ kind: 'pair' });
    // Like the `length` option of an SEO property
    expect(getSchemaInput({ anyOf: [{ type: 'boolean', const: false }, pair] }, {})).toEqual({
      kind: 'choice',
      values: ['false'],
      pair: true,
    });

    // Not a pair
    [
      { ...pair, maxItems: 3 },
      { ...pair, minItems: undefined },
      { ...pair, items: { type: 'string' } },
      { ...pair, items: [{ type: 'number' }, { type: 'number' }] },
    ].forEach((schema) => {
      expect(getSchemaInput(schema, {})?.kind).not.toBe('pair');
    });
  });

  test('tells a number or a constant string', () => {
    // Like the `step` option of a DateTime field
    expect(
      getSchemaInput({ anyOf: [{ type: 'number' }, { type: 'string', const: 'any' }] }, {}),
    ).toEqual({ kind: 'choice', values: ['any'], number: true, integer: false });
    expect(
      getSchemaInput({ anyOf: [{ type: 'integer' }, { type: 'string', const: 'any' }] }, {}),
    ).toEqual({ kind: 'choice', values: ['any'], number: true, integer: true });

    // A number along with any text, or with nothing to choose, can’t be told apart
    expect(getSchemaInput({ anyOf: [{ type: 'number' }, { type: 'string' }] }, {})).toBeUndefined();
    expect(getSchemaInput({ anyOf: [{ type: 'number' }, { type: 'number' }] }, {})).toBeUndefined();
    expect(
      getSchemaInput({ anyOf: [{ type: 'number', const: 1 }, { type: 'boolean' }] }, {}),
    ).toBeUndefined();
  });

  test('keeps the other kinds of values of a choice within a choice', () => {
    const definitions = {
      Inner: {
        anyOf: [
          { type: 'boolean' },
          { type: 'string' },
          { type: 'array', items: { type: 'string' } },
          {
            type: 'array',
            items: { type: 'number' },
            minItems: 2,
            maxItems: 2,
          },
        ],
      },
      Numbered: { anyOf: [{ type: 'integer' }, { type: 'string', const: 'any' }] },
    };

    expect(
      getSchemaInput(
        { anyOf: [{ $ref: '#/definitions/Inner' }, { type: 'string', const: 'x' }] },
        definitions,
      ),
    ).toEqual({
      kind: 'choice',
      values: ['true', 'false', 'x'],
      text: true,
      list: true,
      pair: true,
    });
    expect(
      getSchemaInput(
        { anyOf: [{ $ref: '#/definitions/Numbered' }, { type: 'string', const: 'x' }] },
        definitions,
      ),
    ).toEqual({ kind: 'choice', values: ['any', 'x'], number: true, integer: true });
  });
});

describe('getSchemaInput() of a list taking strings for two properties', () => {
  const definitions = {
    Option: {
      type: 'object',
      properties: { label: { type: 'string' }, value: { type: 'string' } },
      required: ['label', 'value'],
    },
    Mixed: {
      type: 'object',
      properties: { label: { type: 'string' }, value: { type: ['string', 'null'] } },
      required: ['label', 'value'],
    },
    Count: {
      type: 'object',
      properties: { label: { type: 'string' }, count: { type: 'number' } },
      required: ['label', 'count'],
    },
  };

  /**
   * Get the input of a list of strings or objects of the given definition.
   * @param {string} name Definition name.
   * @returns {any} Input.
   */
  const getListInput = (name) =>
    getSchemaInput(
      {
        type: 'array',
        items: { anyOf: [{ type: 'string' }, { $ref: `#/definitions/${name}` }] },
      },
      definitions,
    );

  test('lets a string stand for both', () => {
    expect(getListInput('Option')).toEqual({
      kind: 'items',
      definition: 'Option',
      nameKey: 'label',
      text: true,
      stringKeys: ['label', 'value'],
    });
  });

  test('leaves out a list whose objects require more than strings', () => {
    expect(getListInput('Mixed')).toBeUndefined();
    expect(getListInput('Count')).toBeUndefined();
  });
});
