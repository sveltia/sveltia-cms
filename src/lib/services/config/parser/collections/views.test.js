import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createCollectors } from '$lib/test/config-parser';

import { checkViewOptions } from './views';

/**
 * @import { Field } from '$lib/types/public';
 */

const { mockAddMessage, mockCheckName } = vi.hoisted(() => ({
  mockAddMessage: vi.fn(),
  mockCheckName: vi.fn((/** @type {any} */ _args) => true),
}));

vi.mock('$lib/services/config/parser/utils/validator', () => ({
  addMessage: mockAddMessage,
  checkName: mockCheckName,
}));

/**
 * Call {@link checkViewOptions} with the given collection options.
 * @param {Record<string, any>} collection Partial collection config.
 * @param {Record<string, any>} [cmsConfig] Partial site config.
 */
const check = (collection, cmsConfig = {}) => {
  checkViewOptions(
    /** @type {any} */ ({ cmsConfig, collection: { name: 'posts', ...collection } }),
    createCollectors(),
  );
};

/** @type {Field[]} */
const fields = [
  { name: 'title', label: 'Title', widget: 'string' },
  {
    name: 'author',
    label: 'Author',
    widget: 'object',
    fields: [{ name: 'name', label: 'Name', widget: 'string' }],
  },
  {
    name: 'images',
    label: 'Images',
    widget: 'list',
    fields: [
      { name: 'src', label: 'Source', widget: 'image' },
      { name: 'alt', label: 'Alt Text', widget: 'string' },
    ],
  },
  {
    name: 'thumbnail',
    label: 'Thumbnail',
    widget: 'list',
    field: { name: 'src', label: 'Source', widget: 'image' },
  },
  {
    name: 'blocks',
    label: 'Blocks',
    widget: 'list',
    types: [
      {
        name: 'heading',
        label: 'Heading',
        widget: 'object',
        fields: [{ name: 'text', label: 'Text', widget: 'string' }],
      },
      {
        name: 'image',
        label: 'Image',
        widget: 'object',
        fields: [{ name: 'src', label: 'Source', widget: 'image' }],
      },
    ],
  },
];

describe('Test checkViewOptions()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should accept search fields, the summary, slug and canonical slug key', () => {
    check(
      {
        fields,
        i18n: true,
        search_fields: [
          'title',
          'fields.title',
          'author.name',
          'images.*.alt',
          '_summary',
          'slug',
          'translationKey',
        ],
      },
      { i18n: { structure: 'single_file', locales: ['en', 'fr'] } },
    );

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should add an error for an undefined search field', () => {
    check({ fields, search_fields: ['title', 'category'] });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        strKey: 'option_field_not_found',
        values: { option: 'search_fields', name: 'category' },
      }),
    );
  });

  it('should leave a `search_fields` value that is not a list to the schema', () => {
    check({ fields, search_fields: 'category' });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should skip validation when the collection has no fields', () => {
    check({
      fields: [],
      sortable_fields: ['nonexistent'],
      view_groups: [{ field: 'nonexistent' }],
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should accept sortable fields defined in the collection', () => {
    check({ fields, sortable_fields: ['title', 'author.name', 'images.0.src'] });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should add an error for an undefined sortable field', () => {
    check({ fields, sortable_fields: ['title', 'category'] });

    expect(mockAddMessage).toHaveBeenCalledTimes(1);
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'invalid_sortable_field',
        values: { name: 'category' },
      }),
    );
  });

  it('should validate sortable fields in the object format, including the default field', () => {
    check({
      fields,
      sortable_fields: { fields: ['title'], default: { field: 'title', direction: 'descending' } },
    });

    expect(mockAddMessage).not.toHaveBeenCalled();

    check({
      fields,
      sortable_fields: { fields: ['title'], default: { field: 'published_date' } },
    });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        strKey: 'invalid_sortable_field',
        values: { name: 'published_date' },
      }),
    );
  });

  it('should validate sortable fields in the Decap CMS object format', () => {
    check({
      fields,
      sortable_fields: ['title', { field: 'author.name', label: 'Author', default_sort: 'desc' }],
    });

    expect(mockAddMessage).not.toHaveBeenCalled();

    check({ fields, sortable_fields: ['title', { field: 'published_date', default_sort: true }] });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        strKey: 'invalid_sortable_field',
        values: { name: 'published_date' },
      }),
    );
  });

  it('should add an error when more than one sortable field has `default_sort`', () => {
    check({
      fields,
      sortable_fields: [
        { field: 'title', default_sort: 'asc' },
        { field: 'author.name', default_sort: false },
        { field: 'images.0.src', default_sort: 'desc' },
      ],
    });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ strKey: 'multiple_sortable_field_defaults' }),
    );
  });

  it('should accept entry metadata and internal sort keys', () => {
    check({
      fields,
      sortable_fields: ['slug', 'commit_author', 'commit_date', '_summary', '_manual'],
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should accept the reorder field, which may not be defined under the fields', () => {
    check({ fields, reorder: true, sortable_fields: ['title', 'order'] });
    check({ fields, reorder: { key: 'weight' }, sortable_fields: ['weight'] });

    expect(mockAddMessage).not.toHaveBeenCalled();

    check({ fields, sortable_fields: ['order'] });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ strKey: 'invalid_sortable_field', values: { name: 'order' } }),
    );
  });

  it('should accept the canonical slug key when i18n is enabled', () => {
    const cmsConfig = { i18n: { locales: ['en', 'fr'] } };

    check(
      {
        fields,
        i18n: true,
        sortable_fields: ['translationKey'],
        view_groups: [{ label: 'Key', field: 'translationKey' }],
        view_filters: [{ label: 'Key', field: 'translationKey', pattern: '^post-' }],
      },
      cmsConfig,
    );

    check(
      {
        fields,
        i18n: { canonical_slug: { key: 'translation_id' } },
        sortable_fields: ['translation_id'],
        view_groups: [{ label: 'Key', field: 'translation_id' }],
        view_filters: [{ label: 'Key', field: 'translation_id', pattern: '^post-' }],
      },
      cmsConfig,
    );

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should report the canonical slug key when i18n is not enabled for the collection', () => {
    check(
      {
        fields,
        sortable_fields: ['translationKey'],
        view_groups: [{ label: 'Key', field: 'translationKey' }],
        view_filters: [{ label: 'Key', field: 'translationKey', pattern: '^post-' }],
      },
      { i18n: { locales: ['en', 'fr'] } },
    );

    expect(mockAddMessage).toHaveBeenCalledTimes(3);

    ['sortable', 'view_group', 'view_filter'].forEach((type) => {
      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: `invalid_${type}_field`,
          values: { name: 'translationKey' },
        }),
      );
    });
  });

  it('should accept table columns defined in the collection', () => {
    check({
      fields,
      table_columns: ['title', 'author.name', { field: 'images.0.src', label: 'Image' }],
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should add an error for an undefined table column field', () => {
    check({ fields, table_columns: ['title', 'category', { field: 'tags', label: 'Tags' }] });

    expect(mockAddMessage).toHaveBeenCalledTimes(2);
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'invalid_table_column_field',
        values: { option: 'table_columns', name: 'category' },
      }),
    );
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'invalid_table_column_field',
        values: { option: 'table_columns', name: 'tags' },
      }),
    );
  });

  it('should add an error for an undefined summary field', () => {
    check({ fields, summary_fields: ['summary', 'title', 'category'] });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        strKey: 'invalid_table_column_field',
        values: { option: 'summary_fields', name: 'category' },
      }),
    );
  });

  it('should accept entry metadata keys and the canonical slug key as table columns', () => {
    check(
      {
        fields,
        i18n: true,
        table_columns: ['slug', { field: 'commit_author' }, 'commit_date', 'translationKey'],
        summary_fields: ['category'],
      },
      { i18n: { locales: ['en', 'fr'] } },
    );

    check({ fields, summary_fields: ['summary', 'slug', 'commit_author', 'commit_date'] });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should check the field references in a template column like a summary template', () => {
    check({
      fields,
      table_columns: [
        '{{locales}}',
        '{{dirname}}/{{filename}}.{{extension}}',
        '{{fields.author.name}} ({{commit_date}})',
        { field: '{{missing | upper}}', label: 'Missing' },
      ],
    });

    expect(mockAddMessage).toHaveBeenCalledOnce();
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'option_field_not_found',
        values: { option: 'table_columns', name: 'missing' },
      }),
    );
  });

  it('should accept the entry summary column in `table_columns`', () => {
    check({ fields, table_columns: ['_summary', { field: '_summary', label: 'Summary' }] });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should ignore table columns that are not non-empty strings', () => {
    check({ fields, table_columns: ['', 1, null, { label: 'No Field' }, { field: '' }] });
    check({ fields, summary_fields: ['', 1] });
    check({ fields, table_columns: 'title', summary_fields: 'title' });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should ignore an invalid sortable fields configuration', () => {
    check({ fields, sortable_fields: 'title' });
    check({ fields, sortable_fields: [''] });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should validate view groups in both formats', () => {
    check({ fields, view_groups: [{ label: 'Author', field: 'author.name' }] });
    check({
      fields,
      view_groups: { groups: [{ name: 'slugs', label: 'Slugs', field: 'slug' }] },
    });

    expect(mockAddMessage).not.toHaveBeenCalled();

    check({ fields, view_groups: [{ label: 'Year', field: 'date', pattern: '\\d{4}' }] });
    check({ fields, view_groups: { groups: [{ name: 'years', label: 'Year', field: 'date' }] } });

    expect(mockAddMessage).toHaveBeenCalledTimes(2);
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'invalid_view_group_field',
        values: { name: 'date' },
      }),
    );
  });

  it('should validate view filters in both formats', () => {
    check({ fields, view_filters: [{ label: 'Titled', field: 'title', pattern: '.' }] });
    check({
      fields,
      view_filters: {
        filters: [{ name: 'titled', label: 'Titled', field: 'title', pattern: '.' }],
      },
    });

    expect(mockAddMessage).not.toHaveBeenCalled();

    check({ fields, view_filters: [{ label: 'Drafts', field: 'draft', pattern: true }] });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        strKey: 'invalid_view_filter_field',
        values: { name: 'draft' },
      }),
    );
  });

  it('should accept a view filter or group with a comparison option', () => {
    check({
      fields,
      view_groups: [{ label: 'Recent', field: 'title', gte: '{{year}}' }],
      view_filters: [
        { label: 'Upcoming', field: 'title', gte: '{{today}}' },
        { label: 'Some', field: 'title', in: ['a', 'b'] },
        { label: 'Range', field: 'title', pattern: '^2', lt: '3' },
        { label: 'Untitled', field: 'title', empty: true },
      ],
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should report a fixed filter without a label', () => {
    check({
      fields,
      // A group without a pattern groups the entries by the field value
      view_groups: [{ field: 'title' }],
      view_filters: [
        { field: 'title', pattern: '.' },
        { field: 'title' },
        { field: 'title', gte: '{{today}}' },
        { label: '', field: 'title', pattern: true },
        'invalid',
      ],
    });

    expect(mockAddMessage).toHaveBeenCalledTimes(2);
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'missing_view_filter_label',
        values: { count: '1' },
      }),
    );
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'missing_view_filter_label',
        values: { count: '3' },
      }),
    );
  });

  it('should accept a value filter for a supported field', () => {
    const valueFields = [
      { name: 'title' },
      { name: 'featured', widget: 'boolean' },
      { name: 'author', widget: 'relation', collection: 'authors' },
      { name: 'category', widget: 'select', options: ['a'] },
      { name: 'tags', widget: 'list' },
      { name: 'meta', widget: 'object', fields: [{ name: 'kind', widget: 'string' }] },
    ];

    const filters = ['title', 'featured', 'author', 'category', 'tags', 'meta.kind'].map(
      (field) => ({ field }),
    );

    check({ fields: valueFields, view_filters: filters });
    check({
      fields: valueFields,
      view_filters: {
        filters: filters.map((filter) => ({ ...filter, name: filter.field.replace('.', '_') })),
      },
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should report a value filter for an unsupported field', () => {
    check({
      fields,
      view_filters: [{ field: 'author' }, { field: 'images' }, { field: 'thumbnail' }],
    });

    expect(mockAddMessage.mock.calls.map(([{ strKey, values }]) => [strKey, values])).toEqual([
      ['unsupported_view_filter_field', { name: 'author' }],
      ['unsupported_view_filter_field', { name: 'images' }],
      ['unsupported_view_filter_field', { name: 'thumbnail' }],
    ]);
  });

  it('should report a value filter for a subfield without a single value', () => {
    const nestedFields = [
      { name: 'authors', widget: 'list', fields: [{ name: 'name' }] },
      { name: 'tags', widget: 'select', multiple: true, options: ['a'] },
      { name: 'cta', widget: 'object', types: [{ name: 'button', fields: [{ name: 'label' }] }] },
      { name: 'meta', widget: 'object', fields: [{ name: 'kind' }] },
    ];

    check({
      fields: nestedFields,
      view_filters: ['authors.*.name', 'authors.name', 'tags.*', 'cta.label'].map((field) => ({
        field,
      })),
    });

    expect(mockAddMessage.mock.calls.map(([{ strKey, values }]) => [strKey, values.name])).toEqual([
      ['unsupported_view_filter_field', 'authors.*.name'],
      ['unsupported_view_filter_field', 'authors.name'],
      ['unsupported_view_filter_field', 'tags.*'],
      ['unsupported_view_filter_field', 'cta.label'],
    ]);

    mockAddMessage.mockClear();
    check({
      fields: nestedFields,
      view_filters: [{ field: 'authors.0.name' }, { field: 'meta.kind' }],
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should report a value filter for a special key', () => {
    const keys = ['slug', 'commit_author', 'commit_date', '_locales', 'translationKey'];

    check(
      { fields, i18n: true, view_filters: keys.map((field) => ({ field })) },
      { i18n: { locales: ['en', 'fr'] } },
    );

    expect(mockAddMessage.mock.calls.map(([{ strKey, values }]) => [strKey, values.name])).toEqual(
      keys.map((key) => ['unsupported_view_filter_field', key]),
    );
  });

  it('should only report a value filter for a nonexistent field as such', () => {
    check({ fields, view_filters: [{ field: 'draft' }, { field: '_locales' }] });

    expect(mockAddMessage.mock.calls.map(([{ strKey, values }]) => [strKey, values.name])).toEqual([
      ['invalid_view_filter_field', 'draft'],
      ['invalid_view_filter_field', '_locales'],
    ]);
  });

  it('should report a default that names a value filter', () => {
    check({
      fields,
      // A group without a pattern can be the default
      view_groups: { groups: [{ name: 'title', field: 'title' }], default: 'title' },
      view_filters: { filters: [{ name: 'title', field: 'title' }], default: 'title' },
    });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        strKey: 'unsupported_view_filter_default',
        values: { name: 'title' },
      }),
    );
  });

  it('should ignore a view option without a valid field', () => {
    check({
      fields,
      view_groups: [{ label: 'Empty' }, { label: 'Invalid', field: 123 }, 'invalid'],
      view_filters: { filters: [{ label: 'Empty', pattern: 'x' }] },
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should check the name of each option in the object format', () => {
    check({
      fields,
      view_groups: {
        groups: [
          { name: 'categories', label: 'Categories', field: 'title' },
          { name: 'categories', label: 'Categories', field: 'title' },
        ],
      },
    });

    expect(mockCheckName).toHaveBeenCalledTimes(2);

    expect(mockCheckName).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ name: 'categories', index: 0, strKeyBase: 'view_group_name' }),
    );

    expect(mockCheckName).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ name: 'categories', index: 1, strKeyBase: 'view_group_name' }),
    );

    // The same name counter must be shared between the options, so the duplicate can be detected
    expect(mockCheckName.mock.calls[1][0].nameCounts).toBe(
      mockCheckName.mock.calls[0][0].nameCounts,
    );
  });

  it('should require a name in the object format only', () => {
    check({ fields, view_filters: { filters: [{ label: 'Titled', field: 'title' }] } });

    expect(mockCheckName).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: undefined,
        index: 0,
        strKeyBase: 'view_filter_name',
        required: true,
      }),
    );

    mockCheckName.mockClear();

    // A name is optional in the array format, so a missing one isn’t reported
    check({
      fields,
      view_filters: [
        { label: 'Titled', field: 'title' },
        { name: 'authored', label: 'Authored', field: 'author.name' },
      ],
    });

    expect(mockCheckName).toHaveBeenCalledTimes(2);
    expect(mockCheckName).toHaveBeenLastCalledWith(
      expect.objectContaining({
        name: 'authored',
        index: 1,
        strKeyBase: 'view_filter_name',
        required: false,
      }),
    );
  });

  it('should accept a default that names a group or filter in the object format', () => {
    check({
      fields,
      view_groups: { groups: [{ name: 'by_author', field: 'author.name' }], default: 'by_author' },
      view_filters: {
        filters: [{ name: 'titled', label: 'Titled', field: 'title', pattern: '.' }],
        default: 'titled',
      },
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should add an error for a default that names no group or filter', () => {
    check({
      fields,
      view_groups: { groups: [{ name: 'by_author', field: 'author.name' }], default: 'by_title' },
      view_filters: {
        filters: [{ name: 'titled', label: 'Titled', field: 'title', pattern: '.' }],
        default: 'drafts',
      },
    });

    expect(mockAddMessage).toHaveBeenCalledTimes(2);
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'invalid_view_group_default',
        values: { name: 'by_title' },
      }),
    );
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'invalid_view_filter_default',
        values: { name: 'drafts' },
      }),
    );
  });

  it('should leave a default of the wrong type or none to the schema', () => {
    check({
      fields,
      view_groups: { groups: [{ name: 'by_author', field: 'author.name' }] },
      view_filters: {
        filters: [{ name: 'titled', label: 'Titled', field: 'title', pattern: '.' }],
        default: 1,
      },
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should accept the `_locales` key in view groups and filters when i18n is enabled', () => {
    check(
      {
        fields,
        i18n: true,
        view_groups: [{ label: 'Languages', field: '_locales' }],
        view_filters: [{ label: 'English', field: '_locales', eq: 'en' }],
      },
      { i18n: { locales: ['en', 'fr'] } },
    );

    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  it('should report the `_locales` key when i18n is not enabled for the collection', () => {
    check(
      {
        fields,
        view_groups: [{ label: 'Languages', field: '_locales' }],
        view_filters: [{ label: 'English', field: '_locales', eq: 'en' }],
      },
      { i18n: { locales: ['en', 'fr'] } },
    );

    expect(mockAddMessage).toHaveBeenCalledTimes(2);

    ['view_group', 'view_filter'].forEach((type) => {
      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: `invalid_${type}_field`,
          values: { name: '_locales' },
        }),
      );
    });
  });

  it('should reject the `_locales` key in sortable fields and table columns', () => {
    check(
      { fields, i18n: true, sortable_fields: ['_locales'], table_columns: ['_locales'] },
      { i18n: { locales: ['en', 'fr'] } },
    );

    expect(mockAddMessage).toHaveBeenCalledTimes(2);
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({ strKey: 'invalid_sortable_field', values: { name: '_locales' } }),
    );
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'invalid_table_column_field',
        values: { option: 'table_columns', name: '_locales' },
      }),
    );
  });

  it('should check the field references in template keys like a summary template', () => {
    check({
      fields,
      sortable_fields: [
        '{{dirname}}',
        { field: '{{fields.author.name}}', default_sort: true },
        '{{missing_sort}}',
      ],
      view_groups: [
        { label: 'Folder', field: '{{dirname}}' },
        { label: 'Group', field: "{{missing_group | date('YYYY')}}" },
      ],
      view_filters: [{ label: 'Filter', field: '{{missing_filter}}', pattern: 'a' }],
    });

    expect(mockAddMessage).toHaveBeenCalledTimes(3);
    [
      ['sortable_fields', 'missing_sort'],
      ['view_groups', 'missing_group'],
      ['view_filters', 'missing_filter'],
    ].forEach(([option, name]) => {
      expect(mockAddMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          strKey: 'option_field_not_found',
          values: { option, name },
        }),
      );
    });
  });

  it('should check the template keys of the Static CMS format', () => {
    check({
      fields,
      sortable_fields: { fields: ['{{filename}}'], default: { field: '{{missing}}' } },
    });

    expect(mockAddMessage).toHaveBeenCalledOnce();
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'option_field_not_found',
        values: { option: 'sortable_fields', name: 'missing' },
      }),
    );
  });

  it('should report a value filter with a template', () => {
    check({ fields, view_filters: [{ field: '{{dirname}}' }] });

    expect(mockAddMessage).toHaveBeenCalledOnce();
    expect(mockAddMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        strKey: 'unsupported_view_filter_field',
        values: { name: '{{dirname}}' },
      }),
    );
  });
});
