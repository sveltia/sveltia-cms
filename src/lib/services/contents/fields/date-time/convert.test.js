import { describe, expect, test } from 'vitest';

import { expandDateTimeFieldList } from '$lib/services/config/date-time-fields';
import { normalizeContent } from '$lib/services/contents/draft/create/normalize';
import { flattenKeys } from '$lib/services/utils/object';

import { convertDateTimeValues } from './convert';

const dateTime = { widget: 'datetime', fields: [{ name: 'at', property: 'datetime' }, 'timezone'] };

const fields = /** @type {any[]} */ ([
  { name: 'title' },
  { name: 'start', ...dateTime },
  { name: 'event', widget: 'object', fields: [{ name: 'end', ...dateTime }] },
  { name: 'dates', widget: 'list', field: { name: 'date', ...dateTime } },
]);

expandDateTimeFieldList(fields);

describe('convertDateTimeValues()', () => {
  test('wraps a date saved on its own, at any depth, without a time zone', () => {
    const date = new Date('2027-03-01T10:00:00Z');

    const content = {
      title: 'Hello',
      start: '2027-03-01T10:00:00-05:00',
      event: { end: date },
      dates: [1803902400, '2027-03-02'],
    };

    expect(convertDateTimeValues(content, fields)).toEqual({
      title: 'Hello',
      start: { at: '2027-03-01T10:00:00-05:00' },
      event: { end: { at: date } },
      dates: [{ at: 1803902400 }, { at: '2027-03-02' }],
    });
    // The given content is left alone
    expect(content.start).toBe('2027-03-01T10:00:00-05:00');
  });

  test('wraps an empty string, which stands for no date', () => {
    expect(convertDateTimeValues({ start: '', dates: [''] }, fields)).toEqual({
      start: { at: '' },
      dates: [{ at: '' }],
    });
  });

  test.each([
    [true, { 'start.at': '', 'start.timezone': '' }],
    [false, { start: null }],
  ])('keeps an empty date from getting the default (required: %s)', (required, expected) => {
    const list = /** @type {any[]} */ ([
      { name: 'start', default: '{{now}}', required, ...dateTime },
    ]);

    expandDateTimeFieldList(list);

    const content = normalizeContent({
      fields: list,
      content: flattenKeys(convertDateTimeValues({ start: '' }, list)),
      locale: '_default',
      defaultLocale: '_default',
    });

    expect(content).toEqual(expected);
  });

  test('leaves anything else alone', () => {
    const content = {
      start: { at: '2027-03-01', timezone: 'Asia/Tokyo' },
      event: { end: null },
      dates: [],
    };

    expect(convertDateTimeValues(content, fields)).toBe(content);
  });
});
