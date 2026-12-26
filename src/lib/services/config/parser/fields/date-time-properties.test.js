import { describe, expect, test } from 'vitest';

import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import { createCollectors } from '$lib/test/config-parser';

import { checkDateTimeProperties } from './date-time-properties';

/**
 * Check a field.
 * @param {any} config Expanded field.
 * @returns {number} Number of errors.
 */
const countErrors = (config) => {
  const collectors = createCollectors();

  checkDateTimeProperties({ config, context: /** @type {any} */ ({}), collectors });

  return collectors.errors.size;
};

/**
 * Check the options of an expanded DateTime field.
 * @param {any[]} fields `fields` option.
 * @param {Record<string, any>} [options] Other options.
 * @returns {number} Number of errors.
 */
const checkFields = (fields, options = {}) =>
  countErrors(expandDateTimeField({ name: 'start', widget: 'datetime', fields, ...options }));

describe('checkDateTimeProperties()', () => {
  test('accepts valid properties, and any other field', () => {
    expect(checkFields(['datetime', { name: 'tz', property: 'timezone' }])).toBe(0);
    expect(countErrors({ name: 'title' })).toBe(0);
  });

  test('reports an unknown name, but not what the JSON schema reports', () => {
    expect(checkFields(['datetime', { name: 'foo' }])).toBe(1);
    expect(checkFields(['datetime', 'foo', {}, 1, { name: 'foo', property: 'bar' }])).toBe(0);
  });

  test('reports a repeated property and a missing date', () => {
    expect(checkFields(['datetime', { name: 'x', property: 'datetime' }])).toBe(1);
    expect(checkFields(['timezone'])).toBe(1);
    expect(checkFields([])).toBe(1);
  });

  test('reports invalid time zone names', () => {
    expect(
      checkFields([
        'datetime',
        { name: 'timezone', options: ['Asia/Tokyo', 'Mars/Olympus', 1, 'UTC'] },
      ]),
    ).toBe(1);
    expect(checkFields(['datetime', { name: 'timezone', options: true }])).toBe(0);
  });

  test('reports `auto_now`', () => {
    expect(checkFields(['datetime'], { auto_now: true })).toBe(1);
    expect(checkFields(['datetime'], { auto_now: false })).toBe(0);
  });
});
