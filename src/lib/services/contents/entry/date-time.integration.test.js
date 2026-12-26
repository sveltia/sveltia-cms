// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getWantedBuilds } from '$lib/services/additions/builds';
import { fillTemplate } from '$lib/services/common/template';
import { replaceTemplateTag } from '$lib/services/common/template/replacers';
import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import { getCollection } from '$lib/services/contents/collection';
import { filterEntries } from '$lib/services/contents/collection/view/filter';
import { groupEntries } from '$lib/services/contents/collection/view/group';
import { sortEntries } from '$lib/services/contents/collection/view/sort';
import { getSortConfig, getSortKeyLabel } from '$lib/services/contents/collection/view/sort-keys';
import {
  getColumnSortKey,
  getTableCellValue,
  getTableColumns,
} from '$lib/services/contents/collection/view/table';
import { getEntryDateField, setEntryDate } from '$lib/services/contents/draft/entry-date';
import { getEntryDateTimeParts } from '$lib/services/contents/draft/slugs';
import { extractDateTime } from '$lib/services/contents/entry';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getFieldDisplayValue } from '$lib/services/contents/entry/values';
import { getComputedValue } from '$lib/services/contents/fields/compute/helpers';
import { removeHiddenValues } from '$lib/services/contents/fields/condition';
import { formatSummary as formatObjectSummary } from '$lib/services/contents/fields/object/helpers';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { Entry, InternalEntryCollection } from '$lib/types/private';
 */

const TIME_ZONE = { name: 'tz', property: 'timezone' };

/**
 * Get a DateTime field with a time zone.
 * @param {string} name Field name.
 * @param {Record<string, any>} [options] Field options.
 * @returns {any} Field.
 */
const zonedField = (name, options = {}) => ({
  name,
  widget: 'datetime',
  input_timezone: 'America/New_York',
  fields: ['datetime', TIME_ZONE],
  required: false,
  ...options,
});

const FIELDS = [
  { name: 'title', widget: 'string' },
  zonedField('date', { label: 'Date' }),
  zonedField('start', { label: 'Start', format: 'YYYY-MM-DD HH:mm' }),
  { name: 'note', widget: 'string', condition: { field: 'start', gt: '2027-03-01 12:00' } },
  {
    name: 'kickoff',
    widget: 'compute',
    value: "{{fields.start | date('HH:mm')}} {{fields.start.tz}}",
  },
  { name: 'meta', widget: 'object', fields: [zonedField('when', { output_utc: true })] },
  {
    name: 'events',
    widget: 'list',
    fields: [zonedField('at'), { name: 'name', widget: 'string' }],
  },
  { name: 'days', widget: 'list', field: zonedField('day') },
  zonedField('stored', { output_utc: true, format: 'YYYY-MM-DD HH:mm' }),
];

/**
 * Get an entry whose `start` wall time is in the given zone.
 * @param {string} slug Slug.
 * @param {string} wallTime Time in the `YYYY-MM-DD HH:mm` format.
 * @param {string} timeZone Zone.
 * @returns {Entry} Entry.
 */
const createStartEntry = (slug, wallTime, timeZone) =>
  createMockEntry({
    slug,
    content: { _default: { title: slug, 'start.datetime': wallTime, 'start.tz': timeZone } },
  });

const VALUES = {
  title: 'Hi',
  'date.datetime': '2027-03-02T01:30:00+09:00',
  'date.tz': 'Asia/Tokyo',
  'start.datetime': '2027-03-01 14:30',
  'start.tz': 'Asia/Tokyo',
  'meta.when.datetime': '2027-03-01T05:30:00.000Z',
  'meta.when.tz': 'Asia/Tokyo',
  'events.0.at.datetime': '2027-03-01T14:30:00+09:00',
  'events.0.at.tz': 'Asia/Tokyo',
  'events.0.name': 'One',
  'days.0.datetime': '2027-03-01T14:30:00+09:00',
  'days.0.tz': 'Asia/Tokyo',
};

/**
 * Get the collection.
 * @returns {InternalEntryCollection} Collection.
 */
const getPosts = () => /** @type {InternalEntryCollection} */ (getCollection('posts'));

/**
 * Display a value of the entry.
 * @param {string} keyPath Key path.
 * @param {Record<string, any>} [valueMap] Values.
 * @returns {string} Display value.
 */
const display = (keyPath, valueMap = VALUES) =>
  getFieldDisplayValue({ collectionName: 'posts', keyPath, valueMap, locale: '_default' });

/**
 * Fill a template with the entry’s values.
 * @param {string} template Template.
 * @param {Record<string, any>} [content] Values.
 * @returns {string} Result.
 */
const fill = (template, content = VALUES) =>
  fillTemplate(template, {
    type: 'preview_path',
    entryFilePath: 'content/posts/hi.md',
    collection: getPosts(),
    content,
    locale: '_default',
    currentSlug: 'hi',
  });

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  await initTestConfig({
    collections: /** @type {any} */ ([
      {
        name: 'posts',
        folder: 'content/posts',
        fields: FIELDS,
        sortable_fields: ['title', { field: 'start', default_sort: 'desc' }],
        view_filters: [{ label: 'Later', field: 'start', gte: '2027-03-01 12:00' }],
        view_groups: [{ label: 'Year', field: 'start', pattern: '\\d{4}' }],
        table_columns: ['_summary', 'start', '{{start}}', 'meta.when'],
        summary: "{{title}} {{start}} {{fields.start | date('HH:mm')}} {{start.tz}}",
      },
      {
        name: 'events',
        folder: 'content/events',
        fields: [{ name: 'title', widget: 'string' }, zonedField('date')],
      },
    ]),
  });
});

describe('display values', () => {
  test('shows the date of a field with the `fields` option in its zone', () => {
    expect(display('start')).toBe('2027-03-01 14:30');
    expect(display('start.datetime')).toBe('2027-03-01 14:30');
    expect(display('start.tz')).toBe('Asia/Tokyo');
    expect(display('date')).toMatch(/Mar 2, 2027.*1:30/);
    expect(display('meta.when')).toMatch(/Mar 1, 2027.*2:30/);
    expect(display('events.0.at')).toMatch(/2:30/);
    expect(display('days')).toMatch(/2:30/);
    expect(display('days.0')).toMatch(/2:30/);
  });

  test('shows a date saved before the field got the `fields` option', () => {
    expect(display('start', { start: '2027-03-01 09:00' })).toBe('2027-03-01 09:00');
  });

  test('shows nothing without a date', () => {
    expect(display('start', { start: null })).toBe('');
  });

  test('leaves the time zone out of the summary of an item', () => {
    expect(
      formatObjectSummary({
        collectionName: 'posts',
        keyPath: 'events.0',
        valueMap: { 'events.0.at.tz': 'Asia/Tokyo', 'events.0.at.datetime': '' },
        locale: '_default',
      }),
    ).toBe('');
  });

  test('uses the date in the summary of an item', () => {
    expect(
      formatObjectSummary({
        collectionName: 'posts',
        keyPath: 'events.0',
        valueMap: VALUES,
        locale: '_default',
        summaryTemplate: "{{at | date('HH:mm')}} {{at.tz}}",
      }),
    ).toBe('14:30 Asia/Tokyo');
  });
});

describe('template tags', () => {
  test('resolves tags without a collection', () => {
    expect(
      replaceTemplateTag('start', /** @type {any} */ ({ content: {}, locale: '_default' })),
    ).toBeUndefined();
  });

  test('resolves a tag naming the field to its date', () => {
    expect(fill('{{start}}')).toBe('2027-03-01 14:30');
    expect(fill('{{fields.start}}')).toBe('2027-03-01 14:30');
    expect(fill("{{date | date('YYYY-MM-DD HH:mm')}}")).toBe('2027-03-02 01:30');
    expect(fill('{{start.tz}}')).toBe('Asia/Tokyo');
    expect(fill("{{start | default('none')}}", { start: null })).toBe('none');
    expect(() => fill('{{title}}', { title: null })).toThrow();
  });

  test('resolves them in an entry summary', () => {
    const entry = createMockEntry({ slug: 'hi', content: { _default: VALUES } });

    expect(getEntrySummary(getPosts(), entry, { useTemplate: true })).toBe(
      'Hi 2027-03-01 14:30 14:30 Asia/Tokyo',
    );
  });

  test('resolves a date transformation of a missing value', () => {
    const entry = createMockEntry({ slug: 'hi', content: { _default: { title: 'Hi' } } });

    expect(getEntrySummary(getPosts(), entry, { useTemplate: true })).toBe('Hi');
  });

  test('resolves them in a Compute field', () => {
    const fieldConfig = /** @type {any} */ (FIELDS[4]);

    /**
     * Compute the field.
     * @param {Record<string, any>} valueMap Values.
     * @returns {any} Result.
     */
    const compute = (valueMap) =>
      getComputedValue({
        fieldConfig,
        keyPath: 'kickoff',
        locale: '_default',
        valueMap,
        collectionName: 'posts',
      });

    expect(compute(VALUES)).toBe('14:30 Asia/Tokyo');
    expect(compute({ start: null })).toBe(' ');
  });

  test('reads the date and time tags in the zone of the date', () => {
    const { fields } = getPosts();
    const args = { fields: /** @type {any} */ (fields), content: VALUES };

    expect(extractDateTime({ ...args, dateFieldName: 'date' })).toMatchObject({
      day: '02',
      hour: '01',
    });
    expect(extractDateTime(args)).toMatchObject({ day: '02' });
    expect(extractDateTime({ ...args, dateFieldName: 'title' })).toBeUndefined();
    expect(extractDateTime({ ...args, content: {} })).toBeUndefined();
  });

  test('shows a date stored in UTC in the picked zone', () => {
    const { fields } = getPosts();
    const meta = /** @type {any} */ (fields).find((/** @type {any} */ f) => f.name === 'meta');

    expect(
      extractDateTime({
        fields: meta.fields,
        content: { 'when.datetime': '2027-03-01T05:30:00.000Z', 'when.tz': 'Asia/Tokyo' },
      }),
    ).toMatchObject({ hour: '14' });
    // Without a picked zone, the parts are those of the stored UTC time, as for a plain field
    expect(
      extractDateTime({
        fields: meta.fields,
        content: { 'when.datetime': '2027-03-01T05:30:00.000Z' },
      }),
    ).toMatchObject({ hour: '05' });
  });

  test('reads the date of a new entry from the expanded `date` field', () => {
    const draft = /** @type {any} */ ({
      collection: getPosts(),
      defaultLocale: '_default',
      currentValues: { _default: { ...VALUES } },
      files: {},
      originalLocales: {},
    });

    expect(getEntryDateTimeParts(draft)).toMatchObject({ year: '2027', month: '03' });
  });
});

describe('a date stored in UTC for a picked zone, in a format without an offset', () => {
  const VALUES_UTC = {
    title: 'Hi',
    'stored.datetime': '2027-03-01 19:30',
    'stored.tz': 'America/New_York',
  };

  test('shows the wall time in the zone', () => {
    expect(display('stored', VALUES_UTC)).toBe('2027-03-01 14:30');
  });

  test('transforms the wall time in the zone in summaries', () => {
    const entry = createMockEntry({ slug: 'hi', content: { _default: VALUES_UTC } });
    const collection = { ...getPosts(), summary: "{{fields.stored | date('HH:mm')}}" };

    expect(getEntrySummary(collection, entry, { useTemplate: true })).toBe('14:30');
  });

  test('transforms the wall time in the zone in slug templates', () => {
    expect(fill("{{fields.stored | date('HHmm')}}", VALUES_UTC)).toBe('1430');
    expect(fill("{{fields.stored | date('HHmm', 'utc')}}", VALUES_UTC)).toBe('1930');
  });

  test('transforms the wall time in the zone in a Compute field', () => {
    const fieldConfig = /** @type {any} */ ({
      name: 'kickoff',
      widget: 'compute',
      value: "{{fields.stored | date('HH:mm')}}",
    });

    expect(
      getComputedValue({
        fieldConfig,
        keyPath: 'kickoff',
        locale: '_default',
        valueMap: VALUES_UTC,
        collectionName: 'posts',
      }),
    ).toBe('14:30');
  });
});

describe('conditions', () => {
  test('compares the date in its zone', () => {
    const { fields } = getPosts();

    /**
     * Remove the hidden values.
     * @param {Record<string, any>} content Content.
     * @returns {Record<string, any>} Result.
     */
    const remove = (content) =>
      removeHiddenValues({
        content,
        fields: /** @type {any} */ (fields),
        locale: '_default',
      });

    expect(remove({ ...VALUES, note: 'x' })).toHaveProperty('note');
    expect(remove({ ...VALUES, 'start.datetime': '2027-03-01 09:00', note: 'x' }))
      .not //
      .toHaveProperty('note');
  });
});

describe('entry list', () => {
  // 14:30 in Tokyo is earlier than 10:00 in New York, which is earlier than 16:00 in London
  const tokyo = createStartEntry('tokyo', '2027-03-01 14:30', 'Asia/Tokyo');
  const newYork = createStartEntry('new-york', '2027-03-01 10:00', 'America/New_York');
  const london = createStartEntry('london', '2027-03-01 16:00', 'Europe/London');
  const entries = [london, tokyo, newYork];
  /**
   * Get the slugs of entries.
   * @param {Entry[]} list Entries.
   * @returns {string[]} Slugs.
   */
  const slugs = (list) => list.map(({ slug }) => slug);

  test('labels the summary column like the identifier field', () => {
    const collection = { ...getPosts(), summary: undefined };

    /**
     * Get the label of the summary column.
     * @param {string} identifier Identifier field.
     * @returns {string} Label.
     */
    const getLabel = (identifier) =>
      getTableColumns({
        collection: { ...collection, identifier_field: identifier },
        sortKeys: [],
      })[0].label;

    expect(getLabel('start.datetime')).toBe('Start');
    // Any other nested field is labelled as before
    expect(getLabel('meta.when')).toBe('sort_keys._summary');
  });

  test('copes with a collection without fields', () => {
    const collection = /** @type {any} */ ({ name: 'files' });

    expect(
      getColumnSortKey({ collection, column: { key: 'start', label: 'Start' }, sortKeys: [] }),
    ).toBeUndefined();
  });

  test('copes with an entry without any locale', () => {
    const empty = createMockEntry({ slug: 'empty', content: {} });

    expect(
      filterEntries([empty], getPosts(), [{ field: 'start.datetime', gte: '2027-03-01 12:00' }]),
    ).toEqual([]);
  });

  test('sorts by instant', () => {
    expect(
      slugs(sortEntries(entries, getPosts(), { key: 'start.datetime', order: 'ascending' })),
    ).toEqual(['tokyo', 'new-york', 'london']);
  });

  test('filters by instant', () => {
    // `12:00` is read in the zone of each entry, so all three are later
    expect(
      slugs(
        filterEntries(entries, getPosts(), [{ field: 'start.datetime', gte: '2027-03-01 12:00' }]),
      ),
    ).toEqual(['london', 'tokyo']);
  });

  test('groups by the date text', () => {
    expect(
      groupEntries(entries, getPosts(), { field: 'start.datetime', pattern: '\\d{4}' }),
    ).toEqual([{ name: '2027', entries }]);
  });

  test('uses the configured sort keys, labels and default', () => {
    const config = getSortConfig({
      collection: getPosts(),
      isCommitAuthorAvailable: false,
      isCommitDateAvailable: true,
    });

    expect(config.keys).toEqual(['_summary', 'title', 'start.datetime', 'commit_date']);
    expect(config.default).toEqual({ key: 'start.datetime', order: 'descending' });
    expect(getSortKeyLabel({ collection: getPosts(), key: 'start.datetime' })).toBe('Start');
    expect(getSortKeyLabel({ collection: getPosts(), key: 'meta.when.datetime' })).toBe(
      'meta – when',
    );
  });

  test('sorts by the date by default', () => {
    const events = /** @type {InternalEntryCollection} */ (getCollection('events'));

    const { keys } = getSortConfig({
      collection: events,
      isCommitAuthorAvailable: false,
      isCommitDateAvailable: true,
    });

    // The `date` field stands in for the commit date
    expect(keys).toEqual(['title', 'date.datetime']);
  });

  test('shows the columns with their labels and values', () => {
    const collection = getPosts();
    const sortKeys = ['_summary', 'start.datetime'];
    const columns = getTableColumns({ collection, sortKeys });

    expect(columns.map(({ key, label }) => [key, label])).toEqual([
      ['_summary', 'sort_keys._summary'],
      ['start.datetime', 'Start'],
      ['{{start}}', 'Start'],
      ['meta.when.datetime', 'meta – when'],
    ]);
    expect(getTableCellValue({ collection, entry: tokyo, column: columns[1] })).toEqual({
      type: 'text',
      value: '2027-03-01 14:30',
    });
    expect(getTableCellValue({ collection, entry: tokyo, column: columns[2] }).value).toBe(
      '2027-03-01 14:30',
    );
    expect(getColumnSortKey({ collection, column: columns[2], sortKeys })).toBe('start.datetime');
    expect(getColumnSortKey({ collection, column: columns[3], sortKeys })).toBeUndefined();
  });
});

describe('site builds', () => {
  test('reads the date in its zone', () => {
    setEntries([
      createMockEntry({
        slug: 'soon',
        folder: 'content/events',
        content: { _default: { 'date.datetime': '2099-01-01T00:00', 'date.tz': 'Asia/Tokyo' } },
      }),
      createMockEntry({
        slug: 'none',
        folder: 'content/events',
        content: { _default: { 'date.datetime': '' } },
      }),
    ]);

    const now = Date.parse('2098-12-01T00:00:00Z');

    expect([...getWantedBuilds(now).builds.values()]).toEqual([Date.parse('2098-12-31T15:00:00Z')]);
  });
});

describe('setting the date on a scheduled publish', () => {
  const date = new Date('2027-03-01T05:30:00Z');

  /**
   * Create a draft.
   * @param {Record<string, Record<string, any>>} currentValues Values by locale.
   * @returns {any} Draft.
   */
  const createDraft = (currentValues) => ({
    collection: getCollection('events'),
    defaultLocale: '_default',
    currentValues,
  });

  test('writes in the picked zone', () => {
    const draft = createDraft({ _default: { 'date.tz': 'Asia/Tokyo' } });
    const field = /** @type {any} */ (getEntryDateField(draft));

    setEntryDate(draft, field, date);

    expect(draft.currentValues._default).toEqual({
      'date.tz': 'Asia/Tokyo',
      'date.datetime': '2027-03-01T14:30:00+09:00',
    });
  });

  test('fills in a zone the field’s options allow', () => {
    const field = /** @type {any} */ (
      expandDateTimeField({
        name: 'date',
        widget: 'datetime',
        input_timezone: 'America/New_York',
        fields: ['datetime', { name: 'tz', property: 'timezone', options: ['Asia/Tokyo'] }],
      })
    );

    const draft = { defaultLocale: '_default', currentValues: { _default: {} } };

    setEntryDate(/** @type {any} */ (draft), field, date);

    expect(draft.currentValues._default).toEqual({
      'date.tz': 'Asia/Tokyo',
      'date.datetime': '2027-03-01T14:30:00+09:00',
    });
  });

  test('writes no zone if the browser’s one can’t be told', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue(
      /** @type {any} */ ({}),
    );

    const draft = {
      defaultLocale: '_default',
      currentValues: { _default: {} },
    };

    const field = /** @type {any} */ ({
      name: 'date',
      widget: 'object',
      fields: [
        {
          name: 'datetime',
          widget: 'datetime',
          _dateTimeProperty: 'datetime',
          _timeZoneName: 'tz',
        },
        { name: 'tz', widget: 'string', _dateTimeProperty: 'timezone' },
      ],
      _dateTimeFields: [],
    });

    setEntryDate(/** @type {any} */ (draft), field, date);
    expect(Object.keys(draft.currentValues._default)).toEqual(['date.datetime']);
    vi.restoreAllMocks();
  });

  test('fills in the initial zone, and replaces a placeholder', () => {
    const draft = createDraft({ _default: { date: null }, fr: { date: null }, de: {} });
    const field = /** @type {any} */ (getEntryDateField(draft));

    setEntryDate(draft, field, date);

    expect(draft.currentValues).toEqual({
      _default: { 'date.tz': 'America/New_York', 'date.datetime': '2027-03-01T00:30:00-05:00' },
      fr: { 'date.tz': 'America/New_York', 'date.datetime': '2027-03-01T00:30:00-05:00' },
      de: {},
    });
  });
});
