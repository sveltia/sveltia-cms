import { describe, expect, test, vi } from 'vitest';

import { checkConfig } from './check';

const { mockValidateConfigSchema, mockParseCmsConfig, mockMessages } = vi.hoisted(() => ({
  mockValidateConfigSchema: vi.fn(),
  mockParseCmsConfig: vi.fn(),
  mockMessages: {
    lacksConfigMessages: vi.fn(() => false),
    loadConfigMessages: vi.fn(),
    replaceUntranslatedMessages: vi.fn(),
  },
}));

vi.mock('$lib/services/config/messages', () => mockMessages);
vi.mock('$lib/services/config/parser', () => ({ parseCmsConfig: mockParseCmsConfig }));

/**
 * Check a configuration, with a stand-in for the schema step.
 * @param {any} rawConfig Raw configuration.
 * @param {any} collectors Collectors.
 * @param {object} [options] Options.
 * @param {boolean} [options.partial] Whether the configuration is partial.
 * @returns {Promise<any>} Prepared configuration.
 */
const check = (rawConfig, collectors, options) =>
  checkConfig(rawConfig, collectors, { validateSchema: mockValidateConfigSchema, ...options });

describe('checkConfig()', () => {
  test('checks the configuration as written, then parses a cleaned copy', async () => {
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

    const config = await check(rawConfig, collectors, { partial: true });

    // The schema sees the empty values, to report them
    expect(seenBySchema).toEqual([rawConfig]);
    expect(mockValidateConfigSchema).toHaveBeenCalledWith({
      config: expect.any(Object),
      collectors,
      partial: true,
    });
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

  test('expands the Image fields with the `fields` option for the parser', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    const rawConfig = /** @type {any} */ ({
      singletons: [{ name: 'home', fields: [{ name: 'hero', widget: 'image', fields: ['src'] }] }],
    });

    const config = /** @type {any} */ (await check(rawConfig, collectors));

    expect(config.singletons[0].fields[0].widget).toBe('object');
    expect(rawConfig.singletons[0].fields[0].widget).toBe('image');
  });

  test('replaces the fieldset includes before the Image fields are expanded', async () => {
    /** @type {any} */
    const rawConfig = {
      fieldsets: { media: [null, { name: 'cover', widget: 'image', fields: ['alt'] }] },
      singletons: [{ name: 'home', fields: [{ include: 'media' }, { include: 'nope' }] }],
    };

    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });
    const config = /** @type {any} */ (await check(rawConfig, collectors));

    expect(config).not.toHaveProperty('fieldsets');
    expect(config.singletons[0].fields).toHaveLength(1);
    expect(config.singletons[0].fields[0]).toMatchObject({ name: 'cover', widget: 'object' });
    expect(collectors.errors.size).toBe(1);
    expect(rawConfig.fieldsets.media[1].widget).toBe('image');

    // The fieldsets may be in the private configuration file
    collectors.errors.clear();
    await check(rawConfig, collectors, { partial: true });
    expect(collectors.errors.size).toBe(0);
  });

  test('expands an SEO field, then its image', async () => {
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

    const [seo] = /** @type {any} */ (await check(rawConfig, collectors)).singletons[0].fields;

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

  test('moves the fields of the field groups once the fieldsets and SEO fields are expanded', async () => {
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

    const [posts] = /** @type {any} */ (await check(rawConfig, collectors)).collections;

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

  test('waits for the schema step before the rest, to keep the messages in order', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });
    /** @type {string[]} */
    const steps = [];

    mockValidateConfigSchema.mockImplementationOnce(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve);
      });
      steps.push('schema');
    });
    mockParseCmsConfig.mockImplementationOnce(() => {
      steps.push('parser');
    });

    await check({}, collectors);

    expect(steps).toEqual(['schema', 'parser']);
  });

  test('checks a whole configuration by default', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    await check(/** @type {any} */ ({}), collectors);
    expect(mockValidateConfigSchema).toHaveBeenCalledWith(
      expect.objectContaining({ partial: false }),
    );
    expect(mockParseCmsConfig).toHaveBeenCalledWith({}, collectors, { partial: false });
  });
});

describe('checkConfig() with nested field groups', () => {
  test('keeps the group properties of expanded SEO and Image fields', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    const config = /** @type {any} */ (
      await check(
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

describe('checkConfig() with collection groups', () => {
  test('moves the items of collection groups before the empty values are removed', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    mockValidateConfigSchema.mockImplementation(() => {});

    const config = await check(
      {
        collection_groups: [
          { name: 'about', collections: [{ name: 'team', folder: 'team' }, null] },
          { name: 'about', singletons: [{ name: 'x' }] },
        ],
      },
      collectors,
    );

    expect(config.collections).toEqual([{ name: 'team', folder: 'team', _group: 'about' }]);
    expect(config).not.toHaveProperty('singletons');
    expect(config).not.toHaveProperty('collection_groups');
    expect([...collectors.errors]).toHaveLength(1);
  });

  test('doesn’t report collection group names of a partial configuration', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    mockValidateConfigSchema.mockImplementation(() => {});
    await check({ collection_groups: [{ name: 'a b' }] }, collectors, { partial: true });

    expect([...collectors.errors]).toEqual([]);
  });

  test('checks again once the messages it collected have their strings', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    mockMessages.lacksConfigMessages.mockReturnValueOnce(true);
    mockMessages.loadConfigMessages.mockResolvedValueOnce(true);
    mockParseCmsConfig
      .mockImplementationOnce(() => {
        collectors.errors.add('config.error.a');
      })
      .mockImplementationOnce(() => {
        collectors.errors.add('A');
      });

    await check({ collections: [] }, collectors);

    expect([...collectors.errors]).toEqual(['A']);
  });

  test('replaces the messages if their strings can’t be loaded', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    mockMessages.lacksConfigMessages.mockReturnValueOnce(true);
    mockMessages.loadConfigMessages.mockResolvedValueOnce(false);
    mockParseCmsConfig.mockReset();

    await expect(check({ collections: [] }, collectors)).resolves.toEqual({ collections: [] });
    expect(mockMessages.replaceUntranslatedMessages).toHaveBeenCalledWith(collectors);
    expect(mockParseCmsConfig).toHaveBeenCalledTimes(1);
  });

  test('fails as the parser does, whether or not messages were collected', async () => {
    const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

    mockParseCmsConfig.mockImplementation(() => {
      throw new Error('unexpected');
    });

    await expect(check({}, collectors)).rejects.toThrow('unexpected');
  });
});
