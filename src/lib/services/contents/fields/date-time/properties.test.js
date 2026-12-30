import { describe, expect, test } from 'vitest';

import {
  DATE_TIME_PROPERTY_NAMES,
  getDateTimeKeyPaths,
  getDateTimeProperty,
  getTimeZoneKeyPath,
  isDateTimePropertyName,
  isExpandedDateTimeField,
} from './properties.js';

describe('DateTime field properties', () => {
  test('lists the property names', () => {
    expect(DATE_TIME_PROPERTY_NAMES).toEqual(['datetime', 'timezone']);
    expect(isDateTimePropertyName('timezone')).toBe(true);
    expect(isDateTimePropertyName('other')).toBe(false);
    expect(isDateTimePropertyName(undefined)).toBe(false);
  });

  test('getDateTimeProperty()', () => {
    expect(getDateTimeProperty({ _dateTimeProperty: 'datetime' })).toBe('datetime');
    expect(getDateTimeProperty({})).toBeUndefined();
    expect(getDateTimeProperty(undefined)).toBeUndefined();
  });

  test('isExpandedDateTimeField()', () => {
    expect(isExpandedDateTimeField({ _dateTimeFields: ['datetime'] })).toBe(true);
    expect(isExpandedDateTimeField({})).toBe(false);
    expect(isExpandedDateTimeField(undefined)).toBe(false);
  });

  test('getTimeZoneKeyPath()', () => {
    expect(getTimeZoneKeyPath({ _timeZoneName: 'tz' }, 'start.datetime')).toBe('start.tz');
    expect(getTimeZoneKeyPath({ _timeZoneName: 'tz' }, 'body:c12:start.datetime')).toBe(
      'body:c12:start.tz',
    );
    expect(getTimeZoneKeyPath({}, 'start.datetime')).toBeUndefined();
  });

  test('getDateTimeKeyPaths()', () => {
    const dateTimeField = { name: 'date', _dateTimeProperty: 'datetime' };
    const timeZoneField = { name: 'tz', _dateTimeProperty: 'timezone' };

    expect(
      getDateTimeKeyPaths(/** @type {any} */ ({ fields: [dateTimeField, timeZoneField] }), 'a'),
    ).toEqual({ dateTimeField, timeZoneField, dateKeyPath: 'a.date', zoneKeyPath: 'a.tz' });
    expect(getDateTimeKeyPaths(/** @type {any} */ ({ fields: [dateTimeField] }), 'a')).toEqual({
      dateTimeField,
      timeZoneField: undefined,
      dateKeyPath: 'a.date',
      zoneKeyPath: undefined,
    });
  });
});
