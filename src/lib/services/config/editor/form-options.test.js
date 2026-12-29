import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getSchemaFormOptions, hasSchemaFormOptions } from './form-options';

const { mockGetRawConfigSchema } = vi.hoisted(() => ({ mockGetRawConfigSchema: vi.fn() }));

vi.mock('$lib/services/config/schema/loader', () => ({
  getRawConfigSchema: mockGetRawConfigSchema,
}));

const DEFINITIONS = {
  Mode: { type: 'string', enum: ['simple', 'preview'] },
  Options: { type: 'object', properties: { a: { type: 'string' } } },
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
      // Has no input
      raw: { type: 'object' },
    },
    required: ['name', 'mode'],
  },
};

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
      { key: 'either', required: false, kind: 'choice', values: ['true', 'false'], text: true },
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
        Loop: { type: 'object', properties: { next: { $ref: '#/definitions/Back' } } },
        Back: { type: 'object', properties: { previous: { $ref: '#/definitions/Loop' } } },
        Self: { type: 'object', properties: { inner: { $ref: '#/definitions/Self' } } },
      },
    });
  });

  test('tells if the form of an object would show anything, however deep', () => {
    expect(hasSchemaFormOptions('Leaf')).toBe(true);
    expect(hasSchemaFormOptions('Outer')).toBe(true);
    expect(hasSchemaFormOptions('Empty')).toBe(false);
    // Found once
    expect(hasSchemaFormOptions('Outer')).toBe(true);
  });

  test('leaves out objects that are the forms it’s in', () => {
    expect(hasSchemaFormOptions('Self')).toBe(false);
    expect(hasSchemaFormOptions('Loop')).toBe(false);
    expect(hasSchemaFormOptions('Outer', ['Inner'])).toBe(false);
    expect(hasSchemaFormOptions('Outer', ['Leaf'])).toBe(false);
    // The result depends on the forms it’s in
    expect(hasSchemaFormOptions('Outer')).toBe(true);
  });
});
