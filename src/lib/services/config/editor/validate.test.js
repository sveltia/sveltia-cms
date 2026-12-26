import { beforeEach, describe, expect, test, vi } from 'vitest';

import { validateConfig } from './validate';

const { mockValidateConfigSchema, mockParseCmsConfig, mockGetConfigSchemas } = vi.hoisted(() => ({
  mockGetConfigSchemas: vi.fn(),
  mockValidateConfigSchema: vi.fn(),
  mockParseCmsConfig: vi.fn(),
}));

vi.mock('$lib/services/config/schema', () => ({
  getConfigSchemas: mockGetConfigSchemas,
  validateConfigSchema: mockValidateConfigSchema,
}));
vi.mock('@sveltia/i18n', async (importOriginal) => ({
  ...(await importOriginal()),
  _: vi.fn((key) => key),
}));
vi.mock('$lib/services/config/parser', () => ({ parseCmsConfig: mockParseCmsConfig }));

describe('validateConfig()', () => {
  beforeEach(() => {
    mockGetConfigSchemas.mockReturnValue('schemas');
    mockParseCmsConfig.mockReset();
    mockValidateConfigSchema.mockReset();
  });

  test('collects the messages of the schema and the parser without changing the config', async () => {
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

    expect(await validateConfig(config)).toEqual({
      errors: ['Invalid option'],
      warnings: ['Unknown option'],
    });
    expect(mockValidateConfigSchema).toHaveBeenCalledWith(
      expect.objectContaining({ schemas: 'schemas' }),
    );
    expect(config.collections[0].summary).toBe('{{ title }}');
  });

  test('reports an unexpected failure as an error', async () => {
    mockValidateConfigSchema.mockImplementation(() => {});
    mockParseCmsConfig.mockImplementation(() => {
      throw new Error('Boom');
    });

    expect(await validateConfig({})).toEqual({ errors: ['Boom'], warnings: [] });
  });

  test('counts a configuration the schema couldn’t check as invalid', async () => {
    mockValidateConfigSchema.mockReturnValue('failed');

    expect(await validateConfig({})).toEqual({
      errors: ['config.error.unexpected'],
      warnings: [],
    });
  });

  test('doesn’t fail without a schema to check against', async () => {
    mockGetConfigSchemas.mockReturnValue(undefined);
    mockValidateConfigSchema.mockReturnValue('failed');

    expect(await validateConfig({})).toEqual({ errors: [], warnings: [] });
  });
});
