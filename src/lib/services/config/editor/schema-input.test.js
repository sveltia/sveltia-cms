import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getSchemaFormOptions, getSchemaInput, hasSchemaFormOptions } from './schema-input';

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
  Thing: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      label: { type: 'string' },
      count: { type: 'integer' },
      ratio: { type: 'number' },
      enabled: { type: 'boolean' },
      mode: { anyOf: [{ type: 'string', const: '' }, { $ref: '#/definitions/Mode' }] },
      options: { $ref: '#/definitions/Options' },
      name: { type: 'string' },
      either: { type: ['string', 'boolean'] },
    },
    required: ['name', 'mode'],
  },
};

describe('getSchemaInput()', () => {
  test('offers no input for a list of preview sizes, so the value is left as it is', () => {
    const items = { $ref: '#/definitions/Thing' };

    expect(getSchemaInput({ type: 'array', items }, DEFINITIONS)).toBeUndefined();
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

  test('takes the collections of a Relation field as a list of names', () => {
    expect(
      getSchemaInput(
        {
          type: 'array',
          minItems: 1,
          items: {
            anyOf: [{ type: 'string' }, { $ref: '#/definitions/RelationFieldCollection' }],
          },
        },
        DEFINITIONS,
      ),
    ).toEqual({ kind: 'strings' });
    expect(
      getSchemaInput(
        { type: 'array', items: { anyOf: [{ type: 'string' }, { $ref: '#/definitions/Other' }] } },
        DEFINITIONS,
      ),
    ).toBeUndefined();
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
    expect(getSchemaInput({ type: ['string', 'boolean'] }, DEFINITIONS)).toBeUndefined();
  });
});

describe('getSchemaFormOptions()', () => {
  beforeEach(() => {
    mockGetRawConfigSchema.mockReturnValue({ definitions: DEFINITIONS });
  });

  test('lists the options with an input, the name and label first, and which are required', () => {
    expect(getSchemaFormOptions('Thing', { exclude: ['title'] })).toEqual([
      { key: 'name', required: true, kind: 'string' },
      { key: 'label', required: false, kind: 'string' },
      { key: 'count', required: false, kind: 'number', integer: true },
      { key: 'ratio', required: false, kind: 'number', integer: false },
      { key: 'enabled', required: false, kind: 'boolean' },
      { key: 'mode', required: true, kind: 'select', values: ['simple', 'preview'] },
      { key: 'options', required: false, kind: 'object', definition: 'Options' },
    ]);
    // A definition without a list of required options
    expect(getSchemaFormOptions('Options').every(({ required }) => !required)).toBe(true);
  });

  test('lists nothing for an unknown definition or without a schema', () => {
    expect(getSchemaFormOptions('Missing')).toEqual([]);

    mockGetRawConfigSchema.mockReturnValue(undefined);

    expect(getSchemaFormOptions('Thing')).toEqual([]);
  });

  test('finds the options once for each definition of a schema', () => {
    const options = getSchemaFormOptions('Thing');

    expect(getSchemaFormOptions('Thing')).toBe(options);
    expect(getSchemaFormOptions('Thing', { exclude: ['title'] })).toHaveLength(options.length - 1);
    expect(getSchemaFormOptions('Thing', { include: ['title'] }).map(({ key }) => key)).toEqual([
      'title',
    ]);

    // Another schema has options of its own
    mockGetRawConfigSchema.mockReturnValue({
      definitions: { Thing: { properties: { other: { type: 'string' } } } },
    });

    expect(getSchemaFormOptions('Thing')).toEqual([
      { key: 'other', required: false, kind: 'string' },
    ]);
  });
});

describe('hasSchemaFormOptions()', () => {
  beforeEach(() => {
    mockGetRawConfigSchema.mockReturnValue({
      definitions: {
        Outer: { properties: { inner: { $ref: '#/definitions/Inner' } } },
        Inner: { type: 'object', properties: { leaf: { $ref: '#/definitions/Leaf' } } },
        Leaf: { type: 'object', properties: { size: { type: 'number' } } },
        Empty: { type: 'object', properties: {} },
      },
    });
  });

  test('tells if the form of an object would show anything within the nesting limit', () => {
    expect(hasSchemaFormOptions('Leaf', 0)).toBe(true);
    expect(hasSchemaFormOptions('Inner', 0)).toBe(false);
    expect(hasSchemaFormOptions('Inner', 1)).toBe(true);
    expect(hasSchemaFormOptions('Outer', 1)).toBe(false);
    expect(hasSchemaFormOptions('Outer', 2)).toBe(true);
    expect(hasSchemaFormOptions('Empty', 2)).toBe(false);
    // Found once
    expect(hasSchemaFormOptions('Outer', 2)).toBe(true);
    expect(hasSchemaFormOptions('Empty', 2)).toBe(false);
  });
});
