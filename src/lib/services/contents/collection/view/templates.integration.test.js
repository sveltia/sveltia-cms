// @vitest-environment happy-dom
import { _ } from '@sveltia/i18n';
import { beforeAll, describe, expect, test } from 'vitest';

import { OTHER_GROUP_NAME } from '$lib/services/common/view';
import { cmsConfigErrors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { getFolderView } from '$lib/services/contents/collection/nested/folder-options';
import { filterEntries } from '$lib/services/contents/collection/view/filter';
import { groupEntries } from '$lib/services/contents/collection/view/group';
import { sortEntries } from '$lib/services/contents/collection/view/sort';
import { getSortConfig, getSortKeyLabel } from '$lib/services/contents/collection/view/sort-keys';
import { getColumnSortKey, getTableColumns } from '$lib/services/contents/collection/view/table';
import { getValueFilterFields } from '$lib/services/contents/collection/view/value-filters';
import { createMockEntry, initTestConfig } from '$lib/test/config';

/**
 * @import { InternalEntryCollection } from '$lib/types/private';
 */

const fields = [
  { name: 'title', widget: 'string' },
  { name: 'date', label: 'Date', widget: 'datetime', format: 'MM/DD/YYYY' },
  { name: 'count', label: 'Count', widget: 'number', value_type: 'int' },
  { name: 'dirname', label: 'Directory Field', widget: 'string', required: false },
];

const byMonth = { label: 'Month', field: "{{date | date('YYYY-MM')}}" };

const collectionConfig = /** @type {any} */ ({
  name: 'posts',
  folder: 'content/posts',
  fields,
  sortable_fields: [
    'title',
    { field: '{{ dirname }}', default_sort: 'asc' },
    { field: '{{date}}', label: 'Published' },
    { field: '{{ fields.count }}' },
    'count',
    '{{dirname}}/{{filename}}.{{extension}}',
  ],
  view_groups: [
    { label: 'Folder', field: '{{dirname}}' },
    { label: 'Year', field: '{{dirname}}', pattern: '^\\d{4}' },
    { label: 'Date', field: '{{date}}' },
    byMonth,
    { label: 'Recent', field: '{{date}}', gte: '03/01/2026' },
  ],
  view_filters: [
    { label: 'In 2025', field: '{{dirname}}', pattern: '^2025' },
    { label: 'No folder', field: '{{dirname}}', empty: true },
    { label: 'Before March', field: '{{date}}', lt: '03/01/2026' },
    { label: 'Many', field: '{{count}}', gt: 5 },
    { label: 'March', field: "{{date | date('YYYY-MM')}}", pattern: '2026-03' },
  ],
  table_columns: ['{{dirname}}', '{{date}}', '{{dirname}}/{{filename}}.{{extension}}'],
});

/**
 * Make an entry.
 * @param {string} slug Slug, including any folder.
 * @param {string} date Date.
 * @param {number} count Count.
 * @returns {import('$lib/types/private').Entry} Entry.
 */
const entryOf = (slug, date, count) =>
  createMockEntry({ slug, content: { _default: { title: slug, date, count } } });

// The dates are in an order that a string sort would get wrong
const entries = [
  entryOf('2026/b', '04/01/2026', 10),
  entryOf('root', '02/01/2027', 9),
  entryOf('2025/a', '12/31/2025', 100),
  entryOf('2026/c', '03/15/2026', 1),
];

/**
 * Get the configured collection.
 * @returns {InternalEntryCollection} Collection.
 */
const posts = () => /** @type {InternalEntryCollection} */ (getCollection('posts'));
/**
 * Get the slugs of entries.
 * @param {{ slug: string }[]} list Entries.
 * @returns {string[]} Slugs.
 */
const slugs = (list) => list.map(({ slug }) => slug);
/**
 * Sort the entries.
 * @param {string} key Sort key.
 * @param {'ascending' | 'descending'} [order] Sort order.
 * @returns {string[]} Slugs.
 */
const sort = (key, order = 'ascending') => slugs(sortEntries(entries, posts(), { key, order }));

/**
 * Group the entries.
 * @param {any} conditions Conditions.
 * @param {any} [sortCondition] Sorting conditions.
 * @returns {[string, string[]][]} Group names and slugs.
 */
const group = (conditions, sortCondition) =>
  groupEntries(entries, posts(), conditions, new Date(), sortCondition).map((item) => [
    item.name,
    slugs(item.entries),
  ]);

/**
 * Get the sort configuration of a collection.
 * @param {InternalEntryCollection} collection Collection.
 * @returns {ReturnType<typeof getSortConfig>} Configuration.
 */
const sortConfig = (collection) =>
  getSortConfig({ collection, isCommitAuthorAvailable: false, isCommitDateAvailable: false });

describe('Template keys in the entry list view options', () => {
  beforeAll(async () => {
    // The configuration loader requires a secure context, which happy-dom doesn’t report
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig({ collections: [collectionConfig] });
    expect(cmsConfigErrors.current).toEqual([]);
  });

  test('normalizes single-tag sort keys, labels and default key', () => {
    expect(sortConfig(posts())).toEqual({
      keys: ['title', '{{dirname}}', 'date', 'count', '{{dirname}}/{{filename}}.{{extension}}'],
      labels: { date: 'Published' },
      default: { key: '{{dirname}}', order: 'ascending' },
    });
  });

  test('labels a template like a table column', () => {
    const collection = posts();

    expect(getSortKeyLabel({ collection, key: '{{dirname}}' })).toBe(
      _('table_column_keys.dirname'),
    );
    expect(getSortKeyLabel({ collection, key: '{{date}}' })).toBe('Date');
    expect(getSortKeyLabel({ collection, key: '{{fields.count}}' })).toBe('Count');
    expect(getSortKeyLabel({ collection, key: '{{commit_date}}' })).toBe(
      _('sort_keys.commit_date'),
    );
    expect(getSortKeyLabel({ collection, key: '{{dirname}}/{{filename}}' })).toBe(
      '{{dirname}}/{{filename}}',
    );
    expect(getSortKeyLabel({ collection, key: "{{date | date('a.b')}}" })).toBe(
      "{{date | date('a.b')}}",
    );
  });

  test('sorts by a template as a string, with an empty result last', () => {
    expect(sort('{{dirname}}')).toEqual(['2025/a', '2026/b', '2026/c', 'root']);
    expect(sort('{{dirname}}', 'descending')).toEqual(['2026/c', '2026/b', '2025/a', 'root']);
  });

  test('sorts a normalized date chronologically and a number numerically', () => {
    expect(sort('date')).toEqual(['2025/a', '2026/c', '2026/b', 'root']);
    expect(sort('count')).toEqual(['2026/c', 'root', '2026/b', '2025/a']);
  });

  test('groups by a template, with an empty result in “Other”', () => {
    expect(group({ field: '{{dirname}}' })).toEqual([
      ['2025', ['2025/a']],
      ['2026', ['2026/b', '2026/c']],
      [OTHER_GROUP_NAME, ['root']],
    ]);
    expect(group({ field: '{{dirname}}', pattern: '^\\d{4}' }).map(([name]) => name)).toEqual([
      '2025',
      '2026',
      OTHER_GROUP_NAME,
    ]);
    expect(group({ field: byMonth.field }).map(([name]) => name)).toEqual([
      '2025-12',
      '2026-03',
      '2026-04',
      '2027-02',
    ]);
  });

  test('reverses the groups on a descending sort by the same field', () => {
    const ascending = group({ field: '{{date}}' }).map(([name]) => name);

    expect(
      group({ field: '{{date}}' }, { key: 'date', order: 'descending' }).map(([name]) => name),
    ).toEqual([...ascending].reverse());
  });

  test('compares a normalized date in a group and filter with the field config', () => {
    expect(group({ field: '{{date}}', gte: '03/01/2026' })).toEqual([
      ['Recent', ['2026/b', 'root', '2026/c']],
      [OTHER_GROUP_NAME, ['2025/a']],
    ]);
    expect(
      slugs(filterEntries(entries, posts(), [{ field: '{{date}}', lt: '03/01/2026' }])),
    ).toEqual(['2025/a']);
  });

  test('filters by a template, combined with a pattern and comparisons', () => {
    /**
     * Filter the entries.
     * @param {any} conditions Conditions.
     * @returns {string[]} Slugs.
     */
    const filter = (conditions) => slugs(filterEntries(entries, posts(), [conditions]));

    expect(filter({ field: '{{dirname}}', pattern: '^2025' })).toEqual(['2025/a']);
    expect(filter({ field: '{{dirname}}', empty: true })).toEqual(['root']);
    expect(filter({ field: '{{count}}', gt: 5 })).toEqual(['2026/b', 'root', '2025/a']);
    expect(filter({ field: byMonth.field, pattern: '2026-03' })).toEqual(['2026/c']);
  });

  test('keeps the Markdown syntax in a value, such as a folder name', () => {
    const list = [entryOf('__a__/x', '01/01/2026', 1), entryOf('a/y', '01/01/2026', 1)];

    expect(
      groupEntries(list, posts(), { field: '{{dirname}}' }).map(({ name, entries: items }) => [
        name,
        slugs(items),
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['__a__', ['__a__/x']],
        ['a', ['a/y']],
      ]),
    );
  });

  test('makes template columns sortable', () => {
    const collection = posts();
    const { keys: sortKeys } = sortConfig(collection);

    expect(
      getTableColumns({ collection, sortKeys }).map((column) =>
        getColumnSortKey({ collection, column, sortKeys }),
      ),
    ).toEqual(['{{dirname}}', 'date', '{{dirname}}/{{filename}}.{{extension}}']);
  });

  test('offers no value filter for a template', () => {
    const collection = /** @type {any} */ ({
      ...posts(),
      view_filters: [{ field: '{{dirname}}' }, { field: '{{date}}' }],
    });

    expect(getValueFilterFields(collection)).toEqual([]);
  });
});

describe('Template keys with the Static CMS format and folder options', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [
        {
          ...collectionConfig,
          sortable_fields: {
            fields: ['title', '{{ date }}', '{{ filename }}'],
            default: { field: '{{ date }}', direction: 'descending' },
          },
          nested: {
            folders: [
              {
                path: '2026',
                sortable_fields: [{ field: '{{ filename }}', default_sort: 'desc' }],
                view_groups: [{ label: 'File', field: '{{filename}}' }],
              },
            ],
          },
        },
      ],
    });
    expect(cmsConfigErrors.current).toEqual([]);
  });

  test('normalizes the default sort of the object format', () => {
    expect(sortConfig(posts())).toMatchObject({
      keys: ['title', 'date', '{{filename}}'],
      default: { key: 'date', order: 'descending' },
    });
  });

  test('applies the template keys of a folder', () => {
    const { collection } = getFolderView(posts(), '2026');

    expect(sortConfig(collection)).toMatchObject({
      keys: ['{{filename}}'],
      default: { key: '{{filename}}', order: 'descending' },
    });
  });
});

describe('DateTime field with a time zone', () => {
  const zoned = { label: 'Before Noon UTC', field: '{{start}}', lt: '2026-03-01T12:00:00Z' };
  const plain = { ...zoned, label: 'Plain', field: 'start' };

  /**
   * Make an entry.
   * @param {string} slug Slug.
   * @param {string} datetime Date.
   * @param {string} timezone Time zone.
   * @returns {import('$lib/types/private').Entry} Entry.
   */
  const eventOf = (slug, datetime, timezone) =>
    createMockEntry({
      slug,
      content: {
        _default: { title: slug, 'start.datetime': datetime, 'start.timezone': timezone },
      },
    });

  // The local times are in the opposite order of the actual ones
  const events = [
    eventOf('los-angeles', '2026-03-01T08:00', 'America/Los_Angeles'),
    eventOf('tokyo', '2026-03-01T09:00', 'Asia/Tokyo'),
  ];

  /**
   * Get the configured collection.
   * @returns {InternalEntryCollection} Collection.
   */
  const getEvents = () => /** @type {InternalEntryCollection} */ (getCollection('events'));

  beforeAll(async () => {
    await initTestConfig({
      collections: [
        {
          name: 'events',
          folder: 'content/events',
          fields: [
            { name: 'title', widget: 'string' },
            {
              name: 'start',
              label: 'Start',
              widget: 'datetime',
              format: 'YYYY-MM-DDTHH:mm',
              fields: ['datetime', 'timezone'],
            },
          ],
          sortable_fields: ['title', '{{start}}'],
          view_groups: [{ label: 'Start', field: '{{start}}' }],
          view_filters: [zoned, plain],
        },
      ],
    });
  });

  test('is sorted, filtered and grouped by its date', () => {
    const collection = getEvents();

    const { keys } = getSortConfig({
      collection,
      isCommitAuthorAvailable: false,
      isCommitDateAvailable: false,
    });

    expect(keys).toEqual(['title', 'start.datetime']);
    expect(getSortKeyLabel({ collection, key: 'start.datetime' })).toBe('Start');
    expect(
      slugs(sortEntries(events, collection, { key: 'start.datetime', order: 'ascending' })),
    ).toEqual(['tokyo', 'los-angeles']);

    // The same as with a plain key, which the configuration points to the date
    /** @type {any[]} */ (collection.view_filters).forEach(({ label: _label, ...conditions }) => {
      expect(slugs(filterEntries(events, collection, [conditions]))).toEqual(['tokyo']);
    });

    expect(
      groupEntries(events, collection, { field: '{{start}}' }).map(({ name }) => name),
    ).toEqual(['2026-03-01T08:00', '2026-03-01T09:00']);
  });
});
