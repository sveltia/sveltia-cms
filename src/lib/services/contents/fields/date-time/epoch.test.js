import { afterAll, describe, expect, test } from 'vitest';

import { getDateTimeFieldDisplayValue } from './display.js';
import { getEpochInTimeZone, getZoneOffset, parseOffset } from './epoch.js';
import { getDate } from './parse.js';
import { getCurrentValue, getInputValue } from './value.js';
import { changeTimeZone } from './zoned.js';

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
 * Get the value to store for an input value.
 * @param {string} inputValue Input value.
 * @param {string} timeZone Time zone of the field.
 * @param {Record<string, any>} [options] Field options.
 * @returns {string | undefined} Value.
 */
const store = (inputValue, timeZone, options = {}) =>
  getCurrentValue({
    inputValue,
    currentValue: '',
    fieldConfig: field({ input_timezone: timeZone, ...options }),
    timeZone,
  });

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/**
 * Get the wall-clock time of an instant in a time zone with `Intl`, independently of the code under
 * test.
 * @param {number | Date} date Instant.
 * @param {string} timeZone Time zone.
 * @returns {string} Time in the `YYYY-MM-DDTHH:mm` format.
 */
const getWallTime = (date, timeZone) => {
  const formatter =
    formatters.get(timeZone) ??
    new Intl.DateTimeFormat('sv-SE', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

  formatters.set(timeZone, formatter);

  return formatter.format(date).replace(' ', 'T');
};

describe('browser zone with a UTC offset of zero for part of the year', () => {
  test('stores a time in the chosen zone around the browser’s DST change', () => {
    process.env.TZ = 'Europe/London';

    expect(store('2026-03-29T05:00', 'Asia/Tokyo')).toBe('2026-03-29T05:00:00+09:00');
    expect(store('2026-03-29T05:00', 'Asia/Tokyo', { output_utc: true })).toBe(
      '2026-03-28T20:00:00Z',
    );
    expect(store('2026-03-29T05:00', 'Asia/Tokyo', { format: 'YYYY-MM-DD HH:mm Z X' })).toBe(
      `2026-03-29 05:00 +09:00 ${Date.UTC(2026, 2, 28, 20) / 1000}`,
    );
    expect(getDate('2026-03-29T05:00', field({ input_timezone: 'Asia/Tokyo' }))).toEqual(
      new Date('2026-03-28T20:00:00Z'),
    );
  });

  test('keeps the wall time when the zone is changed', () => {
    process.env.TZ = 'Europe/London';

    expect(
      changeTimeZone({
        value: '2024-03-31T05:00:00-04:00',
        fieldConfig: field(),
        oldTimeZone: 'America/New_York',
        newTimeZone: 'Asia/Kolkata',
      }),
    ).toBe('2024-03-31T05:00:00+05:30');
  });

  test('works in Atlantic/Azores', () => {
    process.env.TZ = 'Atlantic/Azores';

    expect(store('2026-03-29T05:00', 'Asia/Tokyo')).toBe('2026-03-29T05:00:00+09:00');
  });

  test('reads a custom format back as written', () => {
    process.env.TZ = 'Europe/London';

    const fieldConfig = field({ input_timezone: 'Asia/Tokyo', format: 'YYYY-MM-DD HH:mm' });
    const currentValue = '2026-03-29 05:00';

    expect(getInputValue({ currentValue, fieldConfig, timeZone: 'Asia/Tokyo' })).toBe(
      '2026-03-29T05:00',
    );
    expect(
      getDateTimeFieldDisplayValue({
        locale: '_default',
        fieldConfig: field({ input_timezone: 'Asia/Tokyo', format: 'YYYY-MM-DD HH:mm Z' }),
        currentValue: '2026-03-28T20:00:00Z',
      }),
    ).toBe('2026-03-29 05:00 +09:00');
    expect(
      getDateTimeFieldDisplayValue({
        locale: '_default',
        fieldConfig: field({ input_timezone: 'Asia/Tokyo', format: 'YYYY-MM-DD HH:mm Z' }),
        currentValue: '2026-03-29 05:00 +09:00',
      }),
    ).toBe('2026-03-29 05:00 +09:00');
  });

  test('stores a time in the chosen zone around the autumn change', () => {
    process.env.TZ = 'Europe/London';

    expect(store('2026-10-24T18:30', 'America/Los_Angeles')).toBe('2026-10-24T18:30:00-07:00');
    expect(store('2026-10-25T01:30', 'America/Los_Angeles', { output_utc: true })).toBe(
      '2026-10-25T08:30:00Z',
    );
  });

  test('resolves a skipped time forward, keeping the seconds', () => {
    process.env.TZ = 'Europe/London';

    expect(store('2026-03-08T02:30:15', 'America/New_York')).toBe('2026-03-08T03:30:15-04:00');
  });

  test.each([
    ['Europe/London', 'Asia/Tokyo'],
    ['Atlantic/Azores', 'America/New_York'],
    ['Europe/Dublin', 'Australia/Lord_Howe'],
  ])('round trips every hour of a year, browser in %s, field in %s', (browserZone, zone) => {
    process.env.TZ = browserZone;

    const fieldConfig = field({ input_timezone: zone });
    /** @type {string[]} */
    const failures = [];

    for (let epoch = Date.UTC(2026, 0); epoch < Date.UTC(2027, 0); epoch += 3_600_000) {
      const wallTime = getWallTime(epoch, zone);
      const value = String(store(wallTime, zone));
      const date = getDate(wallTime, fieldConfig);

      if (
        !value.startsWith(wallTime) ||
        getWallTime(new Date(value), zone) !== wallTime ||
        !date ||
        getWallTime(date, zone) !== wallTime
      ) {
        failures.push(`${wallTime} → ${value}`);
      }
    }

    expect(failures).toEqual([]);
  });
});

describe('getZoneOffset()', () => {
  test('returns the offset in minutes, including seconds of a local mean time', () => {
    expect(getZoneOffset(Date.UTC(2026, 0), 'UTC')).toBe(0);
    expect(getZoneOffset(Date.UTC(2026, 0), 'Asia/Kolkata')).toBe(330);
    expect(getZoneOffset(Date.UTC(2026, 0), 'America/New_York')).toBe(-300);
    expect(getZoneOffset(Date.UTC(1800, 0), 'Asia/Tokyo')).toBeCloseTo(558 + 59 / 60);
  });

  test('returns zero for an invalid instant, and throws for an invalid zone', () => {
    expect(getZoneOffset(Number.NaN, 'Asia/Tokyo')).toBe(0);
    // Beyond the last instant a `Date` can hold
    expect(getZoneOffset(8.64e15 + 1, 'Asia/Tokyo')).toBe(0);
    expect(getEpochInTimeZone(Number.NaN, 'Asia/Tokyo').epoch).toBeNaN();
    expect(() => getZoneOffset(0, 'Nowhere')).toThrow(RangeError);
  });
});

describe('parseOffset()', () => {
  test('returns the offset in minutes', () => {
    expect(parseOffset('+09:00')).toBe(540);
    expect(parseOffset('-0830')).toBe(-510);
    expect(parseOffset('nothing')).toBe(0);
  });
});
