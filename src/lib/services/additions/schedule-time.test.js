import { locale } from '@sveltia/i18n';
import { describe, expect, test, vi } from 'vitest';

import {
  formatPublishTime,
  parsePublishTime,
  toDateTimeInputValue,
} from '$lib/services/additions/schedule-time';

vi.mock('@sveltia/i18n', () => ({ locale: { current: '' } }));

describe('parsePublishTime', () => {
  test('reads the time a schedule is for', () => {
    expect(parsePublishTime({ publish_at: '2026-12-20T09:00:00.000Z' })).toEqual(
      new Date('2026-12-20T09:00:00.000Z'),
    );
  });
});

describe('formatPublishTime', () => {
  test('follows the CMS’s locale', () => {
    const date = new Date('2026-12-20T09:00:00.000Z');
    // The mocked store is writable
    const mockLocale = /** @type {{ current: string }} */ (locale);
    const { current } = mockLocale;

    mockLocale.current = 'ja';

    try {
      expect(formatPublishTime({ publish_at: date.toISOString() })).toBe(
        date.toLocaleString('ja', { dateStyle: 'medium', timeStyle: 'short' }),
      );
    } finally {
      mockLocale.current = current;
    }
  });

  test('formats the time with the date and the time', () => {
    const date = new Date('2026-12-20T09:00:00.000Z');

    expect(formatPublishTime({ publish_at: date.toISOString() })).toBe(
      date.toLocaleString(locale.current || undefined, { dateStyle: 'medium', timeStyle: 'short' }),
    );
  });
});

describe('toDateTimeInputValue', () => {
  test('gives the local date and time to the minute', () => {
    const date = new Date(2026, 11, 20, 9, 5, 30);

    expect(toDateTimeInputValue(date)).toBe('2026-12-20T09:05');
  });
});
