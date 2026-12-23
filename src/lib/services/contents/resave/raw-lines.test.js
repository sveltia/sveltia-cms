import { describe, expect, test } from 'vitest';

import { findRawLineRanges } from './raw-lines';

/**
 * Get the raw lines of a value.
 * @param {string} value Value.
 * @returns {string[]} Lines.
 */
const getRawLines = (value) =>
  findRawLineRanges(value).map(([start, end]) => value.slice(start, end));

describe('findRawLineRanges()', () => {
  test('finds an HTML block that ends at a blank line', () => {
    expect(getRawLines('a\n<div>\nb\n\nc')).toEqual(['<div>', 'b']);
    expect(getRawLines('<b>\na\n\nc')).toEqual(['<b>', 'a']);
    // Inline HTML in a paragraph
    expect(getRawLines('a\n<b>\nc')).toEqual([]);
    expect(getRawLines('<b>a</b> c')).toEqual([]);
    expect(getRawLines('# a\n<b>\n\na\n===\n<i>\n\n***\n<u>')).toEqual(['<b>', '<i>', '<u>']);
  });

  test('finds an HTML block that ends at its closing syntax', () => {
    expect(getRawLines('<style>\na\n\nb\n</style>\nc')).toEqual([
      '<style>',
      'a',
      '',
      'b',
      '</style>',
    ]);
    expect(getRawLines('<!-- a\n\nb --> c\nd')).toEqual(['<!-- a', '', 'b --> c']);
    expect(getRawLines('<script>a</script>\nb')).toEqual(['<script>a</script>']);
    expect(getRawLines('</style>\na')).toEqual([]);
  });

  test('finds link reference definitions', () => {
    expect(getRawLines('[a]: /b\n[c]: <d> "e"\nf')).toEqual(['[a]: /b', '[c]: <d> "e"']);
    expect(getRawLines('a\n===\n[b]: /c')).toEqual(['[b]: /c']);
    // Paragraph text, a footnote and other text
    expect(getRawLines('a\n[b]: /c\n\n[^1]: a\n\n[a]: b c')).toEqual([]);
  });

  test('skips fenced code blocks', () => {
    expect(getRawLines('```\n<div>\n```\na')).toEqual([]);
    expect(getRawLines('<div>\n```\na\n```\nb')).toEqual(['<div>']);
  });
});
