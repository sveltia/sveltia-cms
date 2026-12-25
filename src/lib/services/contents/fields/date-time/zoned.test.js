import { afterAll, describe, expect, test, vi } from 'vitest';

import { parseDateTimeConfig } from './config.js';
import { changeTimeZone, getZonedFieldConfig, resolveDateTimeFieldConfig } from './zoned.js';

/**
 * @import { DateTimeField } from '$lib/types/public';
 */

const { TZ } = process.env;

afterAll(() => {
  process.env.TZ = TZ;
});

/**
 * Make a DateTime field configuration.
 * @param {Record<string, any>} [options] Options.
 * @returns {DateTimeField} Field configuration.
 */
const field = (options = {}) =>
  /** @type {DateTimeField} */ ({ name: 'datetime', widget: 'datetime', ...options });

/**
 * Change the time zone of a value.
 * @param {any} value Value.
 * @param {string | undefined} oldTimeZone Previous zone.
 * @param {string | undefined} newTimeZone New zone.
 * @param {Record<string, any>} [options] Field options.
 * @param {string} [locale] Locale.
 * @returns {any} Result.
 */
const change = (value, oldTimeZone, newTimeZone, options = {}, locale = undefined) =>
  changeTimeZone({ value, fieldConfig: field(options), oldTimeZone, newTimeZone, locale });

describe('getZonedFieldConfig()', () => {
  test('returns the given configuration without a valid zone', () => {
    const config = field();

    expect(getZonedFieldConfig(config, undefined)).toBe(config);
    expect(getZonedFieldConfig(config, '')).toBe(config);
    expect(getZonedFieldConfig(config, 'Nowhere')).toBe(config);
    expect(getZonedFieldConfig(config, 5)).toBe(config);
  });

  test('sets `input_timezone`, returning the same object for the same zone', () => {
    const config = field({ input_timezone: 'America/New_York' });
    const tokyo = getZonedFieldConfig(config, 'Asia/Tokyo');

    expect(tokyo).toMatchObject({ input_timezone: 'Asia/Tokyo', output_utc: false });
    expect(tokyo).not.toBe(config);
    expect(getZonedFieldConfig(config, 'Asia/Tokyo')).toBe(tokyo);
    expect(getZonedFieldConfig(config, 'Europe/Paris')).not.toBe(tokyo);
    expect(config.input_timezone).toBe('America/New_York');
    expect(parseDateTimeConfig(tokyo).singleCustomTimeZone).toBe('Asia/Tokyo');
  });

  test('turns `UTC` into `utc`', () => {
    expect(parseDateTimeConfig(getZonedFieldConfig(field(), 'UTC')).utc).toBe(true);
  });

  test('keeps the original `output_utc`, including one from `picker_utc`', () => {
    expect(getZonedFieldConfig(field({ picker_utc: true }), 'Asia/Tokyo').output_utc).toBe(true);
    expect(getZonedFieldConfig(field({ output_utc: true }), 'Asia/Tokyo').output_utc).toBe(true);
    expect(
      getZonedFieldConfig(field({ picker_utc: true, output_utc: false }), 'Asia/Tokyo').output_utc,
    ).toBe(false);
  });
});

describe('resolveDateTimeFieldConfig()', () => {
  const config = /** @type {any} */ (field({ _timeZoneName: 'tz' }));

  test('returns the zoned configuration for the zone stored next to the date', () => {
    const valueMap = { 'events.0.start.tz': 'Asia/Tokyo', 'body:c1:start.tz': 'UTC' };

    expect(
      resolveDateTimeFieldConfig({
        fieldConfig: config,
        keyPath: 'events.0.start.datetime',
        valueMap,
      }),
    ).toBe(getZonedFieldConfig(config, 'Asia/Tokyo'));
    expect(
      resolveDateTimeFieldConfig({
        fieldConfig: config,
        keyPath: 'body:c1:start.datetime',
        valueMap,
      }),
    ).toBe(getZonedFieldConfig(config, 'UTC'));
  });

  test('returns the given configuration without a stored zone', () => {
    expect(
      resolveDateTimeFieldConfig({ fieldConfig: config, keyPath: 'start.datetime', valueMap: {} }),
    ).toBe(config);
  });

  test('returns any other field’s configuration as is', () => {
    const other = field();

    expect(resolveDateTimeFieldConfig({ fieldConfig: other, keyPath: 'a', valueMap: {} })).toBe(
      other,
    );
    expect(
      resolveDateTimeFieldConfig({
        fieldConfig: /** @type {any} */ (undefined),
        keyPath: 'a',
        valueMap: {},
      }),
    ).toBeUndefined();
  });
});

describe.each(['UTC', 'Asia/Tokyo', 'America/New_York', 'Australia/Lord_Howe'])(
  'changeTimeZone() in a browser in %s',
  (browserTimeZone) => {
    /**
     * Change the time zone in the browser time zone of the suite.
     * @param {Parameters<typeof change>} args Arguments.
     * @returns {any} Result.
     */
    const run = (...args) => {
      process.env.TZ = browserTimeZone;

      return change(...args);
    };

    const NY = 'America/New_York';
    const TOKYO = 'Asia/Tokyo';

    test('keeps the wall time and rewrites the offset', () => {
      expect(run('2027-03-01T14:30:00-05:00', NY, TOKYO)).toBe('2027-03-01T14:30:00+09:00');
      expect(run('2027-03-01T14:30:45+09:00', TOKYO, 'Asia/Kolkata')).toBe(
        '2027-03-01T14:30:45+05:30',
      );
    });

    test('starts from the plain field behaviour without an old zone', () => {
      expect(run('2027-03-01T14:30:00-05:00', '', TOKYO, { input_timezone: NY })).toBe(
        '2027-03-01T14:30:00+09:00',
      );
      expect(run('2027-03-01T14:30:00', undefined, TOKYO)).toBe('2027-03-01T14:30:00+09:00');
      expect(run('2027-03-01T14:30:00Z', '', TOKYO, { input_timezone: 'utc' })).toBe(
        '2027-03-01T14:30:00+09:00',
      );
    });

    test('goes back to the plain field behaviour without a new zone', () => {
      expect(run('2027-03-01T14:30:45+09:00', TOKYO, '')).toBe('2027-03-01T14:30:45');
      expect(run('2027-03-01T14:30:00+09:00', TOKYO, undefined, { input_timezone: NY })).toBe(
        '2027-03-01T14:30:00-05:00',
      );
    });

    test('converts to and from UTC', () => {
      expect(run('2027-03-01T14:30:45-05:00', NY, 'UTC')).toBe('2027-03-01T14:30:45Z');
      expect(run('2027-03-01T14:30:45Z', 'UTC', NY)).toBe('2027-03-01T14:30:45-05:00');
    });

    test('stores UTC with `output_utc`', () => {
      const options = { output_utc: true };

      // 14:30 in New York → 14:30 in Tokyo
      expect(run('2027-03-01T19:30:45Z', NY, TOKYO, options)).toBe('2027-03-01T05:30:45Z');
      expect(run('2027-03-01T19:30:00Z', NY, 'UTC', options)).toBe('2027-03-01T14:30:00Z');
    });

    test('rewrites a custom format', () => {
      expect(run('2027-03-01 14:30 -05:00', NY, TOKYO, { format: 'YYYY-MM-DD HH:mm Z' })).toBe(
        '2027-03-01 14:30 +09:00',
      );
      // Without an offset, the value doesn’t change unless stored in UTC
      expect(run('2027-03-01 14:30:45', NY, TOKYO, { format: 'YYYY-MM-DD HH:mm:ss' })).toBe(
        '2027-03-01 14:30:45',
      );
      expect(
        run('2027-03-01 19:30', NY, TOKYO, { format: 'YYYY-MM-DD HH:mm', output_utc: true }),
      ).toBe('2027-03-01 05:30');
    });

    test('rewrites a Unix timestamp, even as a number', () => {
      // 14:30 in New York → 14:30 in Tokyo
      expect(run(1803929400, NY, TOKYO, { format: 'X' })).toBe('1803879000');
      expect(run('1803929400', NY, TOKYO, { format: 'X' })).toBe('1803879000');
    });

    test('keeps the locale of `localize_format`', () => {
      const options = { format: 'D MMMM YYYY HH:mm Z', localize_format: 'en' };

      expect(run('1 March 2027 14:30 -05:00', NY, TOKYO, options, 'fr')).toBe(
        '1 March 2027 14:30 +09:00',
      );
    });

    test('moves a time skipped by DST forward', () => {
      expect(run('2027-03-14T02:30:00+09:00', TOKYO, NY)).toBe('2027-03-14T03:30:00-04:00');
    });

    test('picks an instant for a time repeated by DST like the input does', () => {
      // The later one (standard time) here
      expect(run('2027-11-07T01:30:00+09:00', TOKYO, NY)).toBe('2027-11-07T01:30:00-05:00');
      expect(run('2027-10-31T02:30:00+09:00', TOKYO, 'Europe/Berlin')).toBe(
        '2027-10-31T02:30:00+01:00',
      );
      // The earlier one (daylight saving time) here
      expect(run('2027-04-04T02:30:00+09:00', TOKYO, 'Australia/Sydney')).toBe(
        '2027-04-04T02:30:00+11:00',
      );
    });

    test('returns the value as is if the zone doesn’t change', () => {
      expect(run('2027-03-01T14:30:00', TOKYO, TOKYO)).toBe('2027-03-01T14:30:00');
    });

    test('returns a value that has only a date or a time as is', () => {
      expect(run('2027-03-01', NY, TOKYO)).toBe('2027-03-01');
      expect(run('14:30', NY, TOKYO)).toBe('14:30');
      expect(run('14:30:00Z', 'UTC', TOKYO)).toBe('14:30:00Z');
      expect(run('2027-03-01', NY, TOKYO, { type: 'date' })).toBe('2027-03-01');
      expect(run('2027-03-01T00:00:00Z', NY, TOKYO, { time_format: false })).toBe(
        '2027-03-01T00:00:00Z',
      );
      expect(run('14:30:00', NY, TOKYO, { type: 'time' })).toBe('14:30:00');
      expect(run('01/03/2027', NY, TOKYO, { format: 'DD/MM/YYYY' })).toBe('01/03/2027');
      expect(run('2.30 PM', NY, TOKYO, { format: 'h.mm A' })).toBe('2.30 PM');
    });

    test('returns an empty or unparsable value as is', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      expect(run('', NY, TOKYO)).toBe('');
      expect(run(undefined, NY, TOKYO)).toBeUndefined();
      expect(run(5, NY, TOKYO)).toBe(5);
      expect(run('not a date', NY, TOKYO)).toBe('not a date');
      error.mockRestore();
    });
  },
);
