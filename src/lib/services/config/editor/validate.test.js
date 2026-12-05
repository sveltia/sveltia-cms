import { describe, expect, test, vi } from 'vitest';

import { validateConfig } from './validate';

const { mockValidateConfigSchema, mockParseCmsConfig } = vi.hoisted(() => ({
  mockValidateConfigSchema: vi.fn(),
  mockParseCmsConfig: vi.fn(),
}));

vi.mock('$lib/services/config/schema', () => ({
  getConfigSchemas: vi.fn(() => 'schemas'),
  validateConfigSchema: mockValidateConfigSchema,
}));
vi.mock('$lib/services/config/parser', () => ({ parseCmsConfig: mockParseCmsConfig }));

describe('validateConfig()', () => {
  test('collects the messages of the schema and the parser without changing the config', () => {
    const config = { slug: { encoding: 'unicode' }, collections: [{ summary: '{{ title }}' }] };

    mockValidateConfigSchema.mockImplementation(({ collectors }) => {
      collectors.warnings.add('Unknown option');
    });
    mockParseCmsConfig.mockImplementation((parsed, collectors) => {
      // The templates are normalized in a copy
      expect(parsed.collections[0].summary).toBe('{{title}}');
      parsed.collections[0].summary = 'changed';
      collectors.errors.add('Invalid option');
    });

    expect(validateConfig(config)).toEqual({
      errors: ['Invalid option'],
      warnings: ['Unknown option'],
    });
    expect(mockValidateConfigSchema).toHaveBeenCalledWith(
      expect.objectContaining({ schemas: 'schemas' }),
    );
    expect(config.collections[0].summary).toBe('{{ title }}');
  });

  test('reports an unexpected failure as an error', () => {
    mockValidateConfigSchema.mockImplementation(() => {});
    mockParseCmsConfig.mockImplementation(() => {
      throw new Error('Boom');
    });

    expect(validateConfig({})).toEqual({ errors: ['Boom'], warnings: [] });
  });
});
