import { describe, expect, test } from 'vitest';

import { getArrowKeyDirection, hasShortcutModifier } from './keyboard';

describe('hasShortcutModifier()', () => {
  test('tells a shortcut from a key', () => {
    expect(hasShortcutModifier({ ctrlKey: true })).toBe(true);
    expect(hasShortcutModifier({ altKey: true })).toBe(true);
    expect(hasShortcutModifier({ metaKey: true })).toBe(true);
    expect(hasShortcutModifier({ shiftKey: true })).toBe(false);
  });
});

describe('getArrowKeyDirection()', () => {
  test('gets the direction of the arrow keys', () => {
    expect(getArrowKeyDirection({ key: 'ArrowLeft' })).toEqual({ x: -1, y: 0 });
    expect(getArrowKeyDirection({ key: 'ArrowRight' })).toEqual({ x: 1, y: 0 });
    expect(getArrowKeyDirection({ key: 'ArrowUp' })).toEqual({ x: 0, y: -1 });
    expect(getArrowKeyDirection({ key: 'ArrowDown', shiftKey: true })).toEqual({ x: 0, y: 1 });
  });

  test('ignores other keys and shortcuts', () => {
    expect(getArrowKeyDirection({ key: 'a' })).toBeUndefined();
    expect(getArrowKeyDirection({})).toBeUndefined();
    expect(getArrowKeyDirection({ key: 'ArrowLeft', metaKey: true })).toBeUndefined();
  });
});
