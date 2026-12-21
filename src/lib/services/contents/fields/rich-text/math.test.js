import { mdxSyntax } from '@sveltia/ui';
import { afterEach, describe, expect, test } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import {
  findMathRanges,
  formatEquation,
  hasMathOption,
  maskEquations,
  parseEquation,
} from '$lib/services/contents/fields/rich-text/math';

/**
 * @import { RichTextField } from '$lib/types/public';
 */

/**
 * Get the sources of the equations in the given Markdown.
 * @param {string} markdown Markdown.
 * @returns {string[]} Sources.
 */
const getSources = (markdown) =>
  findMathRanges(markdown).map(([start, end]) => markdown.slice(start, end));

describe('hasMathOption()', () => {
  afterEach(() => {
    cmsConfig.current = undefined;
  });

  /**
   * Get the option of a field with the given options.
   * @param {Partial<RichTextField>} options Options.
   * @returns {boolean} Result.
   */
  const get = (options) => hasMathOption({ name: 'body', widget: 'richtext', ...options });

  test('is off by default', () => {
    expect(get({})).toBe(false);
  });

  test('takes the option of the root field within an editor component', () => {
    const root = /** @type {RichTextField} */ ({ name: 'body', widget: 'richtext', math: true });

    expect(hasMathOption({ name: 'content', widget: 'richtext' }, root)).toBe(true);
    expect(hasMathOption({ name: 'content', widget: 'richtext', math: false }, root)).toBe(false);
  });

  test('falls back to the field defaults', () => {
    cmsConfig.current = /** @type {any} */ ({ field_defaults: { richtext: { math: true } } });

    expect(get({})).toBe(true);
    expect(get({ math: false })).toBe(false);
  });
});

describe('parseEquation()', () => {
  test('gets the TeX of a line and of a block', () => {
    expect(parseEquation('$x^2$')).toEqual({ tex: 'x^2', displayMode: false });
    expect(parseEquation('$$x$$')).toEqual({ tex: 'x', displayMode: true });
  });

  test('takes off the indentation the lines have in common', () => {
    expect(parseEquation('$$\n  a\n    b\n  $$').tex).toBe('a\n  b');
  });
});

describe('formatEquation()', () => {
  test('writes a line and a block', () => {
    expect(formatEquation({ tex: ' x ', displayMode: false })).toBe('$x$');
    expect(formatEquation({ tex: 'a\n\nb', displayMode: true })).toBe('$$\na\nb\n$$');
  });

  test('keeps a block equation on one line if it was', () => {
    expect(formatEquation({ tex: 'x', displayMode: true, oneLine: true })).toBe('$$x$$');
    expect(formatEquation({ tex: 'a\nb', displayMode: true, oneLine: true })).toBe('$$\na\nb\n$$');
  });

  test('joins the lines of an inline equation only if they can’t stay', () => {
    expect(formatEquation({ tex: 'a\nb', displayMode: false })).toBe('$a\nb$');
    expect(formatEquation({ tex: 'a\n- b', displayMode: false })).toBe('$a - b$');
  });

  test.each(['', '  \n ', 'a $ b', 'a\\'])('can’t write %j', (tex) => {
    expect(formatEquation({ tex, displayMode: false })).toBeUndefined();
  });
});

describe('findMathRanges()', () => {
  test('finds inline and display equations', () => {
    expect(getSources('$a$ and $$b$$\n\n$$\nc\n$$')).toEqual(['$a$', '$$b$$', '$$\nc\n$$']);
  });

  test.each(['$5 and $10', '\\$a$', '`$a$`', '```\n$a$\n```', '[a](/$b$)'])(
    'finds none in %s',
    (markdown) => {
      expect(getSources(markdown)).toEqual([]);
    },
  );
});

describe('findMathRanges() in MDX', () => {
  test.each(["import A from '$lib/a'\nimport B from '$lib/b'", "<Foo price={'$a$'} />"])(
    'finds none in %s',
    (mdx) => {
      expect(findMathRanges(mdx, { syntax: mdxSyntax })).toEqual([]);
    },
  );

  test('finds an equation with braces, and one in a component', () => {
    const mdx = '$x_{1}$\n\n<Callout>\n$y$\n</Callout>';

    expect(findMathRanges(mdx, { syntax: mdxSyntax })).toHaveLength(2);
  });
});

describe('findMathRanges() with `<` in MDX', () => {
  test('doesn’t read a tag within an equation', () => {
    const mdx = '$x <y$ then $c>d$';

    expect(findMathRanges(mdx, { syntax: mdxSyntax })).toHaveLength(2);
  });

  test('takes the rest as Markdown after syntax that can’t be read', () => {
    const mdx = '$a$\n\n{oops\n\n$b$';

    expect(findMathRanges(mdx, { syntax: mdxSyntax })).toHaveLength(2);
  });
});

describe('maskEquations()', () => {
  test('blanks out the equations, keeping the length and lines, and puts them back', () => {
    const markdown = 'a $b <c$\n\n> $$\n> <d\n> $$\n\n<e />';
    const { masked, restore } = maskEquations(markdown, findMathRanges(markdown));

    expect(masked).toHaveLength(markdown.length);
    expect(masked).not.toContain('<c');
    expect(masked).not.toContain('<d');
    expect(masked).toContain('\n> ');
    expect(restore(masked)).toBe(markdown);
  });

  test('doesn’t shift the equations after one that has been dropped', () => {
    const markdown = '$a$ $b$';
    const { masked, restore } = maskEquations(markdown, findMathRanges(markdown));

    expect(restore(masked.slice(4))).toBe('$b$');
  });

  test('leaves a filler character of the text as is', () => {
    expect(maskEquations('\uFDD0', []).restore('\uFDD0')).toBe('\uFDD0');
  });
});
