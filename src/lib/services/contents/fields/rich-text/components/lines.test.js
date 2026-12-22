import { describe, expect, test } from 'vitest';

import { getLine, getLines, getLineStart, getPreviousLine } from './lines';

describe('getLines()', () => {
  test('returns the lines with their ranges', () => {
    expect(getLines('ab\n\nc')).toEqual([
      { text: 'ab', start: 0, end: 2 },
      { text: '', start: 3, end: 3 },
      { text: 'c', start: 4, end: 5 },
    ]);
    expect(getLines('')).toEqual([{ text: '', start: 0, end: 0 }]);
  });
});

describe('getLineStart()', () => {
  test('returns the start of the line the index is on', () => {
    expect(getLineStart('ab\ncd', 1)).toBe(0);
    // The newline is on the line it ends
    expect(getLineStart('ab\ncd', 2)).toBe(0);
    expect(getLineStart('ab\ncd', 3)).toBe(3);
    expect(getLineStart('ab\ncd', 5)).toBe(3);
    expect(getLineStart('\na', 0)).toBe(0);
  });
});

describe('getLine()', () => {
  test('returns the rest of the line', () => {
    expect(getLine('ab\ncd\n', 0)).toBe('ab');
    expect(getLine('ab\ncd\n', 1)).toBe('b');
    expect(getLine('ab\ncd\n', 2)).toBe('');
    expect(getLine('ab\ncd\n', 3)).toBe('cd');
    expect(getLine('ab\ncd\n', 6)).toBe('');
  });
});

describe('getPreviousLine()', () => {
  test('returns the line above', () => {
    expect(getPreviousLine('ab\ncd\n\ne', 0)).toBe('');
    expect(getPreviousLine('ab\ncd\n\ne', 3)).toBe('ab');
    expect(getPreviousLine('ab\ncd\n\ne', 6)).toBe('cd');
    expect(getPreviousLine('ab\ncd\n\ne', 7)).toBe('');
    expect(getPreviousLine('\na', 1)).toBe('');
  });
});
