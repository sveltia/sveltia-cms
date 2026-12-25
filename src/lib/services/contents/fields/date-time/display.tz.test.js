import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

import { getDateTimeFieldDisplayValue } from './display.js';
import { loadDayjsLocales } from './locales.js';
import { getCurrentValue, getInputValue } from './value.js';
import { getZonedFieldConfig } from './zoned.js';

/**
 * @import { DateTimeField } from '$lib/types/public';
 */

const { loadLocaleData } = vi.hoisted(() => ({
  /**
   * Load the installed locale file rather than the one on UNPKG.
   * @param {string} key Day.js locale key.
   * @returns {Promise<ILocale>} Locale data.
   */
  loadLocaleData: async (key) =>
    (await import(`../../../../../../node_modules/dayjs/esm/locale/${key}.js`)).default,
}));

vi.mock('$lib/services/contents/fields/date-time/locale-loader', () => ({ loadLocaleData }));

vi.stubEnv('TZ', 'Asia/Tokyo');

beforeAll(async () => {
  await loadDayjsLocales(['fr']);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

/**
 * Get the subfield of a date with a time zone next to it.
 * @param {Record<string, any>} [options] Options.
 * @returns {DateTimeField} Field configuration.
 */
const field = (options = {}) =>
  /** @type {any} */ ({
    name: 'datetime',
    widget: 'datetime',
    output_utc: true,
    format: 'YYYY-MM-DD HH:mm',
    _timeZoneName: 'tz',
    ...options,
  });

/**
 * Enter a wall-clock time in a zone, and get what is stored, shown in the input and displayed.
 * @param {string} inputValue Input value.
 * @param {string} zone Picked zone.
 * @param {Record<string, any>} [options] Field options.
 * @param {string} [locale] Locale.
 * @returns {{ stored: any, input: any, display: string }} Values.
 */
const enter = (inputValue, zone, options = {}, locale = 'en') => {
  const fieldConfig = getZonedFieldConfig(field(options), zone);
  const timeZone = zone === 'UTC' ? undefined : zone;

  const stored = getCurrentValue({
    inputValue,
    currentValue: '',
    fieldConfig,
    timeZone,
    locale,
  });

  return {
    stored,
    input: getInputValue({ currentValue: stored, fieldConfig, timeZone, locale }),
    display: getDateTimeFieldDisplayValue({ locale, fieldConfig, currentValue: stored }),
  };
};

describe('getDateTimeFieldDisplayValue() with a picked time zone and `output_utc`', () => {
  test('shows a value in a custom format in the picked zone', () => {
    expect(enter('2027-03-01T14:30', 'America/New_York')).toEqual({
      stored: '2027-03-01 19:30',
      input: '2027-03-01T14:30',
      display: '2027-03-01 14:30',
    });
  });

  test('shows a value in a format with an offset token in the picked zone', () => {
    const options = { format: 'YYYY-MM-DD HH:mm Z' };

    expect(enter('2027-03-01T14:30', 'America/New_York', options)).toMatchObject({
      stored: '2027-03-01 19:30 +00:00',
      display: '2027-03-01 14:30 -05:00',
    });
  });

  test('writes a localized format in the locale', () => {
    const options = { format: 'D MMMM YYYY HH:mm', localize_format: true };

    expect(enter('2027-03-01T14:30', 'America/New_York', options, 'fr').display).toBe(
      '1 mars 2027 14:30',
    );
  });

  test('shows a value in UTC with the `UTC` zone', () => {
    expect(enter('2027-03-01T14:30', 'UTC')).toEqual({
      stored: '2027-03-01 14:30',
      input: '2027-03-01T14:30',
      display: '2027-03-01 14:30',
    });
  });

  test.each([
    [{ format: 'YYYY-MM-DD', time_format: false }, '2027-03-01'],
    [{ format: 'HH:mm', date_format: false }, '14:30'],
  ])('shows a date or time on its own as written: %j', (options, value) => {
    const fieldConfig = getZonedFieldConfig(field(options), 'America/New_York');

    expect(getDateTimeFieldDisplayValue({ locale: 'en', fieldConfig, currentValue: value })).toBe(
      value,
    );
  });

  test('shows a value in the field’s own time zone without a stored zone', () => {
    const fieldConfig = getZonedFieldConfig(field({ input_timezone: 'America/New_York' }), '');

    expect(
      getDateTimeFieldDisplayValue({
        locale: 'en',
        fieldConfig,
        currentValue: '2027-03-01 19:30',
      }),
    ).toBe('2027-03-01 14:30');
  });

  test('shows nothing for a value that can’t be parsed', () => {
    const fieldConfig = getZonedFieldConfig(field(), 'America/New_York');
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(getDateTimeFieldDisplayValue({ locale: 'en', fieldConfig, currentValue: 'soon' })).toBe(
      '',
    );
    spy.mockRestore();
  });
});

describe('getDateTimeFieldDisplayValue() with `output_utc` and a custom format', () => {
  /**
   * Display the stored value of a plain DateTime field.
   * @param {string} currentValue Stored value.
   * @param {Record<string, any>} [options] Field options.
   * @param {Record<string, any>} [args] Other arguments.
   * @returns {string} Display value.
   */
  const show = (currentValue, options = {}, args = {}) =>
    getDateTimeFieldDisplayValue({
      locale: 'en',
      fieldConfig: field({
        input_timezone: 'America/New_York',
        _timeZoneName: undefined,
        ...options,
      }),
      currentValue,
      ...args,
    });

  test('shows a value in the time zone of the field', () => {
    expect(show('2027-03-01 19:30')).toBe('2027-03-01 14:30');
    // Daylight saving time
    expect(show('2027-07-01 18:30')).toBe('2027-07-01 14:30');
    expect(show('2027-03-01 19:30 +00:00', { format: 'YYYY-MM-DD HH:mm Z' })).toBe(
      '2027-03-01 14:30 -05:00',
    );
    // Written before the format was set
    expect(show('2027-03-01T19:30:00Z')).toBe('2027-03-01 14:30');
  });

  test('shows a value in the browser’s time zone with a local or no input time zone', () => {
    expect(show('2027-03-01 19:30', { input_timezone: 'local' })).toBe('2027-03-02 04:30');
    expect(show('2027-03-01 19:30', { input_timezone: undefined })).toBe('2027-03-02 04:30');
  });

  test.each([
    [{ input_timezone: 'utc' }, '2027-03-01 19:30'],
    [{ output_utc: false }, '2027-03-01 19:30'],
    [{ format: 'YYYY-MM-DDTHH:mm:ss[Z]' }, '2027-03-01T19:30:00Z'],
    [{ format: 'YYYY-MM-DD HH:mm [UTC]' }, '2027-03-01 19:30 UTC'],
    [{ format: 'YYYY-MM-DDTHH:mm[+00:00]' }, '2027-03-01T19:30+00:00'],
    [{ format: 'YYYY-MM-DD HH:mm:ss +0000' }, '2027-03-01 19:30:00 +0000'],
    [{ format: 'YYYY-MM-DD HH:mm UTC' }, '2027-03-01 19:30 UTC'],
    [{ format: 'YYYY-MM-DD', time_format: false }, '2027-03-01'],
    [{ format: 'HH:mm', date_format: false }, '19:30'],
    [{ format: 'YYYY-MM-DD' }, '2027-03-01'],
  ])('shows a value as written: %j', (options, value) => {
    expect(show(value, options)).toBe(value);
  });

  test('keeps the stored time if the value isn’t to be displayed', () => {
    expect(show('2027-03-01 19:30', {}, { forDisplay: false })).toBe('2027-03-01 19:30');
  });
});

describe('time-only value in a picked zone with `output_utc`', () => {
  test.each([{ format: 'HH:mm' }, {}])(
    'keeps input, stored and displayed time the same',
    (opts) => {
      const config = getZonedFieldConfig(
        /** @type {any} */ ({
          widget: 'datetime',
          name: 'datetime',
          date_format: false,
          output_utc: true,
          _timeZoneName: 'tz',
          ...opts,
        }),
        'America/New_York',
      );

      const timeZone = 'America/New_York';

      const stored = getCurrentValue({
        inputValue: '10:00',
        currentValue: '',
        fieldConfig: config,
        timeZone,
      });

      expect(stored).toMatch(/^10:00/);
      expect(getInputValue({ currentValue: stored, fieldConfig: config, timeZone })).toBe('10:00');
      expect(
        getDateTimeFieldDisplayValue({ currentValue: stored, fieldConfig: config, locale: 'en' }),
      ).toContain('10:00');
    },
  );
});
