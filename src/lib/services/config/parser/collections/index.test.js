import { beforeEach, describe, expect, it, vi } from 'vitest';

import { REMOVED_COLLECTION_OPTIONS } from '$lib/services/config/parser/removed';
import { createCollectors } from '$lib/test/config-parser';

// Mock @sveltia/i18n
/** @type {Record<string, string>} */
const mockI18nStrings = {
  'config.error.invalid_collection_no_options': 'Collection must have files, folder, or divider',
  'config.error.invalid_collection_multiple_options':
    'Collection cannot have multiple conflicting options',
  'config.error.file_format_mismatch': 'File format mismatch',
  'config.error.invalid_slug_slash': 'Slug cannot contain slashes',
  'config.error.duplicate_collection_names': 'Duplicate collection name: {name}',
  'config.error_locator.collection': 'Collection: {collection}',
};

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ strings: mockI18nStrings, locale: 'en-US' }),
);

const mockAddMessage = vi.fn();
const mockCheckName = vi.fn();
const mockCheckUnsupportedOptions = vi.fn();

vi.mock('$lib/services/config/parser/utils/validator', () => ({
  addMessage: mockAddMessage,
  checkName: mockCheckName,
  checkRegex: vi.fn(),
  checkUnsupportedOptions: mockCheckUnsupportedOptions,
}));

const mockParseFields = vi.fn();

vi.mock('$lib/services/config/parser/fields', () => ({
  parseFields: mockParseFields,
}));

const mockIsFormatMismatch = vi.fn();
const mockCheckBodyField = vi.fn();

vi.mock('$lib/services/config/parser/collections/format', () => ({
  checkBodyField: mockCheckBodyField,
  isFormatMismatch: mockIsFormatMismatch,
}));

const mockParseCollectionFiles = vi.fn();

vi.mock('$lib/services/config/parser/collection-files', () => ({
  parseCollectionFiles: mockParseCollectionFiles,
}));

describe('Collections Parser', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockCheckName.mockReturnValue(true);
  });

  describe('parseEntryCollection', () => {
    it('should check the options of each folder of a nested collection', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'pages',
          folder: 'content/pages',
          fields: [{ name: 'title', widget: 'string' }],
          sortable_fields: ['title'],
          nested: {
            folders: [
              {
                path: 'news',
                summary: '{{date}}',
                sortable_fields: ['date'],
                table_columns: ['author'],
                view_groups: [{ label: 'Year', field: 'year' }],
                view_filters: [{ label: 'Tag', field: 'tag', pattern: 'a' }],
              },
            ],
          },
        },
      };

      parseEntryCollection(context, collectors);

      const reports = mockAddMessage.mock.calls.map(([args]) => [
        args.strKey,
        args.context.nestedFolder,
      ]);

      expect(reports).toEqual([
        ['option_field_not_found', 'news'],
        ['invalid_sortable_field', 'news'],
        ['invalid_table_column_field', 'news'],
        ['invalid_view_group_field', 'news'],
        ['invalid_view_filter_field', 'news'],
      ]);
    });

    it('should parse fields in entry collection', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          format: 'yaml',
          fields: [{ name: 'title', widget: 'string' }],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockParseFields).toHaveBeenCalled();
    });

    it('should warn when preview_path needs a date but no DateTime field is defined', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          preview_path: '/blog/{{year}}/{{month}}/{{slug}}',
          fields: [{ name: 'title', widget: 'string' }],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'warning', strKey: 'preview_path_no_date_field' }),
      );
    });

    it('should accept a date field defined only on the index file', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          preview_path: '/blog/{{year}}/{{slug}}',
          fields: [{ name: 'title', widget: 'string' }],
          index_file: { fields: [{ name: 'pubDate', widget: 'datetime' }] },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'preview_path_no_date_field' }),
      );
    });

    it('should error when identifier_field names a field that is not defined', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          identifier_field: 'headline',
          fields: [{ name: 'title', widget: 'string' }],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_identifier_field',
          values: { name: 'headline' },
        }),
      );
    });

    it('should warn when the collection has no title field to make slugs with', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'authors',
          folder: 'content/authors',
          fields: [{ name: 'name', widget: 'string' }],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'warning', strKey: 'missing_identifier_field' }),
      );
    });

    it('should not count an index file field as the identifier field', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'authors',
          folder: 'content/authors',
          fields: [{ name: 'name', widget: 'string' }],
          index_file: { fields: [{ name: 'title', widget: 'string' }] },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'missing_identifier_field' }),
      );
    });

    it('should error when the slug template refers to a field that is not defined', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          slug: '{{year}}-{{titel}}',
          fields: [{ name: 'title', widget: 'string' }],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'option_field_not_found',
          values: { option: 'slug', name: 'titel' },
        }),
      );
    });

    it('should error when the index file summary refers to a field it doesn’t have', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
          index_file: {
            summary: '{{title}} {{theme}} {{locales}}',
            fields: [{ name: 'theme', widget: 'string' }],
          },
        },
      };

      parseEntryCollection(context, collectors);

      // `theme` is one of the index file’s fields, and `title` and `locales` are special tags
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'option_field_not_found' }),
      );

      context.collection.index_file.summary = '{{subtitle}}';
      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'option_field_not_found',
          values: { option: 'summary', name: 'subtitle' },
          context: expect.objectContaining({ isIndexFile: true }),
        }),
      );
    });

    it('should not check the index file summary without any fields', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: { name: 'posts', folder: 'content/posts', index_file: { summary: '{{x}}' } },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'option_field_not_found' }),
      );
    });

    it('should check the index file summary against the collection’s fields', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
          index_file: { summary: '{{fields.title}} {{theme}}' },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'option_field_not_found',
          values: { option: 'summary', name: 'theme' },
        }),
      );
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ values: { option: 'summary', name: 'fields.title' } }),
      );
    });

    it('should error when the filter refers to a field that is not defined', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          filter: { field: 'type', value: 'post' },
          fields: [{ name: 'title', widget: 'string' }],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_filter_field', values: { name: 'type' } }),
      );
    });

    it('should detect format mismatch in entry collection', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      mockIsFormatMismatch.mockReturnValue(true);

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          extension: 'md',
          format: 'yaml',
          fields: [],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'file_format_mismatch',
        }),
      );
    });

    it('should detect format mismatch in the index file', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      // The collection’s own options agree; the index file’s don’t
      mockIsFormatMismatch.mockImplementation((extension) => extension === 'json');

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [],
          index_file: { name: 'posts', extension: 'json', format: 'yaml' },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockIsFormatMismatch).toHaveBeenCalledWith('json', 'yaml');
      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'file_format_mismatch',
          values: { extension: 'json', format: 'yaml' },
          context: expect.objectContaining({ isIndexFile: true }),
        }),
      );
    });

    it('should not check the format of an index file without options of its own', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      mockIsFormatMismatch.mockReturnValue(false);

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: { name: 'posts', folder: 'content/posts', fields: [], index_file: true },
      };

      parseEntryCollection(context, collectors);

      expect(mockIsFormatMismatch).toHaveBeenCalledTimes(1);
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'file_format_mismatch' }),
      );
    });

    it('should add error when entry collection has no fields', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          format: 'yaml',
          fields: [],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'collection_no_fields',
        }),
      );
    });

    it('should add error when entry collection has undefined fields', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          format: 'yaml',
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'collection_no_fields',
        }),
      );
    });

    it('should not add error when entry collection has fields defined', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          format: 'yaml',
          fields: [{ name: 'title', widget: 'string' }],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'collection_no_fields',
        }),
      );
    });

    it('should validate slug without slashes', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [],
          slug: '{{year}}/{{slug}}',
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_slug_slash',
        }),
      );
    });

    it('should accept valid slug without slashes', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [],
          slug: '{{year}}-{{slug}}',
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_slug_slash',
        }),
      );
    });

    it('should require i18n when the folder has the locale placeholder', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: { i18n: { locales: ['en', 'fr'] } },
        collection: {
          name: 'posts',
          folder: 'content/{{locale}}/posts',
          fields: [],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'collection_folder_i18n_required' }),
      );
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_collection_folder_locale' }),
      );
    });

    it('should require site-level locales when the folder has the locale placeholder', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      // The collection opts in, but the site defines no locales, so the placeholder would be
      // replaced with the internal `_default` locale code
      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/{{locale}}/posts',
          fields: [],
          i18n: true,
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'collection_folder_i18n_required' }),
      );

      mockAddMessage.mockClear();
      context.cmsConfig = { i18n: { structure: 'multiple_folders' } };
      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'collection_folder_i18n_required' }),
      );
    });

    it('should accept the locale placeholder with locales defined on the collection', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: { i18n: { structure: 'multiple_folders' } },
        collection: {
          name: 'posts',
          folder: 'content/{{locale}}/posts',
          fields: [],
          i18n: { locales: ['en', 'fr'] },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'collection_folder_i18n_required' }),
      );
    });

    it('should accept the locale placeholder as a whole folder name with i18n', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      ['content/{{locale}}/posts', '{{locale}}/posts', 'content/{{locale}}'].forEach((folder) => {
        /** @type {any} */
        const context = {
          cmsConfig: { i18n: { locales: ['en', 'fr'] } },
          collection: { name: 'posts', folder, fields: [], i18n: true },
        };

        parseEntryCollection(context, collectors);
      });

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'collection_folder_i18n_required' }),
      );
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_collection_folder_locale' }),
      );
    });

    it('should reject a locale placeholder that is not a whole folder name', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: { i18n: { locales: ['en', 'fr'] } },
        collection: {
          name: 'posts',
          folder: 'content-{{locale}}/posts',
          fields: [],
          i18n: true,
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_collection_folder_locale',
          values: { folder: 'content-{{locale}}/posts' },
        }),
      );
    });

    it('should reject more than one locale placeholder in the folder', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: { i18n: { locales: ['en', 'fr'] } },
        collection: {
          name: 'posts',
          folder: '{{locale}}/content/{{locale}}/posts',
          fields: [],
          i18n: true,
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_collection_folder_locale' }),
      );
    });

    it('should not check the locale placeholder in a folder without one', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: { name: 'posts', folder: 'content/posts', fields: [] },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'collection_folder_i18n_required' }),
      );
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_collection_folder_locale' }),
      );
    });

    it('should accept a reorder group defined in the object format view_groups', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'articles',
          folder: 'content/articles',
          fields: [],
          view_groups: { groups: [{ name: 'categories', label: 'Categories', field: 'category' }] },
          reorder: { group: 'categories' },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_reorder_group' }),
      );
    });

    it('should accept a reorder group defined in the array format view_groups', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'articles',
          folder: 'content/articles',
          fields: [],
          view_groups: [{ name: 'categories', label: 'Categories', field: 'category' }],
          reorder: { group: 'categories' },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_reorder_group' }),
      );
    });

    it('should add error when the reorder group is not defined in view_groups', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'articles',
          folder: 'content/articles',
          fields: [],
          view_groups: { groups: [{ name: 'years', label: 'Years', field: 'date' }] },
          reorder: { group: 'categories' },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_reorder_group',
          values: { name: 'categories' },
        }),
      );
    });

    it('should add error when the reorder group is set without view_groups', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'articles',
          folder: 'content/articles',
          fields: [],
          reorder: { group: 'categories' },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_reorder_group',
          values: { name: 'categories' },
        }),
      );
    });

    it('should skip reorder group validation when no group is configured', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'articles',
          folder: 'content/articles',
          fields: [],
          reorder: true,
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_reorder_group' }),
      );
    });

    it('should skip reorder group validation for a non-string or empty group', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const baseCollection = {
        name: 'articles',
        folder: 'content/articles',
        fields: [],
        view_groups: { groups: [{ name: 'categories', label: 'Categories', field: 'category' }] },
      };

      parseEntryCollection(
        /** @type {any} */ ({ cmsConfig: {}, collection: { ...baseCollection, reorder: {} } }),
        collectors,
      );
      parseEntryCollection(
        /** @type {any} */ ({
          cmsConfig: {},
          collection: { ...baseCollection, reorder: { group: '' } },
        }),
        collectors,
      );
      parseEntryCollection(
        /** @type {any} */ ({
          cmsConfig: {},
          collection: { ...baseCollection, reorder: { group: 123 } },
        }),
        collectors,
      );

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_reorder_group' }),
      );
    });

    it('should report the bulk_edit fields that are missing or can’t be edited in bulk', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'articles',
          folder: 'content/articles',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'body', widget: 'markdown' },
          ],
          bulk_edit: { fields: ['title', 'body', 'missing'] },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'unsupported_bulk_edit_field',
          values: { name: 'body' },
          context,
          collectors,
        }),
      );

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_bulk_edit_field',
          values: { name: 'missing' },
          context,
          collectors,
        }),
      );

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ values: { name: 'title' } }),
      );
    });

    it('should skip bulk_edit field validation without a field list', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      parseEntryCollection(
        /** @type {any} */ ({
          cmsConfig: {},
          collection: {
            name: 'articles',
            folder: 'content/articles',
            fields: [{ name: 'body', widget: 'markdown' }],
            bulk_edit: true,
          },
        }),
        collectors,
      );

      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: expect.stringMatching(/bulk_edit/),
        }),
      );
    });

    it('should validate the fields referenced from the view options', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
          sortable_fields: ['title', 'category'],
          view_groups: [{ label: 'Year', field: 'date' }],
          view_filters: {
            filters: [{ name: 'titled', label: 'Titled', field: 'title', pattern: '.' }],
          },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_sortable_field',
          values: { name: 'category' },
        }),
      );
      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_view_group_field',
          values: { name: 'date' },
        }),
      );
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ strKey: 'invalid_view_filter_field' }),
      );
    });

    it('should handle index_file when true', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
          index_file: true,
        },
      };

      parseEntryCollection(context, collectors);

      // parseFields should be called twice: once for main fields, once for index_file
      expect(mockParseFields).toHaveBeenCalledTimes(2);
    });

    it('should handle index_file with custom fields', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
          index_file: {
            fields: [{ name: 'index_title', widget: 'string' }],
          },
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockParseFields).toHaveBeenCalledTimes(2);

      // Check second call has the index_file fields
      const secondCall = mockParseFields.mock.calls[1];

      expect(secondCall[0]).toEqual([{ name: 'index_title', widget: 'string' }]);
      expect(secondCall[1].isIndexFile).toBe(true);
    });

    it('should use parent fields when index_file has no fields', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
          index_file: {/* no fields */},
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockParseFields).toHaveBeenCalledTimes(2);

      // Second call should use parent fields
      const secondCall = mockParseFields.mock.calls[1];

      expect(secondCall[0]).toEqual([{ name: 'title', widget: 'string' }]);
      expect(secondCall[1].isIndexFile).toBe(true);
    });

    it('should check the body field of the collection and of an index file', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();
      const fields = [{ name: 'title', widget: 'string' }];
      const indexFields = [{ name: 'body', widget: 'object', fields }];
      const bodyField = { key: 'body' };

      /**
       * Parse a collection with the given index file and get the `checkBodyField()` arguments.
       * @param {any} indexFile Index file option.
       * @returns {any[]} Arguments of each call, without the collectors.
       */
      const parse = (indexFile) => {
        mockCheckBodyField.mockClear();
        parseEntryCollection(
          {
            cmsConfig: /** @type {any} */ ({}),
            collection: /** @type {any} */ ({
              name: 'posts',
              folder: 'content/posts',
              extension: 'html',
              format: 'yaml-frontmatter',
              body_field: bodyField,
              fields,
              index_file: indexFile,
            }),
          },
          collectors,
        );

        return mockCheckBodyField.mock.calls.map(
          ([{ extension, format, bodyField: _bodyField, fields: _fields, context }]) => ({
            extension,
            format,
            bodyField: _bodyField,
            fields: _fields,
            isIndexFile: !!context.isIndexFile,
          }),
        );
      };

      const collectionCall = {
        extension: 'html',
        format: 'yaml-frontmatter',
        bodyField,
        fields,
        isIndexFile: false,
      };

      // The index file shares the collection’s fields and format
      expect(parse(true)).toEqual([collectionCall]);
      expect(parse({})).toEqual([collectionCall]);
      // The index file has fields of its own
      expect(parse({ fields: indexFields })).toEqual([
        collectionCall,
        { ...collectionCall, fields: indexFields, isIndexFile: true },
      ]);
      // The index file has a format of its own, which replaces the collection’s extension too
      expect(parse({ format: 'toml-frontmatter' })).toEqual([
        collectionCall,
        { ...collectionCall, extension: undefined, format: 'toml-frontmatter', isIndexFile: true },
      ]);
      expect(parse({ extension: 'md' })).toEqual([
        collectionCall,
        { ...collectionCall, extension: 'md', format: undefined, isIndexFile: true },
      ]);
    });

    it('should check for unsupported options', async () => {
      const { parseEntryCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          fields: [],
          sortableFields: ['title'],
        },
      };

      parseEntryCollection(context, collectors);

      expect(mockCheckUnsupportedOptions).toHaveBeenCalled();
    });
  });

  describe('parseCollection', () => {
    it('should check the template tags in the collection’s folder options', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          folder: 'content/posts',
          media_folder: '/static/{{slug}}',
          public_folder: '/{{title}}',
          fields: [{ name: 'title', widget: 'string' }],
        },
      };

      parseCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith({
        strKey: 'unsupported_folder_template_tag',
        values: { option: 'public_folder', tag: '{{title}}' },
        context,
        collectors,
      });
      expect(mockAddMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ values: { option: 'media_folder', tag: '{{slug}}' } }),
      );
    });

    it('should error when collection has no options', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          label: 'Posts',
        },
      };

      parseCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_collection_no_options',
        }),
      );
    });

    it('should error when collection has conflicting options (files and folder)', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          label: 'Posts',
          files: [],
          folder: 'content/posts',
        },
      };

      parseCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_collection_multiple_options',
        }),
      );
    });

    it('should error when collection has divider and files', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          divider: true,
          files: [],
        },
      };

      parseCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_collection_multiple_options',
        }),
      );
    });

    it('should parse file collection', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'settings',
          label: 'Settings',
          files: [],
        },
      };

      parseCollection(context, collectors);

      expect(mockParseCollectionFiles).toHaveBeenCalled();
    });

    it('should parse entry collection', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [],
        },
      };

      parseCollection(context, collectors);

      expect(mockParseFields).toHaveBeenCalled();
    });

    it('should parse entry collection storing all the entries in one file', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'members',
          label: 'Members',
          file: 'data/members.json',
          fields: [{ name: 'title', widget: 'string' }],
        },
      };

      parseCollection(context, collectors);

      expect(mockParseFields).toHaveBeenCalled();
      expect(mockParseCollectionFiles).not.toHaveBeenCalled();
      expect(mockAddMessage).not.toHaveBeenCalled();
    });

    it('should validate the `file` option of an entry collection', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'members',
          label: 'Members',
          file: 'data/members.yaml',
          fields: [],
        },
      };

      parseCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'invalid_collection_data_file',
          values: { file: 'data/members.yaml' },
        }),
      );
    });

    it('should error when collection has conflicting options (file and folder)', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'members',
          file: 'data/members.json',
          folder: 'content/members',
          fields: [],
        },
      };

      parseCollection(context, collectors);

      expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          strKey: 'invalid_collection_multiple_options',
        }),
      );
      expect(mockParseFields).not.toHaveBeenCalled();
    });

    it('should skip divider collections', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          divider: true,
        },
      };

      parseCollection(context, collectors);

      expect(mockParseFields).not.toHaveBeenCalled();
      expect(mockParseCollectionFiles).not.toHaveBeenCalled();
    });

    it('should return early on validation error', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const context = {
        cmsConfig: {},
        collection: {
          name: 'posts',
        },
      };

      parseCollection(context, collectors);

      expect(mockParseFields).not.toHaveBeenCalled();
      expect(mockParseCollectionFiles).not.toHaveBeenCalled();
    });
  });

  describe('parseCollection removed options', () => {
    /**
     * Parse a collection with the given extra options.
     * @param {Record<string, any>} options Collection options.
     * @returns {Promise<{ collection: any, collectors: any }>} Parsed collection and collectors.
     */
    const parse = async (options) => {
      const { parseCollection } = await import('.');
      const collection = /** @type {any} */ ({ name: 'posts', label: 'Posts', ...options });
      const collectors = createCollectors();

      parseCollection({ cmsConfig: /** @type {any} */ ({}), collection }, collectors);

      return { collection, collectors };
    };

    it.each([
      ['an entry collection', { folder: 'posts', fields: [] }],
      ['a file collection', { files: [] }],
    ])('should check the removed options in %s', async (_label, options) => {
      const { collection, collectors } = await parse(options);

      expect(mockCheckUnsupportedOptions).toHaveBeenCalledWith({
        UNSUPPORTED_OPTIONS: REMOVED_COLLECTION_OPTIONS,
        config: collection,
        context: { cmsConfig: {}, collection },
        collectors,
      });
    });
  });

  describe('parseCollection i18n option', () => {
    it('should warn when a collection has the i18n option without site-level i18n', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      parseCollection(
        {
          cmsConfig: /** @type {any} */ ({}),
          collection: /** @type {any} */ ({
            name: 'posts',
            folder: 'content/posts',
            i18n: true,
            fields: [{ name: 'title', widget: 'string' }],
          }),
        },
        collectors,
      );

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'warning', strKey: 'i18n_not_configured' }),
      );
    });

    it('should check the i18n option of a file collection too', async () => {
      const { parseCollection } = await import('.');
      const collectors = createCollectors();

      parseCollection(
        {
          cmsConfig: /** @type {any} */ ({ i18n: { locales: ['en'], default_locale: 'en' } }),
          collection: /** @type {any} */ ({
            name: 'settings',
            files: [],
            i18n: { default_locale: 'fr' },
          }),
        },
        collectors,
      );

      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'i18n_invalid_default_locale',
          values: { locale: 'fr' },
        }),
      );
    });
  });

  describe('parseCollections', () => {
    it('should error when no collections or singletons', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();
      /** @type {any} */
      const config = {};

      parseCollections(config, collectors);

      expect(collectors.errors.size).toBeGreaterThan(0);
    });

    it('should parse collections array', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [],
          },
        ],
      };

      parseCollections(config, collectors);

      expect(mockCheckName).toHaveBeenCalled();
    });

    it('should skip collection dividers', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [
          {
            divider: true,
          },
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [],
          },
        ],
      };

      parseCollections(config, collectors);

      // Only one collection should be checked (divider is skipped)
      expect(mockCheckName).toHaveBeenCalledTimes(1);
    });

    it('should parse singletons collection', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        singletons: [
          {
            name: 'general',
            file: 'content/settings/general.yaml',
            fields: [],
          },
        ],
      };

      parseCollections(config, collectors);

      expect(mockParseCollectionFiles).toHaveBeenCalled();
    });

    it('should validate collection names', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      mockCheckName.mockReturnValueOnce(false);

      /** @type {any} */
      const config = {
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [],
          },
        ],
      };

      parseCollections(config, collectors);

      // Collection should not be parsed due to checkName returning false
      expect(mockParseFields).not.toHaveBeenCalled();
    });

    it('should handle both collections and singletons', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [
          {
            name: 'posts',
            label: 'Posts',
            folder: 'content/posts',
            fields: [],
          },
        ],
        singletons: [
          {
            name: 'general',
            file: 'content/settings/general.yaml',
            fields: [],
          },
        ],
      };

      parseCollections(config, collectors);

      expect(mockCheckName).toHaveBeenCalled();
      expect(mockParseCollectionFiles).toHaveBeenCalled();
    });

    it('should not error when at least one collection is visible', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [
          { name: 'pages', label: 'Pages', folder: 'content/pages', fields: [], hide: true },
          { name: 'posts', label: 'Posts', folder: 'content/posts', fields: [] },
        ],
      };

      parseCollections(config, collectors);

      expect(collectors.errors).not.toContain('config.error.no_visible_collection');
    });

    it('should error when the only collection is hidden', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [
          { name: 'posts', label: 'Posts', folder: 'content/posts', fields: [], hide: true },
        ],
      };

      parseCollections(config, collectors);

      expect(collectors.errors).toContain('config.error.no_visible_collection');
    });

    it('should error when all the collections are hidden', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [
          { name: 'pages', label: 'Pages', folder: 'content/pages', fields: [], hide: true },
          { name: 'posts', label: 'Posts', folder: 'content/posts', fields: [], hide: true },
        ],
      };

      parseCollections(config, collectors);

      expect(collectors.errors).toContain('config.error.no_visible_collection');
    });

    it('should error when the collections list contains dividers only', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();
      /** @type {any} */
      const config = { collections: [{ divider: true }] };

      parseCollections(config, collectors);

      expect(collectors.errors).toContain('config.error.no_visible_collection');
    });

    it('should error when the collections list is empty', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();
      /** @type {any} */
      const config = { collections: [], singletons: [] };

      parseCollections(config, collectors);

      expect(collectors.errors).toContain('config.error.no_visible_collection');
    });

    it('should error when every singleton is on the Administration page', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [],
        singletons: [
          { name: 'site', file: 'site.yml', fields: [], admin: true },
          { divider: true },
        ],
      };

      parseCollections(config, collectors);

      expect(collectors.errors).toContain('config.error.no_visible_collection');
    });

    it('should not error when hidden collections are accompanied by singletons', async () => {
      const { parseCollections } = await import('.');
      const collectors = createCollectors();

      /** @type {any} */
      const config = {
        collections: [
          { name: 'posts', label: 'Posts', folder: 'content/posts', fields: [], hide: true },
        ],
        singletons: [{ name: 'general', file: 'content/settings/general.yaml', fields: [] }],
      };

      parseCollections(config, collectors);

      expect(collectors.errors).not.toContain('config.error.no_visible_collection');
    });
  });
});
