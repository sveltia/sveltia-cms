import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createCollectors } from '$lib/test/config-parser';

// Mock @sveltia/i18n
/** @type {Record<string, string>} */
const mockI18nStrings = {
  'config.error.unsupported_deprecated_option': '{prop} is deprecated, use {newProp}',
  'config.error.unsupported_ignored_option': '{prop} is ignored',
  'config.error.relation_field_invalid_collection': 'Collection not found: {collection}',
  'config.error.relation_field_missing_file_name':
    'File name is required for collection: {collection}',
  'config.error.relation_field_invalid_collection_file': 'File not found: {file}',
  'config.error.relation_field_invalid_value_field': 'Value field not found: {field}',
  'config.error.relation_field_invalid_display_field': 'Display field not found: {field}',
  'config.error.relation_field_invalid_search_field': 'Search field not found: {field}',
  'config.error.relation_field_invalid_filter_field': 'Filter field not found: {field}',
  'config.error_locator.field': 'Field: {field}',
};

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ strings: mockI18nStrings, locale: 'en-US' }),
);

const mockAddMessage = vi.fn();
const mockCheckUnsupportedOptions = vi.fn();

vi.mock('$lib/services/config/parser/utils/validator', () => ({
  addMessage: mockAddMessage,
  checkUnsupportedOptions: mockCheckUnsupportedOptions,
}));

describe('Relation Field Config Parser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('relation field collection validation', () => {
    it('should error when collection does not exist', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'author',
        widget: 'relation',
        collection: 'authors',
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [{ name: 'posts', folder: 'content/posts' }],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'author',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'relation_field_invalid_collection',
          values: { collection: 'authors' },
        }),
      );
    });

    it('should accept relation field when collection exists', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'author',
        widget: 'relation',
        collection: 'authors',
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [{ name: 'authors', folder: 'content/authors' }],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'author',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      // Should not error for missing collection
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'relation_field_invalid_collection',
        }),
      );
    });
  });

  describe('relation field file validation', () => {
    it('should error when file is specified but collection has no files', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'config',
        widget: 'relation',
        collection: 'settings',
        file: 'general',
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [{ name: 'settings', folder: 'content/settings' }],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'config',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'relation_field_invalid_collection_file',
        }),
      );
    });

    it('should error when specified file does not exist in collection', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'config',
        widget: 'relation',
        collection: 'settings',
        file: 'missing-file',
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [
            {
              name: 'settings',
              files: [{ name: 'general', file: 'content/settings/general.yaml' }],
            },
          ],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'config',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'relation_field_invalid_collection_file',
          values: { file: 'missing-file' },
        }),
      );
    });

    it('should accept valid file in file collection', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'config',
        widget: 'relation',
        collection: 'settings',
        file: 'general',
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [
            {
              name: 'settings',
              files: [{ name: 'general', file: 'content/settings/general.yaml' }],
            },
          ],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'config',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'relation_field_invalid_collection_file',
        }),
      );
    });

    it('should error when file collection requires file but none is specified', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'config',
        widget: 'relation',
        collection: 'settings',
        // No file specified for a file collection
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [
            {
              name: 'settings',
              files: [{ name: 'general', file: 'content/settings/general.yaml' }],
            },
          ],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'config',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'relation_field_missing_file_name',
        }),
      );
    });
  });

  describe('relation field value field validation', () => {
    /** @type {any} */
    const authorFields = [
      { name: 'userId', widget: 'string' },
      { name: 'name', widget: 'object', fields: [{ name: 'first', widget: 'string' }] },
      { name: 'cities', widget: 'list', fields: [{ name: 'id', widget: 'string' }] },
    ];

    /**
     * Parse a relation field with the given `value_field` against an `authors` folder collection.
     * @param {any} valueField The `value_field` option.
     * @param {any} [options] Extra options for the referenced collection, e.g. its `fields`.
     */
    const checkValueField = async (valueField, options = { fields: authorFields }) => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'author',
          widget: 'relation',
          collection: 'authors',
          value_field: valueField,
        }),
        context: /** @type {any} */ ({
          cmsConfig: {
            collections: [{ name: 'authors', folder: 'content/authors', ...options }],
          },
          collection: { name: 'posts' },
          typedKeyPath: 'author',
        }),
        collectors: createCollectors(),
      });
    };

    /**
     * Assert whether an invalid value field message was added.
     * @param {string} [field] Expected field name in the message, if any.
     */
    const expectMessage = (field) => {
      const matcher = expect.objectContaining({
        strKey: 'relation_field_invalid_value_field',
        ...(field ? { values: { field } } : {}),
      });

      if (field) {
        expect(mockAddMessage).toHaveBeenCalledWith(matcher);
      } else {
        expect(mockAddMessage).not.toHaveBeenCalledWith(matcher);
      }
    };

    it('should error when the value field is not defined in the collection', async () => {
      await checkValueField('email');
      expectMessage('email');
    });

    it('should accept a value field defined in the collection', async () => {
      await checkValueField('userId');
      expectMessage();
    });

    it('should accept a nested or wildcard key path', async () => {
      await checkValueField('name.first');
      await checkValueField('cities.*.id');
      expectMessage();
    });

    it('should accept the `fields.` prefix', async () => {
      await checkValueField('{{fields.userId}}');
      expectMessage();
    });

    it('should error on an unknown key path with the `fields.` prefix', async () => {
      await checkValueField('{{fields.email}}');
      expectMessage('fields.email');
    });

    it('should ignore the `{{slug}}` and `{{locale}}` template tags', async () => {
      await checkValueField('{{locale}}/{{slug}}');
      expectMessage();
    });

    it('should validate other tags in a template', async () => {
      await checkValueField('{{locale}}/{{email}}');
      expectMessage('email');
    });

    it('should treat a bare `slug` as a field name', async () => {
      await checkValueField('slug');
      expectMessage('slug');

      vi.clearAllMocks();

      await checkValueField('slug', {
        fields: [...authorFields, { name: 'slug', widget: 'string' }],
      });

      expectMessage();
    });

    it('should skip the check when the value field is empty or not a string', async () => {
      await checkValueField('');
      await checkValueField(123);
      expectMessage();
    });

    it('should skip the check when the collection has no fields', async () => {
      await checkValueField('email', {});
      await checkValueField('email', { fields: [] });
      expectMessage();
    });

    it('should validate against the fields of the referenced file', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [
            {
              name: 'settings',
              files: [
                {
                  name: 'general',
                  file: 'content/settings/general.yaml',
                  fields: [{ name: 'siteId', widget: 'string' }],
                },
              ],
            },
          ],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'config',
      };

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'config',
          widget: 'relation',
          collection: 'settings',
          file: 'general',
          value_field: 'siteId',
        }),
        context,
        collectors: createCollectors(),
      });

      expectMessage();

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'config',
          widget: 'relation',
          collection: 'settings',
          file: 'general',
          value_field: 'siteName',
        }),
        context,
        collectors: createCollectors(),
      });

      expectMessage('siteName');
    });

    it('should skip the check when the collection is not found', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'author',
          widget: 'relation',
          collection: 'authors',
          value_field: 'email',
        }),
        context: /** @type {any} */ ({
          cmsConfig: { collections: [] },
          collection: { name: 'posts' },
          typedKeyPath: 'author',
        }),
        collectors: createCollectors(),
      });

      expectMessage();
    });
  });

  describe('relation to a collection storing all the entries in one file', () => {
    /**
     * Parse a relation field referring to a `members` collection with the `file` option.
     * @param {any} extraConfig Extra options for the relation field, e.g. its `value_field`.
     * @param {any} [collectionOptions] Options for the referenced collection.
     */
    const parse = async (extraConfig, collectionOptions = { file: 'data/members.json' }) => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'member',
          widget: 'relation',
          collection: 'members',
          ...extraConfig,
        }),
        context: /** @type {any} */ ({
          cmsConfig: {
            collections: [
              {
                name: 'members',
                fields: [
                  { name: 'id', widget: 'string' },
                  { name: 'name', widget: 'string' },
                ],
                ...collectionOptions,
              },
            ],
          },
          collection: { name: 'posts' },
          typedKeyPath: 'member',
        }),
        collectors: createCollectors(),
      });
    };

    const expected = expect.objectContaining({
      strKey: 'relation_field_array_file_slug',
      values: { collection: 'members' },
    });

    it('should error when the value field defaults to the slug', async () => {
      await parse({});

      expect(mockAddMessage).toHaveBeenCalledWith(expected);
    });

    it('should error when the value field contains the slug tag', async () => {
      await parse({ value_field: '{{slug}}' });
      await parse({ value_field: '{{locale}}/{{slug}}' });

      expect(mockAddMessage).toHaveBeenCalledTimes(2);
      expect(mockAddMessage).toHaveBeenCalledWith(expected);
    });

    it('should not error when the value field refers to a field', async () => {
      await parse({ value_field: 'id' });
      await parse({ value_field: '{{fields.id}}' });

      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should leave a value field of the wrong type to the JSON schema', async () => {
      await parse({ value_field: 1 });

      expect(mockAddMessage).not.toHaveBeenCalledWith(expected);
    });

    it('should not error for a collection with the `folder` option', async () => {
      await parse({}, { folder: 'content/members' });

      expect(mockAddMessage).not.toHaveBeenCalled();
    });
  });

  describe('relation from a collection storing all the entries in one file', () => {
    /**
     * Parse a relation field in a `members` collection with the `file` option.
     * @param {any} target Referenced collection.
     * @param {any} [siteOptions] Site-level options.
     * @param {any} [parentCollection] Collection holding the field.
     */
    const parse = async (
      target,
      siteOptions = {},
      parentCollection = { name: 'members', file: 'data/members.json' },
    ) => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'post',
          widget: 'relation',
          collection: target.name,
          file: target.files ? 'about' : undefined,
          value_field: 'title',
        }),
        context: /** @type {any} */ ({
          cmsConfig: { collections: [target], ...siteOptions },
          collection: parentCollection,
          typedKeyPath: 'post',
        }),
        collectors: createCollectors(),
      });
    };

    const posts = {
      name: 'posts',
      folder: 'content/posts',
      fields: [{ name: 'title', widget: 'string' }],
    };

    const expected = expect.objectContaining({
      strKey: 'relation_field_array_file_workflow',
      values: { collection: 'posts' },
    });

    it('should error for a collection with Editorial Workflow', async () => {
      await parse({ ...posts, publish_mode: 'editorial_workflow' });
      await parse(posts, { publish_mode: 'editorial_workflow' });

      expect(mockAddMessage).toHaveBeenCalledTimes(2);
      expect(mockAddMessage).toHaveBeenCalledWith(expected);
    });

    it('should not error for a collection without Editorial Workflow', async () => {
      await parse(posts);
      await parse({ ...posts, publish_mode: 'simple' }, { publish_mode: 'editorial_workflow' });

      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should not error for a file collection, whose entries can’t be renamed', async () => {
      await parse(
        {
          name: 'pages',
          files: [{ name: 'about', file: 'about.md', fields: [{ name: 'title' }] }],
        },
        { publish_mode: 'editorial_workflow' },
      );

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'relation_field_array_file_workflow' }),
      );
    });

    it('should not error for a relation in another collection', async () => {
      await parse({ ...posts, publish_mode: 'editorial_workflow' }, {}, { name: 'authors' });
      await parse({ ...posts, publish_mode: 'editorial_workflow' }, {}, null);

      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should skip a divider', async () => {
      await parse({ name: 'posts', divider: true }, { publish_mode: 'editorial_workflow' });

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'relation_field_array_file_workflow' }),
      );
    });
  });

  describe('relation field display and search field validation', () => {
    /** @type {any} */
    const authorFields = [
      { name: 'userId', widget: 'string' },
      { name: 'name', widget: 'object', fields: [{ name: 'first', widget: 'string' }] },
      { name: 'cities', widget: 'list', fields: [{ name: 'id', widget: 'string' }] },
    ];

    /**
     * Parse a relation field with the given options against an `authors` folder collection.
     * @param {any} options The field options, e.g. `display_fields` and `search_fields`.
     * @param {any} [collectionOptions] Extra options for the referenced collection, e.g. its
     * `fields`.
     */
    const checkFields = async (options, collectionOptions = { fields: authorFields }) => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'author',
          widget: 'relation',
          collection: 'authors',
          value_field: 'userId',
          ...options,
        }),
        context: /** @type {any} */ ({
          cmsConfig: {
            i18n: { locales: ['en', 'fr'] },
            collections: [{ name: 'authors', folder: 'content/authors', ...collectionOptions }],
          },
          collection: { name: 'posts' },
          typedKeyPath: 'author',
        }),
        collectors: createCollectors(),
      });
    };

    /**
     * Assert which invalid field messages were added.
     * @param {'display' | 'search'} kind Option kind.
     * @param {string[]} fields Expected field names in the messages, if any.
     */
    const expectMessages = (kind, fields) => {
      const strKey = `relation_field_invalid_${kind}_field`;

      if (fields.length) {
        fields.forEach((field) => {
          expect(mockAddMessage).toHaveBeenCalledWith(
            expect.objectContaining({ strKey, values: { field } }),
          );
        });
      } else {
        expect(mockAddMessage).not.toHaveBeenCalledWith(expect.objectContaining({ strKey }));
      }
    };

    it('should accept display fields defined in the collection', async () => {
      await checkFields({ display_fields: ['userId', 'name.first', 'cities.*.id'] });
      expectMessages('display', []);
    });

    it('should error on a display field not defined in the collection', async () => {
      await checkFields({ display_fields: ['userId', 'email'] });
      expectMessages('display', ['email']);
    });

    it('should report every unknown display field', async () => {
      await checkFields({ display_fields: ['email', 'twitter'] });
      expectMessages('display', ['email', 'twitter']);
    });

    it('should validate the tags in a display field template', async () => {
      await checkFields({ display_fields: ['{{name.first}} ({{role}})', '{{slug}}: {{locale}}'] });
      expectMessages('display', ['role']);
    });

    it('should accept search fields defined in the collection', async () => {
      await checkFields({ search_fields: ['userId', 'fields.name.first'] });
      expectMessages('search', []);
    });

    it('should error on a search field not defined in the collection', async () => {
      await checkFields({ search_fields: ['email'] });
      expectMessages('search', ['email']);
      expectMessages('display', []);
    });

    it('should report display and search fields separately', async () => {
      await checkFields({ display_fields: ['email'], search_fields: ['email'] });
      expectMessages('display', ['email']);
      expectMessages('search', ['email']);
      expect(mockAddMessage).toHaveBeenCalledTimes(2);
    });

    it('should accept the canonical slug key as a display or search field', async () => {
      await checkFields(
        { display_fields: ['translationKey'], search_fields: ['translationKey'] },
        { fields: authorFields, i18n: { locales: ['en', 'fr'] } },
      );

      expectMessages('display', []);
      expectMessages('search', []);
    });

    it('should skip an option that is not a list, which the schema reports', async () => {
      await checkFields({ display_fields: 'email', search_fields: '[email]' });
      expectMessages('display', []);
      expectMessages('search', []);
    });

    it('should skip list items that are not field names', async () => {
      await checkFields({ display_fields: ['', 123, null], search_fields: [undefined] });
      expectMessages('display', []);
      expectMessages('search', []);
    });

    it('should skip the check when the collection has no fields', async () => {
      await checkFields({ display_fields: ['email'] }, {});
      expectMessages('display', []);
    });
  });

  describe('relation field filter validation', () => {
    /** @type {any} */
    const authorFields = [
      { name: 'userId', widget: 'string' },
      { name: 'role', widget: 'select', options: ['admin', 'editor'] },
    ];

    /**
     * Parse a relation field with the given `filters` against an `authors` folder collection.
     * @param {any} filters The `filters` option.
     * @param {any} [collectionOptions] Extra options for the referenced collection.
     */
    const checkFilters = async (filters, collectionOptions = { fields: authorFields }) => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'author',
          widget: 'relation',
          collection: 'authors',
          value_field: 'userId',
          filters,
        }),
        context: /** @type {any} */ ({
          cmsConfig: {
            i18n: { locales: ['en', 'fr'] },
            collections: [{ name: 'authors', folder: 'content/authors', ...collectionOptions }],
          },
          collection: { name: 'posts' },
          typedKeyPath: 'author',
        }),
        collectors: createCollectors(),
      });
    };

    /**
     * Assert which invalid filter field messages were added.
     * @param {string[]} fields Expected field names in the messages, if any.
     */
    const expectMessages = (fields) => {
      const strKey = 'relation_field_invalid_filter_field';

      if (fields.length) {
        fields.forEach((field) => {
          expect(mockAddMessage).toHaveBeenCalledWith(
            expect.objectContaining({ strKey, values: { field } }),
          );
        });

        expect(mockAddMessage).toHaveBeenCalledTimes(fields.length);
      } else {
        expect(mockAddMessage).not.toHaveBeenCalledWith(expect.objectContaining({ strKey }));
      }
    };

    it('should accept filters on fields defined in the collection', async () => {
      await checkFilters([
        { field: 'role', values: ['admin'] },
        { field: 'fields.userId', values: ['{{slug}}'], exclude: true },
      ]);

      expectMessages([]);
    });

    it('should accept a filter on the entry slug', async () => {
      await checkFilters([{ field: 'slug', values: ['alice'] }]);
      expectMessages([]);
    });

    it('should accept a filter on the canonical slug key', async () => {
      await checkFilters([{ field: 'translationKey', values: ['x'] }], {
        fields: authorFields,
        i18n: true,
      });

      expectMessages([]);
    });

    it('should error on a filter field not defined in the collection', async () => {
      await checkFilters([
        { field: 'role', values: ['admin'] },
        { field: 'team', values: ['a'] },
        { field: 'fields.slug', values: ['b'] },
      ]);

      expectMessages(['team', 'fields.slug']);
    });

    it('should leave filters of the wrong shape to the schema', async () => {
      await checkFilters('role');
      await checkFilters(['role', null, { values: ['a'] }, { field: 1, values: ['a'] }]);
      expectMessages([]);
    });

    it('should skip the check when the collection has no fields', async () => {
      await checkFilters([{ field: 'team', values: ['a'] }], {});
      expectMessages([]);
    });
  });

  describe('relation field sort_by validation', () => {
    /** @type {any} */
    const authorFields = [
      { name: 'name', widget: 'string' },
      { name: 'meta', widget: 'object', fields: [{ name: 'joined', widget: 'datetime' }] },
    ];

    /**
     * Parse a relation field with the given `sort_by` option against an `authors` folder
     * collection, or the `members` file of a `data` file collection.
     * @param {any} sortBy The `sort_by` option.
     * @param {object} [options] Options.
     * @param {any} [options.collectionOptions] Extra options for the referenced collection.
     * @param {boolean} [options.file] Whether to refer to a file instead.
     */
    const checkSortBy = async (
      sortBy,
      { collectionOptions = { fields: authorFields }, file = false } = {},
    ) => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'author',
          widget: 'relation',
          collection: file ? 'data' : 'authors',
          ...(file ? { file: 'members', value_field: 'members.*.name' } : { value_field: 'name' }),
          sort_by: sortBy,
        }),
        context: /** @type {any} */ ({
          cmsConfig: {
            i18n: { locales: ['en', 'fr'] },
            collections: [
              { name: 'authors', folder: 'content/authors', ...collectionOptions },
              {
                name: 'data',
                files: [
                  {
                    name: 'members',
                    file: 'data/members.yml',
                    fields: [{ name: 'members', widget: 'list', fields: [{ name: 'name' }] }],
                  },
                ],
              },
            ],
          },
          collection: { name: 'posts' },
          typedKeyPath: 'author',
        }),
        collectors: createCollectors(),
      });
    };

    it('should accept a field defined in the collection', async () => {
      await checkSortBy({ field: 'name' });
      await checkSortBy({ field: 'meta.joined', direction: 'descending' });
      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should accept the special sort keys and the canonical slug key', async () => {
      await checkSortBy({ field: 'slug' });
      await checkSortBy({ field: 'commit_author' });
      await checkSortBy({ field: 'commit_date' });
      await checkSortBy({ field: '_manual' });
      await checkSortBy(
        { field: 'translationKey' },
        {
          collectionOptions: { fields: authorFields, i18n: true },
        },
      );
      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should accept the reorder field, which doesn’t have to be defined as a field', async () => {
      await checkSortBy(
        { field: 'weight' },
        {
          collectionOptions: { fields: authorFields, reorder: { key: 'weight' } },
        },
      );
      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should error on a field not defined in the collection', async () => {
      await checkSortBy({ field: 'date' });

      expect(mockAddMessage).toHaveBeenCalledOnce();
      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'relation_field_invalid_sort_field',
          values: { field: 'date' },
        }),
      );
    });

    it('should leave an option of the wrong shape to the schema', async () => {
      await checkSortBy('name');
      await checkSortBy({ field: '' });
      await checkSortBy({ field: 1 });
      await checkSortBy({ direction: 'descending' });
      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should skip the field check when the collection has no fields', async () => {
      await checkSortBy({ field: 'date' }, { collectionOptions: {} });
      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should warn that the option is ignored for a referenced file', async () => {
      await checkSortBy({ field: 'members.*.name' }, { file: true });

      expect(mockAddMessage).toHaveBeenCalledOnce();
      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'warning', strKey: 'relation_field_sort_by_file_ignored' }),
      );
    });

    it('should not warn about a referenced file without the option', async () => {
      await checkSortBy(undefined, { file: true });
      expect(mockAddMessage).not.toHaveBeenCalled();
    });
  });

  describe('canonical slug key as value field', () => {
    /** @type {any} */
    const authorFields = [{ name: 'name', widget: 'string' }];

    /**
     * Parse a relation field pointing at an `authors` collection with the given i18n options.
     * @param {object} args Arguments.
     * @param {any} args.valueField The `value_field` option.
     * @param {any} [args.i18n] Global i18n options.
     * @param {any} [args.collectionI18n] Collection-level i18n options.
     * @param {any} [args.fileI18n] File-level i18n options, which makes the collection a file
     * collection.
     * @param {boolean} [args.singleton] Whether to reference the singleton collection.
     */
    const checkCanonicalSlugKey = async ({
      valueField,
      i18n = { locales: ['en', 'fr'] },
      collectionI18n = true,
      fileI18n = undefined,
      singleton = false,
    }) => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      /** @type {any} */
      const file = {
        name: 'general',
        file: 'content/settings/general.yaml',
        fields: authorFields,
        i18n: fileI18n,
      };

      /** @type {any} */
      const cmsConfigValue = { i18n };

      if (singleton) {
        cmsConfigValue.singletons = [file];
      } else if (fileI18n !== undefined) {
        cmsConfigValue.collections = [{ name: 'authors', files: [file], i18n: collectionI18n }];
      } else {
        cmsConfigValue.collections = [
          {
            name: 'authors',
            folder: 'content/authors',
            fields: authorFields,
            i18n: collectionI18n,
          },
        ];
      }

      parseRelationFieldConfig({
        config: /** @type {any} */ ({
          name: 'author',
          widget: 'relation',
          collection: singleton ? '_singletons' : 'authors',
          ...(singleton || fileI18n !== undefined ? { file: 'general' } : {}),
          value_field: valueField,
        }),
        context: /** @type {any} */ ({
          cmsConfig: cmsConfigValue,
          collection: { name: 'posts' },
          typedKeyPath: 'author',
        }),
        collectors: createCollectors(),
      });
    };

    /**
     * Assert whether an invalid value field message was added.
     * @param {string} [field] Expected field name in the message, if any.
     */
    const expectMessage = (field) => {
      const matcher = expect.objectContaining({
        strKey: 'relation_field_invalid_value_field',
        ...(field ? { values: { field } } : {}),
      });

      if (field) {
        expect(mockAddMessage).toHaveBeenCalledWith(matcher);
      } else {
        expect(mockAddMessage).not.toHaveBeenCalledWith(matcher);
      }
    };

    it('should accept the default `translationKey` key when i18n is enabled', async () => {
      await checkCanonicalSlugKey({ valueField: 'translationKey' });
      await checkCanonicalSlugKey({ valueField: '{{translationKey}}' });
      await checkCanonicalSlugKey({ valueField: '{{fields.translationKey}}' });
      await checkCanonicalSlugKey({ valueField: '{{locale}}/{{translationKey}}' });
      expectMessage();
    });

    it('should accept a custom key defined at the site level', async () => {
      await checkCanonicalSlugKey({
        valueField: 'translation_id',
        i18n: { locales: ['en', 'fr'], canonical_slug: { key: 'translation_id' } },
      });

      expectMessage();
    });

    it('should accept a custom key defined at the collection level', async () => {
      await checkCanonicalSlugKey({
        valueField: 'translation_id',
        collectionI18n: { canonical_slug: { key: 'translation_id' } },
      });

      expectMessage();
    });

    it('should accept a custom key defined at the file level', async () => {
      await checkCanonicalSlugKey({
        valueField: 'translation_id',
        fileI18n: { canonical_slug: { key: 'translation_id' } },
      });

      expectMessage();
    });

    it('should accept the key for the singleton collection', async () => {
      await checkCanonicalSlugKey({
        valueField: 'translationKey',
        singleton: true,
        fileI18n: true,
      });
      expectMessage();
    });

    it('should error when the collection doesn’t save the key with `slug_field`', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');

      /**
       * Parse a relation to a collection with the `slug_field` option.
       * @param {any} valueField The `value_field` option.
       * @param {any} [options] Collection options to add.
       */
      const parse = (valueField, options = {}) => {
        parseRelationFieldConfig({
          config: /** @type {any} */ ({
            name: 'author',
            widget: 'relation',
            collection: 'authors',
            value_field: valueField,
          }),
          context: /** @type {any} */ ({
            cmsConfig: {
              i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
              collections: [
                {
                  name: 'authors',
                  folder: 'content/authors',
                  i18n: true,
                  slug: { template: '{{name}}', i18n: true },
                  slug_field: true,
                  fields: authorFields,
                  ...options,
                },
              ],
            },
            collection: { name: 'posts' },
            typedKeyPath: 'author',
          }),
          collectors: createCollectors(),
        });
      };

      const matcher = expect.objectContaining({ strKey: 'relation_field_slug_field' });

      parse(undefined);
      parse('{{slug}}');
      parse('name');
      // Not in effect, or a field is what’s saved
      parse('translationKey', { slug_field: false });
      parse('translationKey', { fields: [...authorFields, { name: 'translationKey' }] });
      expect(mockAddMessage).not.toHaveBeenCalledWith(matcher);

      parse('translationKey');
      parse('{{locale}}/{{fields.translationKey}}');
      expect(mockAddMessage).toHaveBeenCalledWith(matcher);
    });

    it('should error when i18n is not enabled at the site level', async () => {
      await checkCanonicalSlugKey({ valueField: 'translationKey', i18n: null });
      expectMessage('translationKey');
    });

    it('should error when no locales are defined', async () => {
      await checkCanonicalSlugKey({ valueField: 'translationKey', i18n: { locales: [] } });
      expectMessage('translationKey');
    });

    it('should error when i18n is not enabled for the collection', async () => {
      await checkCanonicalSlugKey({ valueField: 'translationKey', collectionI18n: null });
      expectMessage('translationKey');
    });

    it('should error when i18n is not enabled for the file', async () => {
      await checkCanonicalSlugKey({ valueField: 'translationKey', fileI18n: false });
      expectMessage('translationKey');
    });

    it('should error when the custom key doesn’t match', async () => {
      await checkCanonicalSlugKey({
        valueField: 'translationKey',
        i18n: { locales: ['en', 'fr'], canonical_slug: { key: 'translation_id' } },
      });

      expectMessage('translationKey');
    });
  });

  describe('singleton collection support', () => {
    it('should support _singletons collection', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'setting',
        widget: 'relation',
        collection: '_singletons',
        file: 'general',
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          singletons: [{ name: 'general', file: 'content/settings/general.yaml' }],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'setting',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      // Should not error
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'relation_field_invalid_collection_file',
        }),
      );
    });
  });

  describe('unsupported options', () => {
    it('should check for unsupported relation field options', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'author',
        widget: 'relation',
        collection: 'authors',
        displayFields: ['name'],
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [{ name: 'authors', folder: 'content/authors' }],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'author',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(mockCheckUnsupportedOptions).toHaveBeenCalled();
    });

    it('should handle searchFields deprecation', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'author',
        widget: 'relation',
        collection: 'authors',
        searchFields: ['name', 'email'],
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [{ name: 'authors', folder: 'content/authors' }],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'author',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(mockCheckUnsupportedOptions).toHaveBeenCalled();
    });

    it('should handle valueField deprecation', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'author',
        widget: 'relation',
        collection: 'authors',
        valueField: 'id',
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [{ name: 'authors', folder: 'content/authors' }],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'author',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(mockCheckUnsupportedOptions).toHaveBeenCalled();
    });
  });

  describe('relation field collection registration', () => {
    it('should collect relation field information for later processing', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /** @type {any} */
      const fieldConfig = {
        name: 'author',
        widget: 'relation',
        collection: 'authors',
        value_field: 'slug',
      };

      /** @type {any} */
      const context = {
        cmsConfig: {
          collections: [{ name: 'authors', folder: 'content/authors' }],
        },
        collection: { name: 'posts' },
        typedKeyPath: 'author',
      };

      parseRelationFieldConfig({
        config: fieldConfig,
        context,
        collectors,
      });

      expect(collectors.relationFields.size).toBe(1);

      const [relationField] = [...collectors.relationFields];

      expect(relationField.fieldConfig).toBe(fieldConfig);
      expect(relationField.context).toBe(context);
    });
  });

  describe('default option', () => {
    /** @type {any} */
    const context = {
      cmsConfig: {
        collections: [{ name: 'authors', folder: 'content/authors', fields: [{ name: 'name' }] }],
      },
      collection: { name: 'posts' },
      typedKeyPath: 'author',
    };

    it('should check the shape of the default against the multiple option', async () => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      /**
       * Parse a Relation field with the given options.
       * @param {Record<string, any>} options Field options.
       */
      const check = (options) => {
        parseRelationFieldConfig({
          config: { name: 'author', widget: 'relation', collection: 'authors', ...options },
          context,
          collectors,
        });
      };

      check({ default: 'alice' });
      check({ default: ['alice'], multiple: true });
      check({});

      expect(mockAddMessage).not.toHaveBeenCalled();

      check({ default: ['alice'] });
      check({ default: 'alice', multiple: true });

      expect(mockAddMessage.mock.calls.map(([args]) => args)).toEqual([
        { strKey: 'invalid_default_single', context, collectors },
        { strKey: 'invalid_default_multiple', context, collectors },
      ]);
    });
  });

  describe('`collections` option', () => {
    const cmsConfig = {
      collections: [
        { name: 'posts', folder: 'content/posts', fields: [{ name: 'title' }] },
        { name: 'pages', folder: 'content/pages', fields: [{ name: 'title' }] },
        { name: 'data', files: [{ name: 'authors', file: 'a.yaml', fields: [{ name: 'id' }] }] },
      ],
    };

    /**
     * Parse a field and get the messages reported.
     * @param {Record<string, any>} options Field options.
     * @returns {Promise<any[]>} Messages.
     */
    const parse = async (options) => {
      const { parseRelationFieldConfig } = await import('./relation.js');
      const collectors = createCollectors();

      parseRelationFieldConfig({
        config: /** @type {any} */ ({ name: 'link', widget: 'relation', ...options }),
        context: /** @type {any} */ ({ cmsConfig, collection: { name: 'posts' } }),
        collectors,
      });

      expect(collectors.relationFields.size).toBe(1);

      return mockAddMessage.mock.calls.map(([args]) => [args.strKey, args.values]);
    };

    it('should accept collections with their own fields and options', async () => {
      expect(
        await parse({
          display_fields: ['{{title}} ({{collection}})'],
          collections: [
            'posts',
            { collection: 'pages' },
            {
              collection: 'data',
              file: 'authors',
              value_field: 'x/{{id}}',
              display_fields: ['id'],
            },
          ],
        }),
      ).toEqual([]);
    });

    it.each([
      [{ collection: 'posts', collections: ['pages'] }, 'collection_and_collections'],
      [{ file: 'authors', collections: ['pages'] }, 'file_with_collections'],
      [{}, 'no_collection'],
      [{ collections: [] }, 'no_collection'],
      [{ collections: [''] }, 'no_collection'],
      [{ collections: [{ collection: '' }] }, 'no_collection'],
      [{ collections: 'posts' }, 'no_collection'],
    ])('should report %o', async (options, key) => {
      expect(await parse(options)).toContainEqual([`relation_field_${key}`, undefined]);
    });

    it('should check each collection on its own', async () => {
      expect(
        await parse({
          value_field: '{{collection}}/{{fields.title}}',
          collections: ['posts', { collection: 'data', file: 'authors' }, 'missing'],
        }),
      ).toEqual(
        [
          ['relation_field_invalid_value_field', { field: 'fields.title' }],
          ['relation_field_invalid_display_field', expect.anything()],
          ['relation_field_invalid_search_field', expect.anything()],
          ['relation_field_invalid_collection', { collection: 'missing' }],
        ].filter(([name]) => name.endsWith('value_field') || name.endsWith('collection')),
      );
    });

    it('should not take `{{collection}}` for a special tag with the `collection` option', async () => {
      expect(await parse({ collection: 'posts', value_field: '{{collection}}' })).toEqual([
        ['relation_field_invalid_value_field', { field: 'collection' }],
      ]);
    });

    it('should warn about collections storing the same values', async () => {
      expect(
        await parse({ value_field: '{{slug}}', collections: ['posts', 'pages', 'posts'] }),
      ).toEqual([['relation_field_value_collision', { first: 'posts', second: 'pages' }]]);
    });

    it('should tell the files of a collection apart by more than the collection name', async () => {
      /**
       * Get the names in the collision warnings for two files sharing a template.
       * @param {string} template Template.
       * @returns {Promise<any[]>} Values of the messages.
       */
      const getCollisions = async (template) =>
        (
          await parse({
            value_field: template,
            collections: ['authors', 'cities'].map((file) => ({ collection: 'data', file })),
          })
        )
          .filter(([key]) => key === 'relation_field_value_collision')
          .map(([, values]) => values);

      expect(await getCollisions('{{collection}}/{{title}}')).toEqual([
        { first: 'data/authors', second: 'data/cities' },
      ]);

      // The slug of a file’s entry is the file name
      mockAddMessage.mockClear();
      expect(await getCollisions('{{collection}}/{{slug}}/{{title}}')).toEqual([]);
    });

    it('should warn about a file and a collection storing the same values', async () => {
      expect(
        await parse({
          collections: [
            { collection: 'posts', value_field: 'title' },
            { collection: 'data', file: 'authors', value_field: '{{title}}' },
            { collection: 'pages', value_field: /** @type {any} */ (1) },
          ],
        }),
      ).toContainEqual([
        'relation_field_value_collision',
        { first: 'posts', second: 'data/authors' },
      ]);
    });
  });
});
