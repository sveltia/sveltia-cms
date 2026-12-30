import { describe, expect, test } from 'vitest';

import { getLine, getLines, getLineStart, getPreviousLine, isWithinTable } from './lines';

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

describe('isWithinTable()', () => {
  /**
   * Check if the `X` in the given text is within a table.
   * @param {string} value Text.
   * @returns {boolean} Result.
   */
  const check = (value) => isWithinTable(value, value.indexOf('X'));

  test('finds the rows of a table', () => {
    expect(check('| X | b |')).toBe(true);
    expect(check('a\n\n> | X | b |')).toBe(true);
    // Without the pipes at both ends: the header row and a body row
    expect(check('a | X\n--- | :-:\n1 | 2\n\nb')).toBe(true);
    expect(check('b\n\na | b\n--- | ---\n1 | X')).toBe(true);
    // In a blockquote
    expect(check('> a | X\n> --- | ---')).toBe(true);
    expect(check('> a | b\n> --- | ---\n> 1 | X')).toBe(true);
  });

  test('finds the rows of a table with a single column', () => {
    expect(check('X\n|---')).toBe(true);
    expect(check('a\n| -\nX')).toBe(true);
    expect(check('X\n---|')).toBe(true);
  });

  test('ignores a line outside a table', () => {
    expect(check('a | X | b')).toBe(false);
    expect(check('a | b\n--- | ---\n\nX\n\nc | d\n--- | ---')).toBe(false);
    expect(check('X\n---')).toBe(false);
  });

  test('ends a block at a blank line with blockquote markers', () => {
    expect(check('> | a | b |\n> |---|---|\n>\n> text {{X|y}}')).toBe(false);
  });

  test('ignores a table further down the paragraph', () => {
    expect(check('para {{X|y}}\nmore\na | b\n--- | ---\n1 | 2')).toBe(false);
  });
});
