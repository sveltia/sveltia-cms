import { describe, expect, test } from 'vitest';

import { findTextSegments, isAnchoredPattern } from './segments';

describe('isAnchoredPattern()', () => {
  test('ignores escaped anchors and character classes', () => {
    expect(isAnchoredPattern(/^a/)).toBe(true);
    expect(isAnchoredPattern(/a$/)).toBe(true);
    expect(isAnchoredPattern(/[\]^](?:a|$)/)).toBe(true);
    expect(isAnchoredPattern(/\$a\^[^$\]]/)).toBe(false);
    expect(isAnchoredPattern(/a/)).toBe(false);
  });
});

describe('findTextSegments()', () => {
  /**
   * Find the segments of a line.
   * @param {string} value Value.
   * @param {[number, number][]} [cuts] Cuts.
   * @returns {string[]} Segments.
   */
  const find = (value, cuts = []) =>
    findTextSegments(value, [0, value.length], cuts).map(([start, end]) => value.slice(start, end));

  test('splits a table row into cells', () => {
    expect(find('| a b | c \\| d ||  |')).toEqual(['a b', 'c \\| d']);
    expect(find('a | b')).toEqual(['a | b']);
  });

  test('splits the text around the cuts', () => {
    expect(
      find('abcdefg', [
        [4, 5],
        [0, 2],
        [1, 3],
        [9, 10],
      ]),
    ).toEqual(['abcdefg', 'e', 'ab', 'bc', 'd', 'fg']);
  });

  test('includes the cuts and the whole cells', () => {
    expect(find('| <a> c | b |', [[2, 5]])).toEqual(['<a> c', 'b', '<a>', ' c']);
  });

  test('finds link text', () => {
    expect(find('a [b](/c) d', [[4, 9]])).toEqual(['a [b](/c) d', '](/c)', 'a [b', ' d', 'b']);
    expect(find('b](/c)', [[1, 6]])).toEqual(['b](/c)', '](/c)', 'b']);
  });

  test('finds formatted text', () => {
    expect(find('a **b c**_d_')).toEqual(['a **b c**_d_', 'a ', 'b c', 'd']);
    expect(find('**~~a~~**')).toEqual(['**~~a~~**', '~~a~~', 'a']);
    expect(find('\\*a* 1 * 2 * 3 a_b_c')).toEqual(['\\*a* 1 * 2 * 3 a_b_c']);
  });
});
