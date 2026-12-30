import { describe, expect, test } from 'vitest';

import {
  getCodeRanges,
  isEscaped,
  isWithinHTMLBlock,
  isWithinRanges,
  maskRanges,
  startsHTMLBlock,
} from './syntax';

/**
 * Get the text of the code ranges in the given Markdown.
 * @param {string} markdown Markdown.
 * @returns {string[]} Code.
 */
const getCode = (markdown) =>
  getCodeRanges(markdown).map(([start, end]) => markdown.slice(start, end));

describe('getCodeRanges()', () => {
  test('finds code spans', () => {
    expect(getCode('Use `a` and ``b ` c`` here, `not closed')).toEqual(['`a`', '``b ` c``']);
    expect(getCode('No code')).toEqual([]);
    expect(getCode('')).toEqual([]);
  });

  test('closes a code span with a run of the same length only', () => {
    expect(getCode('``a`b```c``')).toEqual(['``a`b```c``']);
    expect(getCode('```a`` b')).toEqual([]);
  });

  test('finds a code span spanning lines within a paragraph, not across paragraphs', () => {
    expect(getCode('`a\nb`')).toEqual(['`a\nb`']);
    expect(getCode('`a\n\nb`')).toEqual([]);
    expect(getCode('`a\n  \nb` `c`')).toEqual(['` `']);
  });

  test('skips an escaped backtick', () => {
    expect(getCode('\\`a` `b`')).toEqual(['` `']);
    expect(getCode('\\\\`a`')).toEqual(['`a`']);
  });

  test('finds fenced code blocks with backticks or tildes', () => {
    const markdown = 'A `b`\n\n```js\n`c`\n```\n\n~~~~\n```\n~~~~\n\n  ```\n  d\n  ```\n\nE `f`';

    expect(getCode(markdown)).toEqual([
      '`b`',
      '```js\n`c`\n```',
      '~~~~\n```\n~~~~',
      // From the fence, not the indentation
      '```\n  d\n  ```',
      '`f`',
    ]);
  });

  test('closes a fence with a fence of the same character at least as long', () => {
    expect(getCode('````\na\n```\nb\n`````  \nc')).toEqual(['````\na\n```\nb\n`````  ']);
    expect(getCode('```\na\n``` b\n```')).toEqual(['```\na\n``` b\n```']);
  });

  test('runs an unclosed fence to the end', () => {
    expect(getCode('`a`\n```\nb `c`')).toEqual(['`a`', '```\nb `c`']);
  });

  test('doesn’t take a backtick run with a backtick in its info string for a fence', () => {
    expect(getCode('```a`b```\nc')).toEqual(['```a`b```']);
  });
});

describe('isWithinRanges()', () => {
  test('checks the index after the start and before the end', () => {
    expect(isWithinRanges(0, [[0, 3]])).toBe(false);
    expect(isWithinRanges(1, [[0, 3]])).toBe(true);
    expect(isWithinRanges(3, [[0, 3]])).toBe(false);
    expect(
      isWithinRanges(5, [
        [0, 3],
        [4, 6],
      ]),
    ).toBe(true);
    expect(isWithinRanges(1, [])).toBe(false);
  });
});

describe('maskRanges()', () => {
  test('masks the text in the ranges, keeping the length and line breaks', () => {
    expect(
      maskRanges('ab\ncd ef', [
        [1, 4],
        [6, 8],
      ]),
    ).toBe('ax\nxd xx');
    expect(maskRanges('ab', [])).toBe('ab');
  });
});

describe('startsHTMLBlock()', () => {
  test('detects a block-level tag at the start of a line', () => {
    expect(startsHTMLBlock('<div class="a">Text</div>')).toBe(true);
    expect(startsHTMLBlock('   </ASIDE>')).toBe(true);
    expect(startsHTMLBlock('<p>')).toBe(true);
    expect(startsHTMLBlock('<hr/>')).toBe(true);
    expect(startsHTMLBlock('<h2')).toBe(true);
    expect(startsHTMLBlock('<div>', { afterParagraph: true })).toBe(true);
    expect(startsHTMLBlock('    <div>')).toBe(false);
    expect(startsHTMLBlock('<divider> Text')).toBe(false);
    expect(startsHTMLBlock('Text <div>')).toBe(false);
  });

  test('detects a lone tag of another element unless it follows a paragraph', () => {
    expect(startsHTMLBlock('<img src="a.png" alt=\'b\' hidden data-x=1 />')).toBe(true);
    expect(startsHTMLBlock('<my-element>  ')).toBe(true);
    expect(startsHTMLBlock('</span>')).toBe(true);
    expect(startsHTMLBlock('<img src="a.png">', { afterParagraph: true })).toBe(false);
    expect(startsHTMLBlock('<img src="a.png"> Text')).toBe(false);
    expect(startsHTMLBlock('<span></span>')).toBe(false);
    // These start a block that ends with the closing tag
    expect(startsHTMLBlock('<pre>')).toBe(false);
    expect(startsHTMLBlock('<script src="a.js">')).toBe(false);
  });
});

describe('isWithinHTMLBlock()', () => {
  test('checks the lines since the previous blank line', () => {
    const markdown = 'Text\n<div>\nA\n\nB\n<img>\nC\n\n<img>\nD';

    expect(isWithinHTMLBlock(markdown, 0)).toBe(false);
    expect(isWithinHTMLBlock(markdown, markdown.indexOf('<div>'))).toBe(false);
    // A block-level tag interrupts a paragraph
    expect(isWithinHTMLBlock(markdown, markdown.indexOf('A'))).toBe(true);
    expect(isWithinHTMLBlock(markdown, markdown.indexOf('B'))).toBe(false);
    // A lone tag of another element doesn’t
    expect(isWithinHTMLBlock(markdown, markdown.indexOf('C'))).toBe(false);
    expect(isWithinHTMLBlock(markdown, markdown.indexOf('D'))).toBe(true);
  });
});

describe('getCodeRanges() across blocks', () => {
  test.each([
    ['a heading', '## The ` key\nWrite `x` y'],
    ['a heading after the lone backtick', 'The ` key\n## Write `x` y'],
    ['a list item', '- type ` to start\n- `x`'],
    ['a list after a paragraph', 'type `\n- `x`'],
    ['an ordered list', '1. type `\n2. `x`'],
    ['an ordered list that interrupts a paragraph', 'type `\n1. `x`'],
    ['a nested list', '- type `\n    - `x`'],
    ['an empty list item', '- type `\n-\n  `x`'],
    ['a table', '| a | b |\n| - | - |\n| ` | t |\n| `x` | y |'],
    ['cells of a row', '| a | b |\n| - | - |\n| ` | `x` |'],
    ['a table without outer pipes', 'a ` | b\n--|--\n`x` | y'],
    ['a row without pipes', '| a |\n| - |\n`\n`x`'],
    ['a table after a paragraph', 'Text `\n| `x` |\n| - |'],
    ['a setext heading underline', 'The ` key\n===\n`x`'],
    ['a short setext heading underline', 'The ` key\n-\n`x`'],
    ['a thematic break', 'a `\n***\n`x`'],
    ['a thematic break with CRLF line endings', 'a `\r\n***\r\n`x`'],
    ['a spaced thematic break', 'a `\n- - -\n`x`'],
    ['a block quote', 'a `\n> `x`'],
    ['a nested block quote', '> a `\n> > `x`'],
    ['a blank quoted line', '> a `\n>\n> `x`'],
    ['a quote in a list item', '- a `\n  > `x`'],
    ['an HTML block', 'a `\n<div>\n`x`'],
    ['a list in a block quote', '> - a `\n> - `x`'],
    ['the end of a fence in a quote', '> ```\n> `\n> ```\n> `x`'],
    ['the text after a list', '- a\n\n# H\ntext `\n## `x`'],
    ['a lone backtick after the code span', '# `x`\na ` b'],
  ])('doesn’t read a code span across %s', (_name, markdown) => {
    expect(getCode(markdown)).toContain('`x`');
  });

  test.each([
    ['a paragraph', '`a\nb`'],
    ['an indented line', '`a\n    - b`'],
    ['a number that can’t interrupt a paragraph', '`a\n2. b`'],
    ['a list item', '- `a\n  b`'],
    ['a lazy continuation of a list item', '- `a\nb`'],
    ['a number within a list item', '- `a\n  2024. b`'],
    ['a block quote', '> `a\n> b`'],
    ['a lazy continuation of a quote', '> `a\nb\n> c`'],
    ['a list item in a quote', '> - `a\n>   b`'],
    ['a tag that can’t interrupt a paragraph', '`a\n<span>\nb`'],
    ['a line with a pipe', '`a\nb | c`'],
  ])('reads a code span across the lines of %s', (_name, markdown) => {
    expect(getCode(markdown)).toHaveLength(1);
    expect(getCode(markdown)[0].split('\n').length).toBeGreaterThan(1);
  });

  test('keeps a fence in a quote as code', () => {
    expect(getCode('> ```\n> - a\n>\n> # b\n> ```')).toEqual(['```\n> - a\n>\n> # b\n> ```']);
  });

  test('doesn’t split a cell at an escaped pipe', () => {
    expect(getCode('| a |\n| - |\n| `b\\|c` |')).toEqual(['`b\\|c`']);
  });
});

describe('isEscaped()', () => {
  test('looks for an odd number of backslashes before the character', () => {
    expect(isEscaped('a[', 1)).toBe(false);
    expect(isEscaped('\\[', 1)).toBe(true);
    expect(isEscaped('\\\\[', 2)).toBe(false);
  });

  test('stops at the given index', () => {
    expect(isEscaped('\\[', 1, 1)).toBe(false);
  });
});
