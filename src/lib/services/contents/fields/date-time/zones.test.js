import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  getCanonicalTimeZone,
  getInitialZone,
  getTimeZoneOptionLabel,
  getTimeZones,
  isValidTimeZone,
} from './zones.js';

/**
 * @import { DateTimeField } from '$lib/types/public';
 */

/**
 * Make a DateTime field configuration.
 * @param {Partial<DateTimeField>} [options] Options.
 * @returns {DateTimeField} Field configuration.
 */
const field = (options = {}) => /** @type {DateTimeField} */ ({ name: 'd', ...options });
const { DateTimeFormat } = Intl;

/**
 * Make `Intl.DateTimeFormat().resolvedOptions()` report the given time zone, while formatters given
 * options keep working.
 * @param {() => Intl.ResolvedDateTimeFormatOptions} resolvedOptions Replacement.
 */
const mockBrowserTimeZone = (resolvedOptions) => {
  /**
   * Stand in for the constructor, which an arrow function can’t.
   * @param {any[]} args Arguments.
   * @returns {any} Formatter.
   */
  const DateTimeFormatMock = function DateTimeFormatMock(...args) {
    return args.length ? new DateTimeFormat(...args) : { resolvedOptions };
  };

  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(/** @type {any} */ (DateTimeFormatMock));
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isValidTimeZone()', () => {
  test('accepts the names the browser knows', () => {
    expect(isValidTimeZone('Asia/Tokyo')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Asia/Calcutta')).toBe(true);
    // Cached
    expect(isValidTimeZone('Asia/Tokyo')).toBe(true);
  });

  test('rejects anything else', () => {
    expect(isValidTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(undefined)).toBe(false);
    expect(isValidTimeZone(9)).toBe(false);
  });
});

describe('getCanonicalTimeZone()', () => {
  test('maps a legacy name to the current one', () => {
    expect(getCanonicalTimeZone('Asia/Calcutta')).toBe('Asia/Kolkata');
    expect(getCanonicalTimeZone('Europe/Kiev')).toBe('Europe/Kyiv');
    expect(getCanonicalTimeZone('America/Buenos_Aires')).toBe('America/Argentina/Buenos_Aires');
  });

  test('keeps any other name', () => {
    expect(getCanonicalTimeZone('Asia/Tokyo')).toBe('Asia/Tokyo');
    expect(getCanonicalTimeZone('Nowhere')).toBe('Nowhere');
  });

  test('keeps the legacy name if the browser doesn’t accept the current one', async () => {
    vi.resetModules();

    /**
     * Reject any time zone.
     * @throws {RangeError} Always.
     */
    const DateTimeFormatMock = function DateTimeFormatMock() {
      throw new RangeError('Invalid time zone');
    };

    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(/** @type {any} */ (DateTimeFormatMock));

    const zones = await import('./zones.js');

    expect(zones.getCanonicalTimeZone('Asia/Calcutta')).toBe('Asia/Calcutta');
  });
});

describe('getTimeZones()', () => {
  test('lists the current names, sorted and unique, with UTC', () => {
    const zones = getTimeZones();

    expect(zones).toContain('UTC');
    expect(zones).toContain('Asia/Kolkata');
    expect(zones).not.toContain('Asia/Calcutta');
    expect(zones).toEqual([...new Set(zones)].sort());
    expect(zones.every((zone) => isValidTimeZone(zone))).toBe(true);
    expect(getTimeZones([])).toEqual(zones);
  });

  test('lists the given options in their order', () => {
    expect(getTimeZones(['Asia/Tokyo', 'America/New_York', 'Asia/Tokyo'])).toEqual([
      'Asia/Tokyo',
      'America/New_York',
    ]);
  });

  test('returns a copy', () => {
    getTimeZones().length = 0;

    expect(getTimeZones()).toContain('UTC');
  });
});

describe('getInitialZone()', () => {
  test('uses the configured zone', () => {
    expect(getInitialZone(field({ input_timezone: 'Asia/Tokyo' }))).toBe('Asia/Tokyo');
    expect(getInitialZone(field({ input_timezone: 'utc' }))).toBe('UTC');
    expect(getInitialZone(field({ picker_utc: true }))).toBe('UTC');
  });

  test('uses the browser’s zone for a local field, by its current name', () => {
    mockBrowserTimeZone(() => /** @type {any} */ ({ timeZone: 'Asia/Saigon' }));

    expect(getInitialZone(field())).toBe('Asia/Ho_Chi_Minh');
    expect(getInitialZone(field({ input_timezone: 'local' }))).toBe('Asia/Ho_Chi_Minh');
  });

  test('returns an empty string if the browser’s zone can’t be told', () => {
    mockBrowserTimeZone(() => /** @type {any} */ ({}));

    expect(getInitialZone(field())).toBe('');

    mockBrowserTimeZone(() => {
      throw new Error('Not supported');
    });

    expect(getInitialZone(field())).toBe('');
  });
});

describe('getTimeZoneOptionLabel()', () => {
  const winter = new Date('2027-01-15T00:00:00Z');
  const summer = new Date('2027-07-15T00:00:00Z');

  test('shows the offset at the date and the full name', () => {
    expect(getTimeZoneOptionLabel('America/New_York', winter)).toBe('(-05:00) America/New York');
    expect(getTimeZoneOptionLabel('America/New_York', summer)).toBe('(-04:00) America/New York');
    expect(getTimeZoneOptionLabel('America/Argentina/Buenos_Aires', winter)).toBe(
      '(-03:00) America/Argentina/Buenos Aires',
    );
  });

  test('shows a zero offset', () => {
    expect(getTimeZoneOptionLabel('UTC', winter)).toBe('(+00:00) UTC');
    expect(getTimeZoneOptionLabel('Europe/London', winter)).toBe('(+00:00) Europe/London');
  });

  test('shows a zero offset given as `GMT` alone', () => {
    vi.spyOn(DateTimeFormat.prototype, 'formatToParts').mockReturnValueOnce([
      { type: 'timeZoneName', value: 'GMT' },
    ]);

    expect(getTimeZoneOptionLabel('Africa/Abidjan', winter)).toBe('(+00:00) Africa/Abidjan');
  });

  test('uses the current date by default', () => {
    expect(getTimeZoneOptionLabel('Asia/Tokyo')).toBe('(+09:00) Asia/Tokyo');
  });

  test('returns an invalid name as is', () => {
    expect(getTimeZoneOptionLabel('Nowhere/At_All', winter)).toBe('Nowhere/At_All');
  });
});
