import { describe, expect, test } from 'vitest';

import { findCodeLines } from './code-lines';

describe('findCodeLines()', () => {
  /**
   * Find the lines of code.
   * @param {string} value Value.
   * @param {{ hasIndentedCode?: boolean }} [options] Options.
   * @returns {string[]} Lines.
   */
  const find = (value, options) =>
    findCodeLines(value, options).ranges.map(([start, end]) =>
      value.slice(start === -1 ? 0 : start, end).replace(/^\n/, ''),
    );

  test('finds the lines indented by four columns after a blank line', () => {
    expect(find('    a\n\n\tb\nc\n    d\n\n   e\n  \n  \tf')).toEqual(['    a', '\tb', '  \tf']);
    expect(find('# a\n    b\n#c\n    d')).toEqual(['    b']);
    expect(find('>     a\n> b\n>\n>     c')).toEqual(['>     a', '>     c']);
  });

  test('takes the list item a line is in into account', () => {
    expect(find('- a\n\n    b\n\n      c')).toEqual(['      c']);
    expect(find('1. a\n   - b\n\n         c\n\n       d\n\ne\n\n    f')).toEqual([
      '         c',
      '    f',
    ]);
    expect(find('- - a\n\n       b\n\n        c')).toEqual(['        c']);
    // An empty item, which ends at a blank line, one with a tab, and one that starts with code
    expect(find('-\n\n     a')).toEqual(['     a']);
    expect(find('-\n  a\n\n     b')).toEqual([]);
    expect(find('-\ta\n\n       b\n\n        c')).toEqual(['        c']);
    expect(find('-      a\n\n      b')).toEqual(['-      a', '      b']);
    expect(find('10) \t\ta')).toEqual(['10) \t\ta']);
    // A blockquote below a list, and a list in a blockquote
    expect(find('- a\n\n>     b')).toEqual(['>     b']);
    expect(find('> - a\n>\n>       b\n>\n>     c')).toEqual(['>       b']);
  });

  test('finds code after a block that isn’t a paragraph', () => {
    expect(find('* * *\n\ta')).toEqual(['\ta']);
    expect(find('a\n===\n    b')).toEqual(['    b']);
    expect(find('```\na\n```\n    b')).toEqual(['```', 'a', '```', '    b']);
  });

  test('takes a paragraph that goes on without markers into account', () => {
    expect(find('- a\nb\n\n    c')).toEqual([]);
    expect(find('> a\n    b\n\n    c')).toEqual(['    c']);
    expect(find('- a\n# b\n    c')).toEqual(['    c']);
    expect(find('> a\n- b\n\n    c')).toEqual([]);
    // Neither an empty item nor a number other than 1 ends a paragraph
    expect(find('a\n2020. b\n\n     c')).toEqual(['     c']);
    expect(find('a\n*\n\n    b\n1. c\n\n    d')).toEqual(['    b']);
  });

  test('finds fenced code in a list item or a blockquote', () => {
    expect(find('- ```js\n  a\n\n  ```\n  b')).toEqual(['```js', '  a', '', '  ```']);
    expect(find('> ~~~\n> a\n> ~~~\n> b')).toEqual(['~~~', '> a', '> ~~~']);
    // The block ends along with what it’s in
    expect(find('> ```\n> a\n\nb')).toEqual(['```', '> a']);
    expect(find('- ```\n  a\nb')).toEqual(['```', '  a']);
    // Not a closing fence
    expect(find('```\n    ```\na')).toEqual(['```', '    ```', 'a']);
  });

  test('tells which fenced code starts after a marker', () => {
    const value = '- ```\n  a\n  ```\n\n```\nb\n```\n\n    c\n\n> ~~~\n> d\n\n    e';

    expect(
      findCodeLines(value).nestedFenceRanges.map(([start, end]) => value.slice(start, end).trim()),
    ).toEqual(['```', 'a', '```', '~~~', '> d']);
  });

  test('ignores the content of a footnote', () => {
    expect(find('[^1]: a\n\n    b\n\n        c')).toEqual(['        c']);
  });

  test('only finds fenced code without indented code', () => {
    expect(find('    a\n\n-     ```\n      b', { hasIndentedCode: false })).toEqual([
      '```',
      '      b',
    ]);
  });
});
