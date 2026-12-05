import { describe, expect, test, vi } from 'vitest';

import { checkConfig } from './check';

const { mockValidateConfigSchema, mockParseCmsConfig } = vi.hoisted(() => ({
  mockValidateConfigSchema: vi.fn(),
  mockParseCmsConfig: vi.fn(),
}));

vi.mock('$lib/services/config/schema', () => ({
  getConfigSchemas: vi.fn(() => 'schemas'),
  validateConfigSchema: mockValidateConfigSchema,
}));
vi.mock('$lib/services/config/parser', () => ({ parseCmsConfig: mockParseCmsConfig }));

describe('checkConfig()', () => {
  test('checks the configuration as written, then parses a cleaned copy', () => {
    /** @type {any} */
    const rawConfig = {
      collections: [
        { name: 'posts', folder: 'content/posts', files: null, summary: '{{ title }}' },
        null,
      ],
    };

    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });
    /** @type {any[]} */
    const seenBySchema = [];
    /** @type {any[]} */
    const seenByParser = [];

    mockValidateConfigSchema.mockImplementation(({ config }) => {
      seenBySchema.push(structuredClone(config));
    });
    mockParseCmsConfig.mockImplementation((config) => {
      seenByParser.push(structuredClone(config));
    });

    const config = checkConfig(rawConfig, collectors, { partial: true });

    // The schema sees the empty values, to report them
    expect(seenBySchema).toEqual([rawConfig]);
    expect(mockValidateConfigSchema).toHaveBeenCalledWith(
      expect.objectContaining({ schemas: 'schemas', collectors, partial: true }),
    );
    // The parser sees them removed, and the template tags in their canonical form
    expect(seenByParser).toEqual([
      { collections: [{ name: 'posts', folder: 'content/posts', summary: '{{title}}' }] },
    ]);
    expect(mockParseCmsConfig).toHaveBeenCalledWith(config, collectors, { partial: true });
    expect(config).toEqual(seenByParser[0]);
    // The user’s object is left as it is
    expect(rawConfig.collections).toHaveLength(2);
    expect(rawConfig.collections[0].summary).toBe('{{ title }}');
  });

  test('checks a whole configuration by default', () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    checkConfig(/** @type {any} */ ({}), collectors);
    expect(mockValidateConfigSchema).toHaveBeenCalledWith(
      expect.objectContaining({ partial: false }),
    );
    expect(mockParseCmsConfig).toHaveBeenCalledWith({}, collectors, { partial: false });
  });
});
