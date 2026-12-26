import { beforeEach, describe, expect, test, vi } from 'vitest';

import { findMemberDefinition, getDefinitionName, getSchemaDefinitions } from './schema';

const { mockGetRawConfigSchema } = vi.hoisted(() => ({ mockGetRawConfigSchema: vi.fn() }));

vi.mock('$lib/services/config/schema/loader', () => ({
  getRawConfigSchema: mockGetRawConfigSchema,
}));

/**
 * Create a definition with a constant `kind` property.
 * @param {string} kind Value.
 * @returns {Record<string, any>} Definition.
 */
const definition = (kind) => ({ type: 'object', properties: { kind: { const: kind } } });

const DEFINITIONS = {
  Group: { anyOf: [{ $ref: '#/definitions/SubGroup' }, { $ref: '#/definitions/C' }, {}] },
  SubGroup: { anyOf: [{ $ref: '#/definitions/A' }, { $ref: '#/definitions/B' }] },
  A: definition('a'),
  B: definition('b'),
  C: definition('c'),
  Single: definition('single'),
  Deep1: { anyOf: [{ $ref: '#/definitions/Deep2' }] },
  Deep2: { anyOf: [{ $ref: '#/definitions/Deep3' }] },
  Deep3: { anyOf: [{ $ref: '#/definitions/Deep4' }] },
  Deep4: { anyOf: [{ $ref: '#/definitions/D' }] },
  D: definition('d'),
  Loop: { anyOf: [{ $ref: '#/definitions/Loop' }] },
};

beforeEach(() => {
  mockGetRawConfigSchema.mockReturnValue({ definitions: DEFINITIONS });
});

describe('getSchemaDefinitions()', () => {
  test('returns the definitions, or an empty object without the schema', () => {
    expect(getSchemaDefinitions()).toEqual(DEFINITIONS);
    expect(getSchemaDefinitions()).toBe(getSchemaDefinitions());
    mockGetRawConfigSchema.mockReturnValue(undefined);
    expect(getSchemaDefinitions()).toEqual({});
    mockGetRawConfigSchema.mockReturnValue({});
    expect(getSchemaDefinitions()).toEqual({});
  });
});

describe('getSchemaDefinitions() with objects described inline', () => {
  const imagekit = {
    anyOf: [
      { type: 'boolean', const: false },
      {
        type: 'object',
        properties: { url_endpoint: { type: 'string' }, config: { type: 'object' } },
      },
    ],
  };

  const raw = {
    MediaLibraries: { type: 'object', properties: { imagekit } },
    // A real definition with the name that would be given, and two branches of one property
    'Field~keys': { type: 'object', properties: {} },
    Field: {
      type: 'object',
      properties: {
        keys: {
          type: 'object',
          properties: { code: { type: 'string' } },
          required: ['code'],
        },
        options: {
          type: 'array',
          items: {
            anyOf: [
              { type: 'string' },
              { type: 'object', properties: { value: { type: 'string' } } },
              {
                type: 'object',
                properties: { inner: { type: 'object', properties: { a: {} } } },
              },
            ],
          },
        },
        tuple: { type: 'array', items: [{ type: 'object', properties: { a: {} } }] },
        legacy: { $ref: '#/definitions/Legacy' },
        anything: true,
      },
    },
    // The variants of a definition itself are left as they are
    Legacy: { anyOf: [{ type: 'object', properties: { name: {} } }] },
  };

  const schema = { definitions: raw };

  beforeEach(() => {
    mockGetRawConfigSchema.mockReturnValue(schema);
  });

  test('gives each a definition of its own, referred to instead', () => {
    const definitions = getSchemaDefinitions();

    expect(definitions.MediaLibraries.properties.imagekit.anyOf).toEqual([
      { type: 'boolean', const: false },
      { $ref: '#/definitions/MediaLibraries~imagekit' },
    ]);
    expect(definitions['MediaLibraries~imagekit']).toEqual(imagekit.anyOf[1]);
  });

  test('gives names of their own, which don’t clash', () => {
    const definitions = getSchemaDefinitions();

    expect(definitions.Field.properties.keys).toEqual({ $ref: '#/definitions/Field~keys~2' });
    expect(definitions['Field~keys']).toEqual(raw['Field~keys']);
    expect(definitions['Field~keys~2'].required).toEqual(['code']);
    expect(definitions.Field.properties.options.items.anyOf).toEqual([
      { type: 'string' },
      { $ref: '#/definitions/Field~options' },
      { $ref: '#/definitions/Field~options~2' },
    ]);
    expect(definitions['Field~options~2'].properties.inner).toEqual({
      $ref: '#/definitions/Field~options~2~inner',
    });
    expect(definitions.Field.properties.tuple.items).toEqual([
      { $ref: '#/definitions/Field~tuple' },
    ]);
    expect(definitions.Legacy).toBe(raw.Legacy);
  });

  test('leaves the schema as it is, and does it once', () => {
    const copy = structuredClone(raw);
    const definitions = getSchemaDefinitions();

    expect(raw).toEqual(copy);
    expect(getSchemaDefinitions()).toBe(definitions);
  });
});

describe('getDefinitionName()', () => {
  test('strips the definitions path from a reference', () => {
    expect(getDefinitionName('#/definitions/StringField')).toBe('StringField');
  });
});

describe('findMemberDefinition()', () => {
  test('finds a member of a group, following nested groups', () => {
    expect(findMemberDefinition(['Group'], 'kind', 'a')).toBe('A');
    expect(findMemberDefinition(['Group'], 'kind', 'b')).toBe('B');
    expect(findMemberDefinition(['Group'], 'kind', 'c')).toBe('C');
    expect(findMemberDefinition(['Group'], 'kind', 'x')).toBeUndefined();
  });

  test('takes a definition without `anyOf` as its own member', () => {
    expect(findMemberDefinition(['Group', 'Single'], 'kind', 'single')).toBe('Single');
    expect(findMemberDefinition(['Missing'], 'kind', 'single')).toBeUndefined();
  });

  test('follows nested groups three levels deep, which stops a group that refers to itself', () => {
    expect(findMemberDefinition(['Deep2'], 'kind', 'd')).toBe('D');
    expect(findMemberDefinition(['Deep1'], 'kind', 'd')).toBeUndefined();
    expect(findMemberDefinition(['Loop'], 'kind', 'd')).toBeUndefined();
  });

  test('finds nothing without the schema', () => {
    mockGetRawConfigSchema.mockReturnValue(undefined);
    expect(findMemberDefinition(['Group'], 'kind', 'a')).toBeUndefined();
  });
});
