import { describe, expect, test, vi } from 'vitest';

import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { createCollectors } from '$lib/test/config-parser';

import { checkConfig } from './check';
import {
  expandConfigDateTimeFields,
  expandDateTimeField,
  expandDateTimeFieldList,
  expandEditorComponentDateTimeFields,
  getDateTimeItemProperty,
  resolveDateTimeKeyPath,
} from './date-time-fields';

/**
 * Expand a field.
 * @param {Record<string, any>} [options] Options.
 * @returns {any} Expanded field.
 */
const expand = (options = {}) =>
  expandDateTimeField({
    name: 'start',
    widget: 'datetime',
    fields: ['datetime', { name: 'tz', property: 'timezone' }],
    ...options,
  });

describe('getDateTimeItemProperty()', () => {
  test('reads a name, or an object with a property or a name', () => {
    expect(getDateTimeItemProperty('datetime')).toBe('datetime');
    expect(getDateTimeItemProperty({ name: 'timezone' })).toBe('timezone');
    expect(getDateTimeItemProperty({ name: 'tz', property: 'timezone' })).toBe('timezone');
    expect(getDateTimeItemProperty({ name: 'datetime', property: 'foo' })).toBeUndefined();
    expect(getDateTimeItemProperty('foo')).toBeUndefined();
    expect(getDateTimeItemProperty(1)).toBeUndefined();
  });
});

describe('expandDateTimeField()', () => {
  test('expands into an Object field with a subfield for each property', () => {
    const items = ['datetime', { name: 'tz', property: 'timezone', options: ['Asia/Tokyo'] }];

    const field = expand({
      fields: items,
      label: 'Start',
      hint: 'When',
      input_timezone: 'America/New_York',
      format: 'YYYY-MM-DDTHH:mmZ',
    });

    expect(field).toEqual({
      name: 'start',
      widget: 'object',
      label: 'Start',
      hint: 'When',
      fields: [
        {
          name: 'datetime',
          widget: 'datetime',
          input_timezone: 'America/New_York',
          format: 'YYYY-MM-DDTHH:mmZ',
          required: true,
          _dateTimeProperty: 'datetime',
          _timeZoneName: 'tz',
        },
        {
          name: 'tz',
          widget: 'string',
          options: ['Asia/Tokyo'],
          required: false,
          _dateTimeProperty: 'timezone',
          _dateTimeName: 'datetime',
          _omitEmpty: true,
        },
      ],
      _dateTimeFields: items,
    });
  });

  test('adds the date, drops unknown and repeated items, and keeps the given names', () => {
    const { fields } = expand({ fields: ['timezone', 'foo', { name: 'z', property: 'timezone' }] });

    expect(fields.map((/** @type {any} */ { name }) => name)).toEqual(['datetime', 'timezone']);

    const { fields: renamed } = expand({
      fields: [{ name: 'when', property: 'datetime', label: 'When', readonly: true }],
    });

    expect(renamed).toEqual([
      {
        name: 'when',
        label: 'When',
        readonly: true,
        widget: 'datetime',
        required: true,
        _dateTimeProperty: 'datetime',
      },
    ]);
  });

  test('follows the field’s `required`, and keeps the time zone optional', () => {
    const { fields } = expand({ required: ['en'] });

    expect(fields.map((/** @type {any} */ { required }) => required)).toEqual([['en'], false]);
    expect(expand({ required: false }).fields[0].required).toBe(false);
  });

  test('passes `i18n` to the subfields, and makes a translatable Object field', () => {
    const translated = expand({ i18n: 'duplicate_if_empty' });

    expect(translated.i18n).toBe(true);
    expect(translated.fields.map((/** @type {any} */ f) => f.i18n)).toEqual([
      'duplicate_if_empty',
      'duplicate_if_empty',
    ]);
    expect(expand({ i18n: 'duplicate' }).i18n).toBe('duplicate');
    expect(expand({ i18n: false }).i18n).toBe(false);
    expect(expand().fields[0]).not.toHaveProperty('i18n');
  });

  test('passes `_omitEmpty` to the subfields', () => {
    const { fields } = expand({ _omitEmpty: true });

    expect(fields.map((/** @type {any} */ f) => f._omitEmpty)).toEqual([true, true]);
  });

  test('gives the date the default value', () => {
    const field = expand({ default: '{{now}}' });

    expect(field.default).toEqual({});
    expect(field.fields[0].default).toBe('{{now}}');
    expect(field.fields[1]).not.toHaveProperty('default');
    expect(field).not.toHaveProperty('default_localized');

    const empty = expand({ default: '' });

    expect(empty).not.toHaveProperty('default');
    expect(empty.fields[0].default).toBe('');
  });

  test('gives the date the localized default values', () => {
    const localized = { en: '2027-01-01', fr: '', de: 1 };
    const field = expand({ default_localized: localized });

    expect(field.default_localized).toEqual({ en: {} });
    expect(field.fields[0].default_localized).toBe(localized);
    expect(expand({ default_localized: { en: '' } })).not.toHaveProperty('default_localized');
    expect(expand({ default_localized: 'x' })).not.toHaveProperty('default_localized');
  });

  test('turns `picker_utc` into `input_timezone` unless newer options are given', () => {
    const [date] = expand({ picker_utc: true }).fields;

    expect(date.input_timezone).toBe('utc');
    expect(date).not.toHaveProperty('picker_utc');
    expect(expand({ picker_utc: false }).fields[0].picker_utc).toBe(false);
    expect(expand({ picker_utc: true, output_utc: false }).fields[0].picker_utc).toBe(true);
    expect(expand({ picker_utc: true, input_timezone: 'local' }).fields[0].input_timezone).toBe(
      'local',
    );
  });
});

describe('default values of an expanded field', () => {
  /**
   * Get the default values of a draft.
   * @param {Record<string, any>} options Field options.
   * @param {string} [locale] Locale.
   * @returns {Record<string, any>} Values.
   */
  const getValues = (options, locale = 'en') =>
    getDefaultValues({ fields: [expand(options)], locale, defaultLocale: 'en' });

  test('resolves `{{now}}`, also for an optional field, with its time zone', () => {
    const values = getValues({
      required: false,
      default: '{{now}}',
      input_timezone: 'America/New_York',
    });

    expect(values['start.datetime']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-0[45]:00$/);
    expect(values['start.tz']).toBe('America/New_York');
  });

  test('takes the localized default value, in the time zone', () => {
    const values = getValues(
      {
        i18n: true,
        default_localized: { fr: '2027-01-01T00:00' },
        input_timezone: 'America/New_York',
      },
      'fr',
    );

    expect(values['start.datetime']).toBe('2027-01-01T00:00:00-05:00');
    expect(values['start.tz']).toBe('America/New_York');
  });

  test('leaves an optional field without a default value empty', () => {
    expect(getValues({ required: false })).toEqual({ start: null });
  });
});

describe('expandDateTimeFieldList()', () => {
  test('expands the fields at any depth, leaving others as they are', () => {
    const plain = { name: 'date', widget: 'datetime' };
    const invalid = { name: 'bad', widget: 'datetime', fields: true };

    const fields = [
      plain,
      invalid,
      {
        name: 'events',
        widget: 'list',
        field: { name: 'at', widget: 'datetime', fields: [] },
      },
    ];

    expandDateTimeFieldList(fields);

    expect(fields[0]).toBe(plain);
    expect(fields[1]).toBe(invalid);
    expect(/** @type {any} */ (fields[2]).field).toMatchObject({
      widget: 'object',
      fields: [{ name: 'datetime' }],
    });
    expect(() => expandDateTimeFieldList(undefined)).not.toThrow();
  });
});

describe('expandConfigDateTimeFields() and the editor component variant', () => {
  test('expands every field holder and component definition', () => {
    /**
     * Create a field.
     * @returns {Record<string, any>} Field.
     */
    const field = () => ({ name: 'start', widget: 'datetime', fields: ['datetime'] });

    const config = /** @type {any} */ ({
      collections: [{ name: 'a', fields: [field()], field_groups: [{ fields: [field()] }] }],
      singletons: [{ name: 'b', fields: [field()] }],
    });

    expandConfigDateTimeFields(config);

    expect(config.collections[0].fields[0].widget).toBe('object');
    expect(config.collections[0].field_groups[0].fields[0].widget).toBe('object');
    expect(config.singletons[0].fields[0].widget).toBe('object');

    const definition = /** @type {any} */ ({ id: 'x', fields: [field()] });

    expandEditorComponentDateTimeFields(definition);
    expect(definition.fields[0].widget).toBe('object');
  });
});

describe('resolveDateTimeKeyPath()', () => {
  const fields = /** @type {any[]} */ ([
    { name: 'title' },
    { name: 'start', widget: 'datetime', fields: [{ name: 'when', property: 'datetime' }] },
    {
      name: 'events',
      widget: 'list',
      fields: [{ name: 'at', widget: 'datetime', fields: ['datetime'] }],
    },
  ]);

  expandDateTimeFieldList(fields);

  test('points to the date in an expanded field', () => {
    expect(resolveDateTimeKeyPath(fields, 'start')).toBe('start.when');
    expect(resolveDateTimeKeyPath(fields, 'fields.start')).toBe('fields.start.when');
    expect(resolveDateTimeKeyPath(fields, 'events.*.at')).toBe('events.*.at.datetime');
    expect(resolveDateTimeKeyPath(fields, 'events.0.at')).toBe('events.0.at.datetime');
  });

  test('leaves anything else as it is', async () => {
    expect(resolveDateTimeKeyPath(fields, 'title')).toBe('title');
    expect(resolveDateTimeKeyPath(fields, 'start.when')).toBe('start.when');
    expect(resolveDateTimeKeyPath(fields, 'nope')).toBe('nope');
    expect(resolveDateTimeKeyPath(fields, 1)).toBe(1);
  });
});

describe('checkConfig()', () => {
  /**
   * Check a configuration with one field.
   * @param {Record<string, any>} field Field.
   * @returns {Promise<{ field: any, errors: string[], warnings: string[] }>} Result.
   */
  const check = async (field) => {
    const collectors = createCollectors();

    const config = /** @type {any} */ (
      await checkConfig(
        /** @type {any} */ ({
          backend: { name: 'github', repo: 'owner/repo' },
          media_folder: 'static',
          collections: [{ name: 'posts', folder: 'posts', fields: [{ name: 'title' }, field] }],
        }),
        collectors,
        { validateSchema: vi.fn() },
      )
    );

    return {
      field: config.collections[0].fields[1],
      errors: [...collectors.errors],
      warnings: [...collectors.warnings],
    };
  };

  test('accepts a DateTime field with `fields` and expands it', async () => {
    const { field, errors, warnings } = await check({
      name: 'start',
      widget: 'datetime',
      input_timezone: 'America/New_York',
      default: '{{now}}',
      fields: [
        'datetime',
        { name: 'tz', property: 'timezone', options: ['America/New_York', 'Asia/Tokyo'] },
      ],
    });

    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(field.widget).toBe('object');
    expect(field.fields.map((/** @type {any} */ f) => f.name)).toEqual(['datetime', 'tz']);
  });

  test('leaves a DateTime field without `fields` as it is', async () => {
    const plain = { name: 'start', widget: 'datetime', default: '{{now}}' };
    const { field, errors } = await check(plain);

    expect(errors).toEqual([]);
    expect(field).toEqual(plain);
  });
});

describe('options naming a DateTime field with `fields`', () => {
  const dateField = { name: 'start', widget: 'datetime', fields: ['datetime', 'timezone'] };
  const plainField = { name: 'start', widget: 'datetime' };

  /**
   * Expand a configuration.
   * @param {any} config Configuration.
   * @returns {any} The same one.
   */
  const expandConfig = (config) => {
    expandConfigDateTimeFields(config);

    return config;
  };

  test('points the options of a Relation field in a companion file to the date', () => {
    const { collections } = expandConfig({
      collections: [
        { name: 'events', folder: 'events', fields: [dateField] },
        {
          name: 'posts',
          folder: 'posts',
          fields: [],
          companion_files: [
            {
              name: 'c',
              fields: [
                { name: 'r', widget: 'relation', collection: 'events', value_field: 'start' },
              ],
            },
          ],
        },
      ],
    });

    expect(collections[1].companion_files[0].fields[0].value_field).toBe('start.datetime');
  });

  test('works without collections', () => {
    const { singletons } = expandConfig({ singletons: [{ name: 's', fields: [dateField] }] });

    expect(singletons[0].fields[0].widget).toBe('object');
  });

  test('leaves options of an unexpected type alone', () => {
    const { collections } = expandConfig({
      collections: [{ name: 'posts', fields: [dateField], search_fields: 'start' }],
    });

    expect(collections[0].search_fields).toBe('start');
  });

  test('points the view options of a collection to the date', () => {
    const shared = [{ label: 'Later', field: 'start' }];

    const { collections } = expandConfig({
      collections: [
        {
          name: 'posts',
          field_groups: [{ name: 'main', fields: [dateField] }],
          sortable_fields: ['title', 'start', { field: 'fields.start', default_sort: true }, 1],
          view_filters: shared,
          view_groups: { groups: [{ name: 'g', field: 'start' }], default: 'g' },
          table_columns: ['start', { field: 'start', label: 'S' }, '{{start}}'],
          summary_fields: ['summary', 'start'],
          search_fields: ['start', 'title'],
          identifier_field: 'start',
          filter: { field: 'start', value: 'x' },
          nested: {
            folders: [{ path: 'a', sortable_fields: { fields: ['start'] } }, null],
          },
        },
        {
          name: 'pages',
          fields: [plainField],
          view_filters: shared,
          sortable_fields: { fields: ['start'], default: { field: 'start' } },
        },
      ],
    });

    const [posts, pages] = collections;

    expect(posts.sortable_fields).toEqual([
      'title',
      'start.datetime',
      { field: 'fields.start.datetime', default_sort: true },
      1,
    ]);
    expect(posts.view_filters).toEqual([{ label: 'Later', field: 'start.datetime' }]);
    expect(posts.view_groups).toEqual({
      groups: [{ name: 'g', field: 'start.datetime' }],
      default: 'g',
    });
    expect(posts.table_columns).toEqual([
      'start.datetime',
      { field: 'start.datetime', label: 'S' },
      '{{start}}',
    ]);
    expect(posts.summary_fields).toEqual(['summary', 'start.datetime']);
    expect(posts.search_fields).toEqual(['start.datetime', 'title']);
    expect(posts.identifier_field).toBe('start.datetime');
    expect(posts.filter).toEqual({ field: 'start.datetime', value: 'x' });
    expect(posts.nested.folders).toEqual([
      { path: 'a', sortable_fields: { fields: ['start.datetime'] } },
      null,
    ]);
    // A list shared by a YAML alias, and a plain field, are left alone
    expect(shared).toEqual([{ label: 'Later', field: 'start' }]);
    expect(pages.view_filters).toBe(shared);
    expect(pages.sortable_fields).toEqual({ fields: ['start'], default: { field: 'start' } });
  });

  test('points the options of Relation fields to the date of the referenced field', () => {
    const { collections, singletons } = expandConfig({
      collections: [
        { name: 'events', folder: 'events', fields: [dateField] },
        { name: 'pages', folder: 'pages', fields: [plainField] },
        { name: 'files', files: [{ name: 'f', fields: [dateField] }] },
        'invalid',
        {
          name: 'posts',
          fields: [
            dateField,
            {
              name: 'event',
              widget: 'relation',
              collection: 'events',
              value_field: 'start',
              display_fields: ['start'],
              sort_by: { field: 'start' },
              filters: [{ field: 'start', values: ['{{fields.start}}', '{{fields.title}}', 1] }],
            },
            {
              name: 'tags',
              widget: 'relation',
              collection: 'events',
              value_field: '{{start}}-{{slug}}',
            },
            { name: 'plain', widget: 'relation', collection: 'pages', value_field: 'start' },
            {
              name: 'file',
              widget: 'relation',
              collection: 'files',
              file: 'f',
              value_field: 'start',
            },
            {
              name: 'single',
              widget: 'relation',
              collection: '_singletons',
              file: 's',
              value_field: 'start',
            },
            { name: 'missing', widget: 'relation', collection: 'nope', value_field: 'start' },
            {
              name: 'many',
              widget: 'relation',
              value_field: 'start',
              collections: ['events', { collection: 'pages' }, 5],
            },
            {
              name: 'none',
              widget: 'relation',
              value_field: 'start',
              collections: ['pages'],
            },
          ],
          index_file: { fields: [dateField] },
          field_groups: [{ name: 'g', fields: [{ name: 'x', widget: 'string' }] }],
        },
        { name: 'docs', files: [{ name: 'a', fields: [dateField] }], index_file: true },
      ],
      singletons: [{ name: 's', fields: [dateField] }, { divider: true }, null],
    });

    const posts = collections[4];
    const [, event, tags, plain, file, single, missing, many, none] = posts.fields;

    expect(event.value_field).toBe('start.datetime');
    expect(event.display_fields).toEqual(['start']);
    expect(event.sort_by).toEqual({ field: 'start.datetime' });
    expect(event.filters).toEqual([
      {
        field: 'start.datetime',
        values: ['{{fields.start.datetime}}', '{{fields.title}}', 1],
      },
    ]);
    expect(tags.value_field).toBe('{{start.datetime}}-{{slug}}');
    expect(plain.value_field).toBe('start');
    expect(file.value_field).toBe('start.datetime');
    expect(single.value_field).toBe('start.datetime');
    expect(missing.value_field).toBe('start');
    expect(many.collections).toEqual([
      { collection: 'events', value_field: 'start.datetime' },
      { collection: 'pages' },
      5,
    ]);
    expect(many.value_field).toBe('start');
    expect(none.collections).toEqual(['pages']);
    expect(singletons[0].fields[0].widget).toBe('object');
  });
});
