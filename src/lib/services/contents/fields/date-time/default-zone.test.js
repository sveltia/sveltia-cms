import { describe, expect, test, vi } from 'vitest';

import { expandConfigDateTimeFields } from '$lib/services/config/date-time-fields';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { resetField } from '$lib/services/contents/draft/update/reset';

process.env.TZ = 'Europe/Paris';
vi.stubGlobal('isSecureContext', true);

/**
 * Get an expanded field list with a `start` DateTime field.
 * @param {Record<string, any>} [options] Field options.
 * @returns {any[]} Fields.
 */
const fields = (options = {}) => {
  const config = {
    collections: [
      {
        name: 'a',
        folder: 'a',
        fields: [
          {
            name: 'start',
            widget: 'datetime',
            input_timezone: 'America/New_York',
            fields: [{ name: 'tz', property: 'timezone' }, 'datetime'],
            ...options,
          },
        ],
      },
    ],
  };

  expandConfigDateTimeFields(/** @type {any} */ (config));

  return /** @type {any} */ (config.collections[0]).fields;
};

/**
 * Get default values.
 * @param {any[]} list Fields.
 * @param {Record<string, string>} [dynamicValues] URL values.
 * @returns {any} Values.
 */
const get = (list, dynamicValues) =>
  getDefaultValues({ fields: list, locale: 'en', defaultLocale: 'en', dynamicValues });

describe('default dates get a time zone', () => {
  test('literal without offset keeps the wall time', () => {
    expect(get(fields({ default: '2027-03-01T10:00' }))).toMatchObject({
      'start.datetime': '2027-03-01T10:00:00-05:00',
      'start.tz': 'America/New_York',
    });
  });

  test('literal with offset keeps the instant', () => {
    expect(get(fields({ default: '2027-03-01T10:00:00+01:00' }))['start.datetime']).toBe(
      '2027-03-01T04:00:00-05:00',
    );
  });

  test('{{now}} is the time in the zone', () => {
    vi.useFakeTimers({ now: new Date('2027-03-01T15:30:00Z') });

    expect(get(fields({ default: '{{now}}' }))).toMatchObject({
      'start.datetime': '2027-03-01T10:30:00-05:00',
      'start.tz': 'America/New_York',
    });

    vi.useRealTimers();
  });

  test('custom format with output_utc keeps the wall time', () => {
    const list = fields({
      default: '2027-03-01 10:00',
      format: 'YYYY-MM-DD HH:mm',
      output_utc: true,
    });

    expect(get(list)['start.datetime']).toBe('2027-03-01 15:00');
  });

  test('date only keeps the date', () => {
    expect(get(fields({ default: '2027-03-01', time_format: false }))).toMatchObject({
      'start.datetime': '2027-03-01',
      'start.tz': 'America/New_York',
    });
  });

  test('URL values, and an explicit zone wins', () => {
    expect(
      get(fields(), { 'start.datetime': '2027-03-01T10:00', 'start.tz': 'Asia/Tokyo' }),
    ).toMatchObject({
      'start.datetime': '2027-03-01T10:00:00+09:00',
      'start.tz': 'Asia/Tokyo',
    });
    expect(
      get(fields({ required: false }), { 'start.datetime': '2027-03-01T10:00' }),
    ).toMatchObject({ 'start.tz': 'America/New_York' });
  });

  test('an invalid zone is replaced', () => {
    expect(
      get(fields({ default: '2027-03-01T10:00' }), { 'start.tz': 'Nowhere' })['start.tz'],
    ).toBe('America/New_York');
  });

  test('no date means no zone', () => {
    expect(get(fields())['start.tz']).toBe('');
    expect(get(fields(), { 'start.tz': 'Asia/Tokyo' })['start.tz']).toBe('');
    expect(get(fields({ required: false }))).toEqual({ start: null });
  });

  test('parent defaults', () => {
    const [start] = fields();

    expect(
      get([
        {
          name: 'list',
          widget: 'list',
          fields: [start],
          default: [{ start: '2027-03-01T10:00' }, {}],
        },
      ]),
    ).toMatchObject({
      'list.0.start.datetime': '2027-03-01T10:00:00-05:00',
      'list.0.start.tz': 'America/New_York',
      'list.1.start.tz': '',
    });
    expect(
      get([
        {
          name: 'o',
          widget: 'object',
          fields: [start],
          default: { start: { datetime: '2027-03-01T10:00', tz: 'Asia/Tokyo' } },
        },
      ]),
    ).toMatchObject({
      'o.start.datetime': '2027-03-01T10:00:00+09:00',
      'o.start.tz': 'Asia/Tokyo',
    });
  });

  test('URL values are ignored for list items, as for other fields', () => {
    const [start] = fields({ default: '2027-03-01T10:00' });

    expect(
      get([{ name: 'list', widget: 'list', fields: [start], default: [{}] }], {
        'list.0.start.datetime': '{{now}}',
      }),
    ).toMatchObject({
      'list.0.start.datetime': '2027-03-01T10:00:00-05:00',
      'list.0.start.tz': 'America/New_York',
    });
  });

  test('localized default', () => {
    const list = fields({ i18n: true, default_localized: { fr: '2027-03-02T09:00' } });

    expect(getDefaultValues({ fields: list, locale: 'fr', defaultLocale: 'en' })).toMatchObject({
      'start.datetime': '2027-03-02T09:00:00-05:00',
      'start.tz': 'America/New_York',
    });
  });
});

describe('values that can’t be zoned', () => {
  test('an unreadable date and an unknown zone are left as they are', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(get(fields({ default: 'soon' }))['start.datetime']).toBe('soon');
    expect(get(fields({ default: '2027-03-01T10:00', input_timezone: 'No/Zone' }))).toMatchObject({
      'start.datetime': '2027-03-01T10:00',
      'start.tz': '',
    });

    error.mockRestore();
  });

  test('a field without a time zone', () => {
    const [start] = fields({ fields: ['datetime'], default: '2027-03-01T10:00' });

    expect(get([start])['start.datetime']).toBe('2027-03-01T10:00');
    expect(
      get([
        {
          name: 'o',
          widget: 'object',
          fields: [start],
          default: { start: '2027-03-01T10:00' },
        },
      ])['o.start.datetime'],
    ).toBe('2027-03-01T10:00');
  });
});

describe('restoring the default value', () => {
  const list = fields({ default: '2027-03-01T10:00' });

  /**
   * Restore the field in a draft holding the given values.
   * @param {Record<string, any>} values Values.
   * @returns {Record<string, any>} Values afterwards.
   */
  const restore = (values) => {
    const draft = /** @type {any} */ ({
      collectionName: 'a',
      isIndexFile: false,
      defaultLocale: 'en',
      currentValues: { en: values },
    });

    resetField({ draft, fieldConfig: list[0], keyPath: 'start', locale: 'en', action: 'restore' });

    return draft.currentValues.en;
  };

  test('gives the date its zone back', () => {
    expect(
      restore({ 'start.datetime': '2027-05-01T00:00:00+09:00', 'start.tz': 'Asia/Tokyo' }),
    ).toMatchObject({
      'start.datetime': '2027-03-01T10:00:00-05:00',
      'start.tz': 'America/New_York',
    });
  });

  test('leaves a field without a default date alone', () => {
    const [start] = fields();

    const draft = /** @type {any} */ ({
      collectionName: 'a',
      isIndexFile: false,
      defaultLocale: 'en',
      currentValues: { en: { 'start.datetime': '2027-05-01T00:00', 'start.tz': 'Asia/Tokyo' } },
    });

    resetField({ draft, fieldConfig: start, keyPath: 'start', locale: 'en', action: 'restore' });

    expect(draft.currentValues.en['start.tz']).toBe('');
  });

  test('a parent default without a date', () => {
    const [start] = fields();

    expect(
      get([{ name: 'o', widget: 'object', fields: [start], default: { start: {} } }]),
    ).not.toHaveProperty(['o.start.tz', 'America/New_York']);
    expect(
      get([{ name: 'o', widget: 'object', fields: [start], default: { start: null } }]),
    ).toMatchObject({ 'o.start': null });
  });
});
