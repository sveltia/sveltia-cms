import { describe, expect, test } from 'vitest';

import { findTextRanges } from '$lib/services/contents/fields/rich-text/instances/text-ranges';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';

/**
 * Get the text of each range.
 * @param {string} value Value.
 * @param {[number, number][]} ranges Ranges.
 * @returns {string[]} Text.
 */
const slice = (value, ranges) => ranges.map(([start, end]) => value.slice(start, end));

describe('findTextRanges()', () => {
  test('finds nothing in plain text', () => {
    expect(findTextRanges('a b', {})).toEqual({
      codeRanges: [],
      codeLineRanges: [],
      mathRanges: [],
      syntaxRanges: [],
      hasError: false,
      maskedValue: 'a b',
    });
  });

  test('finds code spans, fenced blocks and indented code', () => {
    const value = '`a`\n\n```\nb\n```\n\n    c\n';
    const { codeRanges, codeLineRanges } = findTextRanges(value, {});

    expect(slice(value, codeRanges)).toContain('`a`');
    expect(slice(value, codeLineRanges).join('')).toContain('    c');
  });

  test('masks a code block nested in a list, whose end isn’t the start of another', () => {
    const value = '- ```\n  a\n  ```\n\n[b](/c) `d`';
    const { codeRanges, codeLineRanges, maskedValue } = findTextRanges(value, {});

    expect(maskedValue).toHaveLength(value.length);
    expect(maskedValue).not.toContain('```');
    expect(slice(value, codeRanges)).toEqual(['`d`']);
    expect(codeLineRanges.length).toBeGreaterThan(0);
  });

  test('finds equations only when the field can have them', () => {
    const value = 'a $$x$$ b';

    expect(findTextRanges(value, {}).mathRanges).toEqual([]);
    expect(slice(value, findTextRanges(value, { hasMath: true }).mathRanges)).toHaveLength(1);
  });

  test('has no indented code in MDX, and finds its syntax', () => {
    const value = '    a\n\n<Foo bar={1} />';
    const syntax = mdxEditorSyntax;
    const { codeLineRanges, syntaxRanges, hasError } = findTextRanges(value, { syntax });

    expect(codeLineRanges).toEqual([]);
    expect(syntaxRanges.length).toBeGreaterThan(0);
    expect(hasError).toBe(false);
  });

  test('tells syntax that can’t be read', () => {
    expect(findTextRanges('<Foo bar={>', { syntax: mdxEditorSyntax }).hasError).toBe(true);
  });
});
