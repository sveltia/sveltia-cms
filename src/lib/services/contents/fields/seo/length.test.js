import { describe, expect, test } from 'vitest';

import { getLengthStatus, getTextLength, isLengthRange } from './length';

describe('getTextLength()', () => {
  test('counts the characters, leaving out the spaces around them', () => {
    expect(getTextLength('')).toBe(0);
    expect(getTextLength(' Hello, world ')).toBe(12);
    expect(getTextLength('Café 😀')).toBe(6);
  });

  test('counts a full-width character as two', () => {
    expect(getTextLength('日本語')).toBe(6);
    expect(getTextLength('サーバー、ＯＫ！')).toBe(16);
    // Ideographic space
    expect(getTextLength('東京\u3000駅')).toBe(8);
    expect(getTextLength('한국어 ABC')).toBe(10);
    // Half-width Katakana
    expect(getTextLength('ｱｲｳ')).toBe(3);
  });
});

describe('isLengthRange()', () => {
  test('accepts a minimum and a maximum', () => {
    expect(isLengthRange([50, 60])).toBe(true);
    expect(isLengthRange([0, 60])).toBe(true);
    expect(isLengthRange([60, 60])).toBe(true);
  });

  test('rejects anything else', () => {
    expect(isLengthRange([60, 50])).toBe(false);
    expect(isLengthRange([0, 0])).toBe(false);
    expect(isLengthRange([-1, 60])).toBe(false);
    expect(isLengthRange([50])).toBe(false);
    expect(isLengthRange(['50', '60'])).toBe(false);
    expect(isLengthRange(false)).toBe(false);
    expect(isLengthRange(undefined)).toBe(false);
  });
});

describe('getLengthStatus()', () => {
  test.each([
    [0, 'empty'],
    [24, 'too_short'],
    [25, 'slightly_short'],
    [49, 'slightly_short'],
    [50, 'good'],
    [60, 'good'],
    [61, 'slightly_long'],
    [72, 'slightly_long'],
    [73, 'too_long'],
  ])('compares %i characters with the range', (length, status) => {
    expect(getLengthStatus(length, [50, 60])).toBe(status);
  });
});
