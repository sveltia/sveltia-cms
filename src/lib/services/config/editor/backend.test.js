import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getBackendDefinition } from './backend';

const { mockGetRawConfigSchema } = vi.hoisted(() => ({ mockGetRawConfigSchema: vi.fn() }));

vi.mock('$lib/services/config/schema/loader', () => ({
  getRawConfigSchema: mockGetRawConfigSchema,
}));

/**
 * Create a backend definition.
 * @param {string} name Backend name.
 * @returns {Record<string, any>} Definition.
 */
const backend = (name) => ({
  type: 'object',
  properties: { name: { type: 'string', const: name }, repo: { type: 'string' } },
});

const DEFINITIONS = {
  Backend: {
    anyOf: [{ $ref: '#/definitions/GitBackend' }, { $ref: '#/definitions/TestBackend' }, {}],
  },
  GitBackend: {
    anyOf: [{ $ref: '#/definitions/GitHubBackend' }, { $ref: '#/definitions/GitLabBackend' }],
  },
  GitHubBackend: backend('github'),
  GitLabBackend: backend('gitlab'),
  TestBackend: backend('test-repo'),
};

describe('getBackendDefinition()', () => {
  beforeEach(() => {
    mockGetRawConfigSchema.mockReturnValue({ definitions: DEFINITIONS });
  });

  test('finds the definition of the backend by its name', () => {
    expect(getBackendDefinition({ backend: { name: 'github', repo: 'a/b' } })).toBe(
      'GitHubBackend',
    );
    expect(getBackendDefinition({ backend: { name: 'gitlab' } })).toBe('GitLabBackend');
    expect(getBackendDefinition({ backend: { name: 'test-repo' } })).toBe('TestBackend');
  });

  test('finds nothing for a missing or unknown backend', () => {
    expect(getBackendDefinition({})).toBeUndefined();
    expect(getBackendDefinition({ backend: 'github' })).toBeUndefined();
    expect(getBackendDefinition({ backend: {} })).toBeUndefined();
    expect(getBackendDefinition({ backend: { name: 'bitbucket' } })).toBeUndefined();
  });

  test('finds nothing without the schema, or with a list that refers to itself', () => {
    mockGetRawConfigSchema.mockReturnValue(undefined);
    expect(getBackendDefinition({ backend: { name: 'github' } })).toBeUndefined();

    mockGetRawConfigSchema.mockReturnValue({
      definitions: { Backend: { anyOf: [{ $ref: '#/definitions/Backend' }] } },
    });
    expect(getBackendDefinition({ backend: { name: 'github' } })).toBeUndefined();
  });
});
