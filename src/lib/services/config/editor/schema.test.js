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
    expect(getSchemaDefinitions()).toBe(DEFINITIONS);
    mockGetRawConfigSchema.mockReturnValue(undefined);
    expect(getSchemaDefinitions()).toEqual({});
    mockGetRawConfigSchema.mockReturnValue({});
    expect(getSchemaDefinitions()).toEqual({});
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
