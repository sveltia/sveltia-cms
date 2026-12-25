import { afterAll, describe, expect, test } from 'vitest';

import { applyDateTransformation } from '$lib/services/common/transformations';
import { getZonedFieldConfig } from '$lib/services/contents/fields/date-time/zoned';

/**
 * @import { DateTimeField } from '$lib/types/public';
 */

const { TZ } = process.env;

afterAll(() => {
  process.env.TZ = TZ;
});

/** @type {DateTimeField} */
const fieldConfig = { name: 'start', widget: 'datetime', input_timezone: 'America/New_York' };
const format = 'YYYY-MM-DD HH:mm';

describe.each(['UTC', 'Asia/Tokyo', 'Pacific/Kiritimati', 'America/Los_Angeles'])(
  'applyDateTransformation() with a custom time zone in a browser in %s',
  (timeZone) => {
    /**
     * Run the transformation in the browser time zone.
     * @param {any} value Value.
     * @param {Partial<DateTimeField>} [config] Field options.
     * @param {string} [zone] `timeZone` argument.
     * @param {boolean} [forDisplay] Whether the result is to be displayed.
     * @returns {string} Result.
     */
    const run = (value, config = {}, zone = undefined, forDisplay = undefined) => {
      process.env.TZ = timeZone;

      return applyDateTransformation(
        value,
        { format, timeZone: zone },
        /** @type {DateTimeField} */ ({ ...fieldConfig, ...config }),
        undefined,
        forDisplay,
      );
    };

    test('formats a value with an offset in the field’s time zone', () => {
      expect(run('2027-03-01T14:30:00-05:00')).toBe('2027-03-01 14:30');
      expect(run('2027-03-01T19:30:00Z')).toBe('2027-03-01 14:30');
      expect(run('2027-07-01T14:30:00-04:00')).toBe('2027-07-01 14:30');
      expect(run('2027-03-14T07:30:00Z')).toBe('2027-03-14 03:30');
    });

    test('formats a `Date` in the field’s time zone', () => {
      expect(run(new Date('2027-03-01T19:30:00Z'))).toBe('2027-03-01 14:30');
    });

    test('formats an instant in a custom format in the field’s time zone', () => {
      expect(run('01/03/2027 19:30 +0000', { format: 'DD/MM/YYYY HH:mm ZZ' })).toBe(
        '2027-03-01 14:30',
      );
      expect(run(1803929400, { format: 'X' })).toBe('2027-03-01 14:30');
      // An ISO 8601 value written before the format was set
      expect(run('2027-03-01T19:30:00Z', { format: 'DD/MM/YYYY HH:mm' })).toBe('2027-03-01 14:30');
    });

    test('keeps the wall time of a value without an offset', () => {
      expect(run('2027-03-01T14:30')).toBe('2027-03-01 14:30');
      expect(run('2027-03-01')).toBe('2027-03-01 00:00');
      expect(run('2027-03-01 14:30', { format: 'YYYY-MM-DD HH:mm' })).toBe('2027-03-01 14:30');
      expect(run('2027-03-01T14:30:00Z', { format: 'YYYY-MM-DDTHH:mm:ss[Z]' })).toBe(
        '2027-03-01 14:30',
      );
      expect(run('2027-03-01', { format: 'YYYY-MM-DD HH:mm Z' })).toBe('2027-03-01 00:00');
    });

    test('formats a value stored in UTC for a picked zone in that zone', () => {
      const config = getZonedFieldConfig(
        /** @type {any} */ ({
          ...fieldConfig,
          output_utc: true,
          format,
          _timeZoneName: 'tz',
        }),
        'America/New_York',
      );

      expect(run('2027-03-01 19:30', config)).toBe('2027-03-01 14:30');
      expect(run('2027-07-01 18:30', config)).toBe('2027-07-01 14:30');
      // The `utc` argument still gives the stored time
      expect(run('2027-03-01 19:30', config, 'utc')).toBe('2027-03-01 19:30');
      // An instant written before the format was set is converted once
      expect(run('2027-03-01T19:30:00Z', config)).toBe('2027-03-01 14:30');
    });

    test('keeps the stored time of a plain field stored in UTC', () => {
      expect(run('2027-03-01 19:30', { output_utc: true, format })).toBe('2027-03-01 19:30');
    });

    test('formats a value stored in UTC in the field’s time zone for display', () => {
      const config = { output_utc: true, format };

      expect(run('2027-03-01 19:30', config, undefined, true)).toBe('2027-03-01 14:30');
      expect(run('2027-07-01 18:30', config, undefined, true)).toBe('2027-07-01 14:30');
      expect(run('2027-03-01 19:30', config, 'utc', true)).toBe('2027-03-01 19:30');
    });

    test('keeps the result of a date-only field and the `utc` argument', () => {
      expect(run('2027-03-01', { time_format: false })).toBe('2027-03-01 00:00');
      expect(run('2027-03-01T14:30:00-05:00', {}, 'utc')).toBe('2027-03-01 19:30');
      expect(run('invalid')).toBe('');
    });
  },
);

test('formats an instant in the browser’s time zone for a local field', () => {
  process.env.TZ = 'Asia/Tokyo';

  expect(
    applyDateTransformation(
      '2027-03-01T14:30:00-05:00',
      { format },
      { name: 'start', widget: 'datetime' },
    ),
  ).toBe('2027-03-02 04:30');
});

test('formats a value stored in UTC in the browser’s time zone for display', () => {
  process.env.TZ = 'Asia/Tokyo';

  /**
   * Run the transformation for display.
   * @param {string} outputFormat Output format.
   * @returns {string} Result.
   */
  const run = (outputFormat) =>
    applyDateTransformation(
      '2027-03-01 19:30',
      { format: outputFormat },
      { name: 'start', widget: 'datetime', output_utc: true, format },
      undefined,
      true,
    );

  expect(run(format)).toBe('2027-03-02 04:30');
  // The output says it’s in UTC
  expect(run('YYYY-MM-DDTHH:mm:ss[Z]')).toBe('2027-03-01T19:30:00Z');
});
