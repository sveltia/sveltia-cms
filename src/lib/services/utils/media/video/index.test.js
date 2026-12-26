import { describe, expect, test } from 'vitest';

import mime from '$lib/services/utils/mime';

import { formatDuration, formatShortDuration, SUPPORTED_VIDEO_TYPES } from '.';

describe('SUPPORTED_VIDEO_TYPES', () => {
  test('should cover the types of the video file extensions', () => {
    ['mp4', 'webm', 'ogv', 'mov', 'm4v'].forEach((extension) => {
      expect(SUPPORTED_VIDEO_TYPES).toContain(mime.getType(`a.${extension}`));
    });
  });
});

describe('formatDuration', () => {
  test('should format duration in seconds to hh:mm:ss format', () => {
    expect(formatDuration(0)).toBe('00:00:00');
    expect(formatDuration(30)).toBe('00:00:30');
    expect(formatDuration(60)).toBe('00:01:00');
    expect(formatDuration(90)).toBe('00:01:30');
    expect(formatDuration(3600)).toBe('01:00:00');
    expect(formatDuration(3661)).toBe('01:01:01');
    expect(formatDuration(7200)).toBe('02:00:00');
  });

  test('should handle fractional seconds', () => {
    // Note: this will truncate fractional seconds
    expect(formatDuration(30.5)).toBe('00:00:30');
    expect(formatDuration(60.9)).toBe('00:01:00');
  });

  test('should handle edge cases', () => {
    // Very small durations
    expect(formatDuration(0.1)).toBe('00:00:00');
    expect(formatDuration(1)).toBe('00:00:01');

    // Maximum duration under 24 hours
    expect(formatDuration(86399)).toBe('23:59:59');
  });

  test('should handle large durations (over 24 hours)', () => {
    // Note: The function assumes duration is less than 24 hours
    // but technically it will still format larger values, wrapping around
    expect(formatDuration(86400)).toBe('00:00:00'); // 24 hours wraps to 00:00:00
    expect(formatDuration(90000)).toBe('01:00:00'); // 25 hours wraps to 01:00:00
  });

  // A WebM file recorded with `MediaRecorder` reports an `Infinity` duration, which a `Date` can’t
  // hold, so it’s shown as unknown rather than throwing a `RangeError`
  test('should return a placeholder for a non-finite duration', () => {
    expect(formatDuration(Infinity)).toBe('–');
    expect(formatDuration(-Infinity)).toBe('–');
    expect(formatDuration(NaN)).toBe('–');
  });
});

describe('formatShortDuration', () => {
  test('should leave out the hours and a leading zero of a duration under an hour', () => {
    expect(formatShortDuration(5)).toBe('0:05');
    expect(formatShortDuration(84)).toBe('1:24');
    expect(formatShortDuration(720)).toBe('12:00');
  });

  test('should keep the hours of a longer duration', () => {
    expect(formatShortDuration(3661)).toBe('01:01:01');
  });

  test('should return a placeholder for a non-finite duration', () => {
    expect(formatShortDuration(Infinity)).toBe('–');
  });
});
