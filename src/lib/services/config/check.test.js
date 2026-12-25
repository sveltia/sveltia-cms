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

  test('expands the Image fields with the `fields` option for the parser', () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    const rawConfig = /** @type {any} */ ({
      singletons: [{ name: 'home', fields: [{ name: 'hero', widget: 'image', fields: ['src'] }] }],
    });

    const config = /** @type {any} */ (checkConfig(rawConfig, collectors));

    expect(config.singletons[0].fields[0].widget).toBe('object');
    expect(rawConfig.singletons[0].fields[0].widget).toBe('image');
  });

  test('replaces the fieldset includes before the Image fields are expanded', () => {
    /** @type {any} */
    const rawConfig = {
      fieldsets: { media: [null, { name: 'cover', widget: 'image', fields: ['alt'] }] },
      singletons: [{ name: 'home', fields: [{ include: 'media' }, { include: 'nope' }] }],
    };

    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });
    const config = /** @type {any} */ (checkConfig(rawConfig, collectors));

    expect(config).not.toHaveProperty('fieldsets');
    expect(config.singletons[0].fields).toHaveLength(1);
    expect(config.singletons[0].fields[0]).toMatchObject({ name: 'cover', widget: 'object' });
    expect(collectors.errors.size).toBe(1);
    expect(rawConfig.fieldsets.media[1].widget).toBe('image');

    // The fieldsets may be in the private configuration file
    collectors.errors.clear();
    checkConfig(rawConfig, collectors, { partial: true });
    expect(collectors.errors.size).toBe(0);
  });

  test('expands an SEO field, then its image', () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    /** @type {any} */
    const rawConfig = {
      fieldsets: {
        meta: [
          {
            name: 'seo',
            widget: 'seo',
            fields: ['title', { name: 'image', fields: ['src', 'alt'] }],
          },
        ],
      },
      singletons: [{ name: 'home', fields: [{ include: 'meta' }] }],
    };

    const [seo] = /** @type {any} */ (checkConfig(rawConfig, collectors)).singletons[0].fields;

    expect(seo.widget).toBe('object');
    expect(seo.fields[1]).toMatchObject({
      widget: 'object',
      _seoProperty: 'image',
      // None of the properties is saved without an image
      fields: [
        { name: 'src', required: false, _omitEmpty: true },
        { name: 'alt', required: false, _omitEmpty: true },
      ],
    });
  });

  test('moves the fields of the field groups once the fieldsets and SEO fields are expanded', () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    /** @type {any} */
    const rawConfig = {
      fieldsets: { dates: [{ name: 'date' }, { name: 'updated' }] },
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          field_groups: [
            { name: 'content', fields: [{ name: 'title' }] },
            {
              name: 'meta',
              readonly: true,
              fields: [{ include: 'dates' }, { name: 'seo', widget: 'seo', fields: ['title'] }],
            },
          ],
        },
      ],
    };

    const [posts] = /** @type {any} */ (checkConfig(rawConfig, collectors)).collections;

    expect(posts).not.toHaveProperty('field_groups');
    expect(posts.fields.map((/** @type {any} */ { name }) => name)).toEqual([
      'title',
      'date',
      'updated',
      'seo',
    ]);
    // The fields included from a fieldset, and the expanded SEO field, belong to the group
    expect(posts.fields.slice(1)).toEqual([
      expect.objectContaining({ readonly: true, _fieldGroup: 'meta' }),
      expect.objectContaining({ readonly: true, _fieldGroup: 'meta' }),
      expect.objectContaining({ widget: 'object', readonly: true, _fieldGroup: 'meta' }),
    ]);
    expect(posts._fieldGroups.map((/** @type {any} */ { name }) => name)).toEqual([
      'content',
      'meta',
    ]);
    expect(collectors.errors.size).toBe(0);
    // The user’s object is left as it is
    expect(rawConfig.collections[0].field_groups).toHaveLength(2);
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

describe('checkConfig() with nested field groups', () => {
  test('keeps the group properties of expanded SEO and Image fields', () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    const config = /** @type {any} */ (
      checkConfig(
        /** @type {any} */ ({
          collections: [
            {
              name: 'posts',
              folder: 'posts',
              fields: [
                {
                  name: 'o',
                  widget: 'object',
                  field_groups: [
                    {
                      name: 'meta',
                      hidden: true,
                      readonly: true,
                      fields: [
                        { name: 'seo', widget: 'seo' },
                        { name: 'img', widget: 'image', fields: ['src', 'alt'] },
                        { name: 'imgs', widget: 'image', multiple: true, fields: ['src'] },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
        collectors,
      )
    );

    const props = { readonly: true, _fieldGroup: 'meta', _fieldGroupHidden: true };

    expect(config.collections[0].fields[0].fields).toEqual([
      expect.objectContaining({ widget: 'object', ...props }),
      expect.objectContaining({ widget: 'object', ...props }),
      expect.objectContaining({ widget: 'list', ...props }),
    ]);
  });
});
