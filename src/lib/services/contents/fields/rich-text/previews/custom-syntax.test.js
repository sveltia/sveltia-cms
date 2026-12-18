/* eslint-disable jsdoc/require-jsdoc */

import { describe, expect, it } from 'vitest';

import { shortcodeSyntax } from '$lib/test/shortcode-syntax';

import { convertSyntaxToMarkdown, escapeText, toInlineCode } from './custom-syntax.js';

/**
 * Syntax of `{{ expression }}`, `{% tag %}`, `{% endtag %}`, `{% self / %}`, `{# comment #}` and
 * `{% import a %}` statements.
 * @type {import('@sveltia/ui').TextEditorSyntax}
 */
const liquid = {
  name: 'liquid',
  startCharacters: '{',
  allowSplitTags: true,
  readToken: (text, index) => {
    const regex = /\{(?:\{.*?\}\}|%\s*(end)?(\w+)(?:\s[^%]*?)?(\/)?\s*%\}|#.*?#\})/y;

    regex.lastIndex = index;

    const match = regex.exec(text);

    if (!match) {
      return null;
    }

    const [source, isClose, name, isSelfClosing] = match;
    const start = index;
    const end = index + source.length;

    if (source.startsWith('{{')) {
      return { type: 'expression', start, end };
    }

    if (source.startsWith('{#')) {
      return { type: 'comment', start, end };
    }

    if (name === 'import') {
      return { type: 'statement', start, end };
    }

    return {
      type: 'tag',
      start,
      end,
      name,
      kind: isClose ? 'close' : isSelfClosing ? 'self-closing' : 'open',
    };
  },
};

/**
 * Convert the Markdown with the syntax.
 * @param {string} markdown Markdown.
 * @param {[number, number][]} [excludedRanges] Ranges left as is.
 * @returns {string} Markdown.
 */
const convert = (markdown, excludedRanges) =>
  convertSyntaxToMarkdown(markdown, liquid, { excludedRanges });

describe('escapeText()', () => {
  it('escapes the punctuation with character references', () => {
    expect(escapeText('a-b <c>')).toBe('a&#45;b &#60;c&#62;');
  });
});

describe('toInlineCode()', () => {
  it('joins the lines and escapes the source', () => {
    expect(toInlineCode('{{ a\n  b }}')).toBe('<code>&#123;&#123; a b &#125;&#125;</code>');
  });
});

describe('convertSyntaxToMarkdown()', () => {
  it('leaves Markdown without syntax as is', () => {
    expect(convert('# a\n\n*b* {c}')).toBe('# a\n\n*b* {c}');
  });

  it('shows an expression and a tag as inline code', () => {
    expect(convert('a {{ b }} c')).toBe('a <code>&#123;&#123; b &#125;&#125;</code> c');
    expect(convert('{% note a %}\n\nb\n\n{% endnote %}')).toBe(
      '<code>&#123;&#37; note a &#37;&#125;</code>\n\nb\n\n' +
        '<code>&#123;&#37; endnote &#37;&#125;</code>',
    );
    expect(convert('{% self / %}')).toBe('<code>&#123;&#37; self &#47; &#37;&#125;</code>');
  });

  it('removes a statement and a comment', () => {
    expect(convert('{% import a %}\n\nb {# c #}d')).toBe('\n\nb d');
  });

  it('leaves the ranges excluded as is', () => {
    const markdown = '{% a %}b{% enda %} {{ c }}';

    expect(convert(markdown, [[0, 18]])).toBe(
      '{% a %}b{% enda %} <code>&#123;&#123; c &#125;&#125;</code>',
    );
  });

  it('escapes a `<` before the syntax so it can’t start a tag with what follows', () => {
    expect(convert('<{# a #}img onerror=x>')).toBe('&lt;img onerror=x>');
  });

  it('removes the ranges found, and replaces the tokens with the given function', () => {
    expect(
      convertSyntaxToMarkdown('  {{ a }}\n  b', liquid, {
        replaceToken: (markdown, { start, end }) => `[${markdown.slice(start + 3, end - 3)}]`,
        findRanges: () => [
          [0, 2],
          [10, 12],
        ],
      }),
    ).toBe('[a]\nb');
  });
});

describe('a tag or expression in the destination of a link', () => {
  it('becomes `#`, which keeps the link', () => {
    const syntax = /** @type {any} */ (shortcodeSyntax);
    const markdown = '[a]({{< ref "a.md" >}}) ![b](<{{< b >}}>) [c](/x/{{< c >}}) d {{< e >}}';

    expect(convertSyntaxToMarkdown(markdown, { ...syntax, readsLinkDestinations: true })).toBe(
      `[a](#) ![b](<#>) [c](/x/#) d ${toInlineCode('{{< e >}}')}`,
    );
  });
});
