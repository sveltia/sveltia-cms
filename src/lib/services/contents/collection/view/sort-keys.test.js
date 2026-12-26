import { describe, expect, test, vi } from 'vitest';

import { allEntries } from '$lib/services/contents';
import { selectedCollection } from '$lib/services/contents/collection';
import { getFolderView } from '$lib/services/contents/collection/nested/folder-options';

import {
  DEFAULT_SORT_KEYS,
  getDefaultSortKeys,
  getSortConfig,
  getSortKeyLabel,
  getSortKeyType,
  resolveSortFieldKey,
  sortKeys,
  SPECIAL_SORT_KEY_TYPES,
  SPECIAL_SORT_KEYS,
} from './sort-keys';

/**
 * @import { InternalEntryCollection } from '$lib/types/private';
 */

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ locale: 'en' }),
);

vi.mock('$lib/services/config');
vi.mock('$lib/services/contents', () => ({ allEntries: { current: [] } }));
vi.mock('$lib/services/contents/collection', () => ({
  selectedCollection: { current: undefined },
}));

vi.mock('$lib/services/contents/collection/predicates', () => ({
  isArrayFileCollection: vi.fn((collection) => !!collection?._file?.arrayFile),
  isEntryCollection: vi.fn((collection) => typeof collection?.folder === 'string'),
}));
vi.mock('$lib/services/contents/entry/fields');

describe('Test getSortConfig()', async () => {
  const { getField } = await import('$lib/services/contents/entry/fields');

  // Mock getField to return field configs for the tests
  vi.mocked(getField).mockImplementation(({ collectionName, keyPath }) => {
    if (collectionName === 'posts') {
      switch (keyPath) {
        case 'title':
          return { name: 'title', widget: 'string' };
        case 'id':
          return { name: 'id', widget: 'string' };
        case 'date':
          return { name: 'date', widget: 'datetime' };
        case 'description':
          return { name: 'description', widget: 'text' };
        case 'author':
          return { name: 'author', widget: 'string' };
        case 'name':
          return { name: 'name', widget: 'string' };
        case 'author.name':
          return { name: 'name', widget: 'string' };
        case 'author.email':
          return { name: 'email', widget: 'string' };
        case 'custom_id':
          return { name: 'custom_id', widget: 'string' };
        case 'order':
          return { name: 'order', widget: 'number' };
        default:
          return undefined;
      }
    }

    return undefined;
  });

  /** @type {InternalEntryCollection} */
  const collectionBase = {
    name: 'posts',
    _type: 'entry',
    folder: 'content/posts',
    _i18n: {
      i18nEnabled: false,
      allLocales: ['_default'],
      initialLocales: ['_default'],
      defaultLocale: '_default',
      structure: 'single_file',
      structureMap: {
        i18nSingleFile: false,
        i18nSingleFileDefaultRoot: false,
        i18nMultiFile: false,
        i18nMultiFolder: false,
        i18nMultiRootFolder: false,
      },
      canonicalSlug: { key: 'translationKey', value: '{{slug}}' },
      omitDefaultLocaleFromFilePath: false,
      omitDefaultLocaleFromPreviewPath: false,
      fallbackPlaceholders: false,
    },
    _file: {
      extension: 'json',
      format: 'json',
    },
    _thumbnailFieldNames: [],
    fields: [
      { name: 'title', widget: 'string' },
      { name: 'id', widget: 'string' },
      { name: 'date', widget: 'datetime' },
      { name: 'description', widget: 'text' },
    ],
  };

  // @ts-ignore
  (await import('$lib/services/config')).cmsConfig = {
    current: {
      backend: { name: 'github' },
      media_folder: 'static/uploads',
      collections: [{ ...collectionBase }],
    },
  };

  test('sortable_fields not defined', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          identifier_field: 'id',
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['id', 'title', 'name', 'date', 'author', 'description'],
      default: { key: 'id', order: 'ascending' },
    });
  });

  test('simple sortable_fields', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'date'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('advanced sortable_fields', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: {
            fields: ['title', 'date'],
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'title', order: 'ascending' },
    });
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: {
            fields: ['title', 'date'],
            default: { field: 'date', direction: 'descending' },
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'date', order: 'descending' },
    });
  });

  test('Decap CMS sortable_fields with objects', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: [
            'title',
            { field: 'date', label: 'Publish date', default_sort: 'desc' },
            { field: 'description' },
          ],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toStrictEqual({
      keys: ['title', 'date', 'description'],
      labels: { date: 'Publish date' },
      default: { key: 'date', order: 'descending' },
    });
  });

  test('does not modify the configured sortable_fields', () => {
    const simpleFields = ['title'];
    const advancedFields = ['title'];

    [{ sortable_fields: simpleFields }, { sortable_fields: { fields: advancedFields } }].forEach(
      (options) => {
        const collection = { ...collectionBase, ...options, summary: '{{title}}' };

        getSortConfig({ collection, isCommitAuthorAvailable: true, isCommitDateAvailable: true });
        getSortConfig({ collection, isCommitAuthorAvailable: true, isCommitDateAvailable: true });
      },
    );

    expect(simpleFields).toEqual(['title']);
    expect(advancedFields).toEqual(['title']);
  });

  test('handles special sort keys', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'slug', 'commit_author', 'commit_date'],
        },
        isCommitAuthorAvailable: true,
        isCommitDateAvailable: true,
      }),
    ).toEqual({
      keys: ['title', 'slug', 'commit_author', 'commit_date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles the canonical slug key', () => {
    const args = { isCommitAuthorAvailable: false, isCommitDateAvailable: false };
    const i18n = { ...collectionBase._i18n, i18nEnabled: true, allLocales: ['en', 'fr'] };

    // Part of the content when i18n is enabled, even though it’s not a field
    expect(
      getSortConfig({
        ...args,
        collection: {
          ...collectionBase,
          _i18n: i18n,
          sortable_fields: ['title', 'translationKey'],
        },
      }),
    ).toEqual({
      keys: ['title', 'translationKey'],
      default: { key: 'title', order: 'ascending' },
    });

    // A custom key
    expect(
      getSortConfig({
        ...args,
        collection: {
          ...collectionBase,
          _i18n: { ...i18n, canonicalSlug: { key: 'translation_id', value: '{{slug}}' } },
          sortable_fields: ['title', 'translationKey', 'translation_id'],
        },
      }),
    ).toEqual({
      keys: ['title', 'translation_id'],
      default: { key: 'title', order: 'ascending' },
    });

    // Not part of the content when i18n is disabled
    expect(
      getSortConfig({
        ...args,
        collection: { ...collectionBase, sortable_fields: ['title', 'translationKey'] },
      }),
    ).toEqual({
      keys: ['title'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('skips adding commit_date when date is already in default sort keys', () => {
    // When isCommitDateAvailable=true but 'date' is in the default keys already,
    // the inner `if (!keys.includes('date') && !hasCommitDateKey)` block is skipped
    // (covers line 149: closing brace of the inner if)
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // No sortable_fields → uses DEFAULT_SORT_KEYS which includes 'date'
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: true,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('adds the commit date and author when the default `date` and `author` keys aren’t fields', () => {
    // The `pages` collection has none of the default fields, which used to hide the commit options
    expect(
      getSortConfig({
        collection: { ...collectionBase, name: 'pages' },
        isCommitAuthorAvailable: true,
        isCommitDateAvailable: true,
      }),
    ).toEqual({
      keys: ['commit_author', 'commit_date'],
      default: { key: 'commit_author', order: 'ascending' },
    });
  });

  test('filters out invalid field names', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'nonexistent_field', 'date', 'invalid_field'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles empty sortable_fields array', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: [],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: [],
      default: { key: undefined, order: undefined },
    });
  });

  test('handles duplicate field names', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'date', 'title', 'description', 'date'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles advanced sortable_fields with invalid fields array', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // @ts-expect-error - Testing invalid input
          sortable_fields: {
            fields: 'invalid', // Should be an array
            default: { field: 'title', direction: 'ascending' },
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: [],
      default: { key: undefined, order: undefined },
    });
  });

  test('handles advanced sortable_fields with missing fields property', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // @ts-expect-error - Testing invalid input
          sortable_fields: {
            default: { field: 'title', direction: 'ascending' },
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: [],
      default: { key: undefined, order: undefined },
    });
  });

  test('handles various default direction values', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: {
            fields: ['title', 'date'],
            default: { field: 'date', direction: 'descending' },
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'date', order: 'descending' },
    });

    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: {
            fields: ['title', 'date'],
            default: { field: 'date', direction: 'Descending' },
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'date', order: 'descending' },
    });

    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: {
            fields: ['title', 'date'],
            default: { field: 'date', direction: 'ascending' },
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'date', order: 'ascending' },
    });

    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // @ts-expect-error - Testing invalid direction value
          sortable_fields: {
            fields: ['title', 'date'],
            default: { field: 'date', direction: 'invalid' },
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'date', order: 'ascending' },
    });
  });

  test('handles default field not in sortable fields', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: {
            fields: ['title', 'date'],
            default: { field: 'nonexistent', direction: 'ascending' },
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles invalid default object', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // @ts-expect-error - Testing invalid input
          sortable_fields: {
            fields: ['title', 'date'],
            default: 'invalid', // Should be an object
          },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles identifier_field with custom sortable_fields', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          identifier_field: 'id',
          sortable_fields: ['title', 'date'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles collection without any valid fields', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          fields: [], // No fields defined
          sortable_fields: ['title', 'date'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles nested field key paths', () => {
    const collectionWithNestedFields = {
      ...collectionBase,
      fields: [
        { name: 'title', widget: 'string' },
        {
          name: 'author',
          widget: 'object',
          fields: [
            { name: 'name', widget: 'string' },
            { name: 'email', widget: 'string' },
          ],
        },
      ],
    };

    expect(
      getSortConfig({
        collection: {
          ...collectionWithNestedFields,
          sortable_fields: ['title', 'author.name', 'author.email'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'author.name', 'author.email'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles mixed valid and invalid nested fields', () => {
    const collectionWithNestedFields = {
      ...collectionBase,
      fields: [
        { name: 'title', widget: 'string' },
        {
          name: 'author',
          widget: 'object',
          fields: [{ name: 'name', widget: 'string' }],
        },
      ],
    };

    expect(
      getSortConfig({
        collection: {
          ...collectionWithNestedFields,
          sortable_fields: ['title', 'author.name', 'author.invalid', 'invalid.field'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'author.name'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles collection with only special keys', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['slug', 'commit_author', 'commit_date'],
        },
        isCommitAuthorAvailable: true,
        isCommitDateAvailable: true,
      }),
    ).toEqual({
      keys: ['slug', 'commit_author', 'commit_date'],
      default: { key: 'slug', order: 'ascending' },
    });
  });

  test('handles default field from DEFAULT_SORTABLE_FIELDS when custom identifier_field is invalid', () => {
    const collectionWithInvalidId = {
      ...collectionBase,
      identifier_field: 'nonexistent_field',
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'date', widget: 'datetime' },
      ],
    };

    expect(
      getSortConfig({
        collection: collectionWithInvalidId,
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles edge case with empty fields and special keys', () => {
    const collectionWithNoFields = {
      ...collectionBase,
      fields: [],
    };

    expect(
      getSortConfig({
        collection: {
          ...collectionWithNoFields,
          sortable_fields: ['slug', 'commit_author', 'invalid_field'],
        },
        isCommitAuthorAvailable: true,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['slug', 'commit_author'],
      default: { key: 'slug', order: 'ascending' },
    });
  });

  test('handles null/undefined sortable_fields', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // @ts-expect-error - Testing invalid input
          sortable_fields: null,
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });

    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: undefined,
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles boolean sortable_fields (edge case)', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // @ts-expect-error - Testing invalid input
          sortable_fields: false,
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });

    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // @ts-expect-error - Testing invalid input
          sortable_fields: true,
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: [],
      default: { key: undefined, order: undefined },
    });
  });

  test('handles number sortable_fields (edge case)', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          // @ts-expect-error - Testing invalid input
          sortable_fields: 123,
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: [],
      default: { key: undefined, order: undefined },
    });
  });

  test('filters DEFAULT_SORTABLE_FIELDS based on actual collection fields', () => {
    const collectionWithLimitedFields = {
      ...collectionBase,
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'custom_field', widget: 'string' },
      ],
    };

    expect(
      getSortConfig({
        collection: collectionWithLimitedFields,
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'], // All DEFAULT_SORTABLE_FIELDS are checked
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('identifier_field takes precedence in default fields', () => {
    const collectionWithCustomId = {
      ...collectionBase,
      identifier_field: 'custom_id',
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'custom_id', widget: 'string' },
        { name: 'date', widget: 'datetime' },
      ],
    };

    expect(
      getSortConfig({
        collection: collectionWithCustomId,
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['custom_id', 'title', 'name', 'date', 'author', 'description'],
      default: { key: 'custom_id', order: 'ascending' },
    });
  });

  test('adds commit_author when isCommitAuthorAvailable is true and author field is not present', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'name', 'date', 'description'], // no 'author' field
        },
        isCommitAuthorAvailable: true,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'description', 'commit_author'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('does not add commit_author when isCommitAuthorAvailable is true but author field is present', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'name', 'date', 'author', 'description'], // 'author' field present
        },
        isCommitAuthorAvailable: true,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('adds commit_date when isCommitDateAvailable is true and date field is not present', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'name', 'author', 'description'], // no 'date' field
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: true,
      }),
    ).toEqual({
      keys: ['title', 'name', 'author', 'description', 'commit_date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('does not add commit_date when isCommitDateAvailable is true but date field is present', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'name', 'date', 'author', 'description'], // 'date' field present
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: true,
      }),
    ).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('filters out commit fields when isCommitAuthorAvailable/isCommitDateAvailable are false', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'commit_author', 'commit_date', 'description'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('adds _summary at the beginning of keys when collection has summary template', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          summary: '{{title}} - {{slug}}',
          sortable_fields: ['title', 'date'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['_summary', 'title', 'date'],
      default: { key: '_summary', order: 'ascending' },
    });
  });

  test('does not add _summary when collection has no summary template', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'date'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'date'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('handles mixed commit fields with isCommitAuthorAvailable/isCommitDateAvailable flags', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'commit_author', 'commit_date', 'description'],
        },
        isCommitAuthorAvailable: true,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['title', 'commit_author', 'description'],
      default: { key: 'title', order: 'ascending' },
    });

    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          sortable_fields: ['title', 'commit_author', 'commit_date', 'description'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: true,
      }),
    ).toEqual({
      keys: ['title', 'commit_date', 'description'],
      default: { key: 'title', order: 'ascending' },
    });
  });

  test('prepends the _manual key and defaults to it when reorder is enabled', () => {
    expect(
      getSortConfig({
        collection: { ...collectionBase, reorder: true },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['_manual', 'title', 'name', 'date', 'author', 'description'],
      default: { key: '_manual', order: 'ascending' },
    });
  });

  test('prepends the _manual key for a collection storing the entries in one file', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          file: 'data/posts.json',
          _file: { ...collectionBase._file, arrayFile: true },
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['_manual', 'title', 'name', 'date', 'author', 'description'],
      default: { key: '_manual', order: 'ascending' },
    });
  });

  test('leaves out the commit keys for a collection storing the entries in one file', () => {
    // Every entry carries the commit of the whole file, so it doesn’t tell them apart
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          file: 'data/posts.json',
          sortable_fields: ['title', 'commit_author', 'commit_date'],
          _file: { ...collectionBase._file, arrayFile: true },
        },
        isCommitAuthorAvailable: true,
        isCommitDateAvailable: true,
      }).keys,
    ).toEqual(['_manual', 'title']);
  });

  test('replaces the default order field key with _manual when listed in sortable_fields', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          reorder: true,
          sortable_fields: ['order', 'title'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['_manual', 'title'],
      default: { key: '_manual', order: 'ascending' },
    });
  });

  test('replaces a custom order key listed in sortable_fields with _manual', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          reorder: { key: 'position' },
          sortable_fields: ['position', 'title'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['_manual', 'title'],
      default: { key: '_manual', order: 'ascending' },
    });
  });

  test('does not duplicate _manual when it is already listed in sortable_fields', () => {
    expect(
      getSortConfig({
        collection: {
          ...collectionBase,
          reorder: true,
          sortable_fields: ['_manual', 'title'],
        },
        isCommitAuthorAvailable: false,
        isCommitDateAvailable: false,
      }),
    ).toEqual({
      keys: ['_manual', 'title'],
      default: { key: '_manual', order: 'ascending' },
    });
  });
});

describe('Test exported constants and utilities', () => {
  test('DEFAULT_SORT_KEYS contains expected keys', () => {
    expect(DEFAULT_SORT_KEYS).toEqual(['title', 'name', 'date', 'author', 'description']);
    expect(Array.isArray(DEFAULT_SORT_KEYS)).toBe(true);
    expect(DEFAULT_SORT_KEYS.length).toBe(5);
  });

  test('SPECIAL_SORT_KEY_TYPES contains expected mappings', () => {
    expect(SPECIAL_SORT_KEY_TYPES).toEqual({
      slug: String,
      commit_author: String,
      commit_date: Date,
      _summary: String,
      _manual: String,
    });
    expect(Object.keys(SPECIAL_SORT_KEY_TYPES)).toHaveLength(5);
  });

  test('SPECIAL_SORT_KEYS contains keys from SPECIAL_SORT_KEY_TYPES', () => {
    expect(SPECIAL_SORT_KEYS).toEqual([
      'slug',
      'commit_author',
      'commit_date',
      '_summary',
      '_manual',
    ]);
    expect(SPECIAL_SORT_KEYS).toEqual(Object.keys(SPECIAL_SORT_KEY_TYPES));
  });
});

describe('Test getDefaultSortKeys()', () => {
  test('returns default keys when no custom ID field', () => {
    const result = getDefaultSortKeys(undefined);

    expect(result).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
    });
  });

  test('includes custom ID field at the beginning', () => {
    const result = getDefaultSortKeys('custom_id');

    expect(result).toEqual({
      keys: ['custom_id', 'title', 'name', 'date', 'author', 'description'],
      defaultKey: 'custom_id',
    });
  });

  test('avoids duplicate when custom ID field is already in defaults', () => {
    const result = getDefaultSortKeys('title');

    expect(result).toEqual({
      keys: ['title', 'name', 'date', 'author', 'description'],
      defaultKey: 'title',
    });
  });
});

describe('Test getSortKeyType()', () => {
  test('returns correct types for special sort keys', () => {
    expect(getSortKeyType({ key: 'slug', fieldConfig: undefined })).toBe(String);
    expect(getSortKeyType({ key: 'commit_author', fieldConfig: undefined })).toBe(String);
    expect(getSortKeyType({ key: 'commit_date', fieldConfig: undefined })).toBe(Date);
  });

  test('does not take a field named after an `Object.prototype` member for a special key', () => {
    const fieldConfig = { name: 'constructor', widget: 'string' };

    expect(getSortKeyType({ key: 'constructor', fieldConfig })).toBe(String);
    expect(
      getSortKeyType({ key: 'valueOf', fieldConfig: { ...fieldConfig, name: 'valueOf' } }),
    ).toBe(String);
  });

  test('returns Boolean for boolean fields', () => {
    const booleanField = { name: 'published', widget: 'boolean' };

    expect(getSortKeyType({ key: 'published', fieldConfig: booleanField })).toBe(Boolean);
  });

  test('returns Number for number fields', () => {
    const intField = { name: 'count', widget: 'number', value_type: 'int' };
    const floatField = { name: 'rating', widget: 'number', value_type: 'float' };
    const defaultNumberField = { name: 'price', widget: 'number' }; // defaults to int

    expect(getSortKeyType({ key: 'count', fieldConfig: intField })).toBe(Number);
    expect(getSortKeyType({ key: 'rating', fieldConfig: floatField })).toBe(Number);
    expect(getSortKeyType({ key: 'price', fieldConfig: defaultNumberField })).toBe(Number);
  });

  test('returns Number for a Compute field yielding a number', () => {
    /**
     * Get a Compute field configuration with the given value type.
     * @param {any} [valueType] Value type.
     * @returns {any} Field configuration.
     */
    const compute = (valueType) => ({
      name: 'total',
      widget: 'compute',
      value: '',
      value_type: valueType,
    });

    expect(getSortKeyType({ key: 'total', fieldConfig: compute('int') })).toBe(Number);
    expect(getSortKeyType({ key: 'total', fieldConfig: compute('float') })).toBe(Number);
    expect(getSortKeyType({ key: 'total', fieldConfig: compute('float/string') })).toBe(String);
    expect(getSortKeyType({ key: 'total', fieldConfig: compute() })).toBe(String);
  });

  test('returns String for string fields and unknown fields', () => {
    const stringField = { name: 'title', widget: 'string' };

    expect(getSortKeyType({ key: 'title', fieldConfig: stringField })).toBe(String);
    expect(getSortKeyType({ key: 'unknown', fieldConfig: undefined })).toBe(String);
  });

  test('returns String when field config is not found', () => {
    expect(getSortKeyType({ key: 'nonexistent', fieldConfig: undefined })).toBe(String);
  });

  test('returns String for number field with unknown value_type', () => {
    // When value_type is neither 'int' nor 'float', falls through to return String
    const unknownNumberField = {
      name: 'weird',
      widget: 'number',
      value_type: /** @type {any} */ ('string'),
    };

    expect(getSortKeyType({ key: 'weird', fieldConfig: unknownNumberField })).toBe(String);
  });
});

describe('Test resolveSortFieldKey()', () => {
  /** @type {any} */
  const collection = { name: 'faq', _type: 'entry', reorder: { key: 'weight' } };

  test('resolves _manual to a configured order field', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    vi.mocked(getField).mockReturnValueOnce({ name: 'weight', widget: 'number' });
    expect(resolveSortFieldKey(collection, '_manual')).toBe('weight');
    expect(getField).toHaveBeenCalledWith({ collectionName: 'faq', keyPath: 'weight' });
  });

  test('keeps _manual when the order field is not configured', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    vi.mocked(getField).mockReturnValueOnce(undefined);
    expect(resolveSortFieldKey(collection, '_manual')).toBe('_manual');
  });

  test('keeps _manual when reordering is not enabled', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    expect(resolveSortFieldKey({ ...collection, reorder: undefined }, '_manual')).toBe('_manual');
    expect(getField).not.toHaveBeenCalled();
  });

  test('keeps any other key', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    expect(resolveSortFieldKey(collection, 'title')).toBe('title');
    expect(getField).not.toHaveBeenCalled();
  });
});

describe('Test getSortKeyLabel()', () => {
  /** @type {any} */
  const mockCollection = {
    name: 'posts',
    _type: 'entry',
    _i18n: { defaultLocale: 'en' },
    fields: [
      { name: 'title', label: 'Post Title', widget: 'string' },
      { name: 'custom', label: 'Custom Field', widget: 'string' },
      { name: 'no_label', widget: 'string' },
    ],
  };

  test('returns localized labels for special keys', () => {
    // SPECIAL_SORT_KEYS includes 'slug', 'commit_author', 'commit_date', etc.
    // getSortKeyLabel returns _(`sort_keys.${key}`) for special keys
    const slugLabel = getSortKeyLabel({ collection: mockCollection, key: 'slug' });

    expect(typeof slugLabel).toBe('string');

    const commitAuthorLabel = getSortKeyLabel({ collection: mockCollection, key: 'commit_author' });

    expect(typeof commitAuthorLabel).toBe('string');

    const nameLabel = getSortKeyLabel({ collection: mockCollection, key: 'name' });

    expect(typeof nameLabel).toBe('string');
  });

  test('returns field label for collection fields', () => {
    expect(getSortKeyLabel({ collection: mockCollection, key: 'title' })).toBe('Post Title');
    expect(getSortKeyLabel({ collection: mockCollection, key: 'custom' })).toBe('Custom Field');
  });

  test('returns field name when label is not available', () => {
    expect(getSortKeyLabel({ collection: mockCollection, key: 'no_label' })).toBe('no_label');
    expect(getSortKeyLabel({ collection: mockCollection, key: 'nonexistent' })).toBe('nonexistent');
  });

  test('handles nested field paths', () => {
    const result = getSortKeyLabel({ collection: mockCollection, key: 'author.name' });
    // Should return something like "author – name" (depends on getField implementation)

    expect(typeof result).toBe('string');
    expect(result.includes('author')).toBe(true);
  });

  test('handles nested paths with numeric indices', () => {
    const result = getSortKeyLabel({ collection: mockCollection, key: 'tags.0.name' });

    expect(typeof result).toBe('string');
    // Numeric indices should be filtered out
    expect(result).not.toContain('0');
  });

  test('calls getField for nested field paths', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    const mockCollectionWithAuthor = /** @type {any} */ ({
      name: 'posts',
      _type: 'entry',
      folder: 'content/posts',
      fields: [
        {
          name: 'author',
          label: 'Author',
          widget: 'object',
          fields: [
            { name: 'name', label: 'Name', widget: 'string' },
            { name: 'email', label: 'Email', widget: 'string' },
          ],
        },
      ],
    });

    // Mock getField to return field configs for nested paths
    vi.mocked(getField).mockImplementation(({ collectionName, keyPath }) => {
      if (collectionName === 'posts') {
        if (keyPath === 'author') {
          return { name: 'author', label: 'Author', widget: 'object' };
        }

        if (keyPath === 'author.name') {
          return { name: 'name', label: 'Author Name', widget: 'string' };
        }

        if (keyPath === 'author.email') {
          return { name: 'email', label: 'Author Email', widget: 'string' };
        }
      }

      return undefined;
    });

    const result = getSortKeyLabel({ collection: mockCollectionWithAuthor, key: 'author.name' });

    expect(result).toContain('Author');
    expect(result).toContain('Author Name');
    expect(getField).toHaveBeenCalledWith({ collectionName: 'posts', keyPath: 'author' });
    expect(getField).toHaveBeenCalledWith({ collectionName: 'posts', keyPath: 'author.name' });
  });
});

describe('Test sortKeys state', () => {
  test('is empty when no collection is selected', () => {
    selectedCollection.current = undefined;

    expect(sortKeys.current).toEqual([]);
  });

  test('is empty for file/singleton collections', () => {
    selectedCollection.current = /** @type {any} */ ({
      name: 'settings',
      _type: 'file',
      files: [],
    });

    expect(sortKeys.current).toEqual([]);
  });

  test('lists the sort keys with labels for an entry collection', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    vi.mocked(getField).mockImplementation(({ keyPath }) =>
      keyPath === 'title' ? { name: 'title', widget: 'string' } : undefined,
    );

    /** @type {any} */
    const folderCollection = {
      name: 'posts',
      _type: 'entry',
      folder: 'content/posts',
      fields: [{ name: 'title', widget: 'string' }],
      _i18n: { i18nEnabled: false },
    };

    allEntries.current = /** @type {any[]} */ ([
      {
        id: 'posts/post-1',
        slug: 'post-1',
        commitAuthor: 'user',
        commitDate: new Date(),
        locales: { _default: { path: 'content/posts/post-1.json', content: {} } },
      },
    ]);
    selectedCollection.current = folderCollection;

    // The default `author` and `date` keys are dropped because the collection has no such fields,
    // so the commit author and date are offered instead
    expect(sortKeys.current).toEqual([
      { key: 'title', label: 'title' },
      { key: 'commit_author', label: 'sort_keys.commit_author' },
      { key: 'commit_date', label: 'sort_keys.commit_date' },
    ]);

    // Clean up
    selectedCollection.current = undefined;
    allEntries.current = [];
  });

  test('marks a Number field key as a number, so the menu words its orders for one', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    /** @type {Record<string, any>} */
    const fields = {
      title: { name: 'title', widget: 'string' },
      price: { name: 'price', label: 'Price', widget: 'number' },
      code: { name: 'code', label: 'Code', widget: 'number', value_type: 'int/string' },
    };

    vi.mocked(getField).mockImplementation(({ keyPath }) => fields[keyPath]);

    allEntries.current = [];
    selectedCollection.current = /** @type {any} */ ({
      name: 'products',
      _type: 'entry',
      folder: 'content/products',
      sortable_fields: ['title', 'price', 'code'],
      fields: Object.values(fields),
      _i18n: { i18nEnabled: false },
    });

    // A Number field saving its value as a string is sorted as a string
    expect(sortKeys.current).toEqual([
      { key: 'title', label: 'title' },
      { key: 'price', label: 'Price', type: 'number' },
      { key: 'code', label: 'Code' },
    ]);

    // Clean up
    selectedCollection.current = undefined;
  });

  test('words the manual order like a configured Number order field', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    /** @type {Record<string, any>} */
    const fields = {
      title: { name: 'title', label: 'Title', widget: 'string' },
      weight: { name: 'weight', label: 'Weight', widget: 'number' },
    };

    vi.mocked(getField).mockImplementation(({ keyPath }) => fields[keyPath]);

    allEntries.current = [];
    selectedCollection.current = /** @type {any} */ ({
      name: 'faq',
      _type: 'entry',
      folder: 'content/faq',
      reorder: { key: 'weight' },
      sortable_fields: ['weight', 'title'],
      fields: Object.values(fields),
      _i18n: { i18nEnabled: false },
    });

    // @see https://github.com/sveltia/sveltia-cms/issues/1169
    expect(sortKeys.current).toEqual([
      { key: '_manual', label: 'Weight', type: 'number' },
      { key: 'title', label: 'Title' },
    ]);

    // The order field isn’t configured
    selectedCollection.current = /** @type {any} */ ({
      name: 'faq',
      _type: 'entry',
      folder: 'content/faq',
      reorder: { key: 'position' },
      sortable_fields: ['title'],
      fields: [fields.title],
      _i18n: { i18nEnabled: false },
    });

    expect(sortKeys.current).toEqual([
      { key: '_manual', label: 'sort_keys._manual' },
      { key: 'title', label: 'Title' },
    ]);

    // Clean up
    selectedCollection.current = undefined;
  });

  test('labels the manual order with a custom label given in sortable_fields', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');
    /** @type {Record<string, any>} */
    const fields = { weight: { name: 'weight', label: 'Weight', widget: 'number' } };

    vi.mocked(getField).mockImplementation(({ keyPath }) => fields[keyPath]);

    allEntries.current = [];

    /** @type {any} */
    const collection = {
      name: 'faq',
      _type: 'entry',
      folder: 'content/faq',
      reorder: { key: 'weight' },
      sortable_fields: [{ field: 'weight', label: 'Position' }],
      fields: Object.values(fields),
      _i18n: { i18nEnabled: false },
    };

    selectedCollection.current = collection;
    expect(sortKeys.current).toEqual([{ key: '_manual', label: 'Position', type: 'number' }]);

    // A label given to `_manual` comes first
    selectedCollection.current = {
      ...collection,
      sortable_fields: [
        { field: '_manual', label: 'Custom' },
        { field: 'weight', label: 'Position' },
      ],
    };
    expect(sortKeys.current).toEqual([{ key: '_manual', label: 'Custom', type: 'number' }]);

    // Clean up
    selectedCollection.current = undefined;
  });

  test('uses the labels given in the Decap CMS format', async () => {
    const { getField } = await import('$lib/services/contents/entry/fields');

    /** @type {Record<string, any>} */
    const fields = {
      title: { name: 'title', label: 'Title', widget: 'string' },
      date: { name: 'date', label: 'Date', widget: 'datetime' },
    };

    vi.mocked(getField).mockImplementation(({ keyPath }) => fields[keyPath]);

    allEntries.current = [];
    selectedCollection.current = /** @type {any} */ ({
      name: 'posts',
      _type: 'entry',
      folder: 'content/posts',
      sortable_fields: ['title', { field: 'date', label: 'Publish date', default_sort: 'desc' }],
      fields: Object.values(fields),
      _i18n: { i18nEnabled: false },
    });

    expect(sortKeys.current).toEqual([
      { key: 'title', label: 'Title' },
      { key: 'date', label: 'Publish date' },
    ]);

    // Clean up
    selectedCollection.current = undefined;
  });
});

describe('Test getSortConfig() with folder options', async () => {
  const { getField } = await import('$lib/services/contents/entry/fields');

  const reorderable = /** @type {any} */ ({
    name: 'posts',
    _type: 'entry',
    folder: 'content/posts',
    reorder: true,
    sortable_fields: [{ field: 'title', default_sort: 'desc' }, 'date'],
    nested: {
      folders: [
        { path: 'news', sortable_fields: [{ field: 'date', default_sort: 'desc' }, 'title'] },
        { path: 'static', sortable_fields: { fields: ['date'], default: { field: 'date' } } },
        { path: 'plain', sortable_fields: ['date', 'title'] },
        { path: 'bad', sortable_fields: [{ field: 'missing', default_sort: true }, 'title'] },
      ],
    },
    _i18n: { i18nEnabled: false, canonicalSlug: { key: 'translationKey' } },
  });

  /**
   * Get the sort configuration of a folder.
   * @param {string} dirPath Folder path.
   * @returns {ReturnType<typeof getSortConfig>} Configuration.
   */
  const getFolderSortConfig = (dirPath) => {
    vi.mocked(getField).mockImplementation(({ keyPath }) =>
      ['title', 'date'].includes(keyPath) ? { name: keyPath, widget: 'string' } : undefined,
    );

    return getSortConfig({
      collection: getFolderView(reorderable, dirPath).collection,
      isCommitAuthorAvailable: false,
      isCommitDateAvailable: false,
    });
  };

  test('keeps the manual order as the default of the collection', () => {
    expect(getFolderSortConfig('').default).toEqual({ key: '_manual', order: 'ascending' });
  });

  test('lets a folder default win over the manual order, which stays offered', () => {
    const news = getFolderSortConfig('news');

    expect(news.default).toEqual({ key: 'date', order: 'descending' });
    expect(news.keys[0]).toBe('_manual');
    expect(getFolderSortConfig('static').default).toEqual({ key: 'date', order: 'ascending' });
  });

  test('keeps the manual order if the folder gives no usable default', () => {
    expect(getFolderSortConfig('plain').default).toEqual({ key: '_manual', order: 'ascending' });
    expect(getFolderSortConfig('bad').default).toEqual({ key: '_manual', order: 'ascending' });
  });
});
