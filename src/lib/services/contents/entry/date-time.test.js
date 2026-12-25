import { describe, expect, test } from 'vitest';

import {
  findDateTimeField,
  getDateTimeConfigField,
  isDateTimeField,
  resolveDateTimeValue,
} from '$lib/services/contents/entry/date-time';

/** @type {any} */
const SUBFIELD = {
  name: 'datetime',
  widget: 'datetime',
  _dateTimeProperty: 'datetime',
  _timeZoneName: 'tz',
};

/** @type {any} */
const ZONE = { name: 'tz', widget: 'string', _dateTimeProperty: 'timezone' };
/** @type {any} */
const EXPANDED = { name: 'start', widget: 'object', fields: [ZONE, SUBFIELD], _dateTimeFields: [] };
/** @type {any} */
const PLAIN = { name: 'date', widget: 'datetime' };
/** @type {any} */
const TITLE = { name: 'title', widget: 'string' };

describe('DateTime field lookup', () => {
  test('tells a DateTime field, plain or expanded', () => {
    expect([PLAIN, EXPANDED, TITLE, undefined].map(isDateTimeField)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(getDateTimeConfigField(EXPANDED)).toBe(SUBFIELD);
    expect(getDateTimeConfigField(PLAIN)).toBe(PLAIN);
  });

  test('finds a DateTime field', () => {
    const fields = [TITLE, EXPANDED, PLAIN];

    expect(findDateTimeField(fields)).toBe(EXPANDED);
    expect(findDateTimeField(fields, '')).toBe(EXPANDED);
    expect(findDateTimeField(fields, 'date')).toBe(PLAIN);
    expect(findDateTimeField(fields, 'title')).toBeUndefined();
  });
});

describe('resolveDateTimeValue()', () => {
  test('returns any other field as is', () => {
    const args = { fieldConfig: TITLE, keyPath: 'title', valueMap: {} };

    expect(resolveDateTimeValue(args)).toEqual({ fieldConfig: TITLE, keyPath: 'title' });
    expect(resolveDateTimeValue({ ...args, fieldConfig: undefined }).fieldConfig).toBeUndefined();
  });

  test('points to the date in an expanded field, in its zone', () => {
    const valueMap = { 'start.tz': 'Asia/Tokyo' };
    const result = resolveDateTimeValue({ fieldConfig: EXPANDED, keyPath: 'start', valueMap });

    expect(result.keyPath).toBe('start.datetime');
    expect(result.fieldConfig).toMatchObject({ input_timezone: 'Asia/Tokyo' });
  });

  test('keeps the subfield without a zone', () => {
    const result = resolveDateTimeValue({
      fieldConfig: EXPANDED,
      keyPath: 'start',
      valueMap: { start: null },
    });

    expect(result).toEqual({ fieldConfig: SUBFIELD, keyPath: 'start.datetime' });
  });

  test('reads a value saved before the field got the `fields` option', () => {
    const result = resolveDateTimeValue({
      fieldConfig: EXPANDED,
      keyPath: 'start',
      valueMap: { start: '2027-03-01' },
    });

    expect(result).toEqual({ fieldConfig: SUBFIELD, keyPath: 'start' });
  });
});
