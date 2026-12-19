import { describe, expect, test } from 'vitest';

import { getMaxWidth, getValidWidth, getWidthForKey } from './sidebar-width';

describe('getMaxWidth()', () => {
  test('leaves half of the window to the editor, up to a limit', () => {
    expect(getMaxWidth(1001)).toBe(500);
    expect(getMaxWidth(3000)).toBe(800);
    expect(getMaxWidth(300)).toBe(240);
  });
});

describe('getValidWidth()', () => {
  test('keeps the width within the limits', () => {
    expect(getValidWidth(1280)).toBe(320);
    expect(getValidWidth(1280, 400.4)).toBe(400);
    expect(getValidWidth(1280, 0)).toBe(240);
    expect(getValidWidth(1280, Infinity)).toBe(640);
  });
});

describe('getWidthForKey()', () => {
  test.each([
    ['ArrowLeft', false, false, 330],
    ['ArrowRight', false, false, 310],
    ['ArrowLeft', true, false, 370],
    ['ArrowLeft', false, true, 310],
    ['ArrowRight', true, true, 370],
    ['Home', false, false, 0],
    ['End', false, false, Infinity],
    ['Enter', false, false, undefined],
  ])('handles %s (Shift: %s, RTL: %s)', (key, shiftKey, rtl, width) => {
    expect(getWidthForKey({ key, shiftKey, rtl, width: 320 })).toBe(width);
  });
});
