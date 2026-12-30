import { describe, expect, test, vi } from 'vitest';

import { updateRichTextLinks } from '$lib/services/contents/fields/rich-text/links';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';

/**
 * Replace the URL `/old` with another one in the links of a value.
 * @param {string} value Value.
 * @param {object} [options] Options.
 * @param {any} [options.format] Value format.
 * @param {any} [options.syntax] Syntax of the field.
 * @param {boolean} [options.hasMath] Whether the field can have equations.
 * @param {string} [options.from] URL to replace.
 * @param {string} [options.to] New URL.
 * @returns {string} New value.
 */
const update = (value, { format = 'markdown', syntax, hasMath, from = '/old', to = '/new' } = {}) =>
  updateRichTextLinks(value, { format, syntax, hasMath }, (url) => (url === from ? to : undefined));

describe('updateRichTextLinks()', () => {
  test('returns a value without any link as is, without reading it', () => {
    const callback = vi.fn();
    const value = 'See /old and <aside>/old</aside> [a] (b)';

    expect(updateRichTextLinks(value, { format: 'markdown' }, callback)).toBe(value);
    expect(callback).not.toHaveBeenCalled();
  });

  test.each([
    ['[a](/old)', '[a](/new)'],
    ['a [b](/old) c [d](/old)', 'a [b](/new) c [d](/new)'],
    ['[a](</old>)', '[a](</new>)'],
    ['[a](/old "Title /old")', '[a](/new "Title /old")'],
    ["[a](/old 'T') [b](/old (T))", "[a](/new 'T') [b](/new (T))"],
    ['[a]( /old )', '[a]( /new )'],
    ['[/old](/old)', '[/old](/new)'],
    ['[a\nb](/old)', '[a\nb](/new)'],
    ['[a](\n/old\n)', '[a](\n/new\n)'],
    ['[a](/old?q=1&r=2)', '[a](/new?q=1&r=2)'],
    ['[a](/old#top)', '[a](/new#top)'],
    ['[a](/old?q#top "t")', '[a](/new?q#top "t")'],
    ['[[b]](/old) [\\[c\\]](/old)', '[[b]](/new) [\\[c\\]](/new)'],
    ['\\\\[a](/old)', '\\\\[a](/new)'],
    ['[![i](/img.png)](/old)', '[![i](/img.png)](/new)'],
    ['\\![a](/old)', '\\![a](/new)'],
  ])('rewrites an inline link: %s', (value, expected) => {
    expect(update(value)).toBe(expected);
  });

  test('keeps a trailing slash as written', () => {
    expect(update('[a](/old/)', { from: '/old/', to: '/new' })).toBe('[a](/new/)');
    expect(update('[a](/old)', { to: '/new/' })).toBe('[a](/new)');
    expect(update('[a](/old/#x)', { from: '/old/', to: '/new' })).toBe('[a](/new/#x)');
  });

  test('keeps the root path in the form it’s given', () => {
    expect(update('[a](/)', { from: '/', to: '/new' })).toBe('[a](/new)');
    expect(update('[a](/)', { from: '/', to: '/new/' })).toBe('[a](/new/)');
    expect(update('[a](/old)', { to: '/' })).toBe('[a](/)');
  });

  test('looks up the whole URL before the part before the query', () => {
    expect(update('[a](/faq#shipping)', { from: '/faq#shipping', to: '/ship' })).toBe('[a](/ship)');
    expect(update('[a](/faq#other)', { from: '/faq#shipping', to: '/ship' })).toBe(
      '[a](/faq#other)',
    );
  });

  test.each([
    ['![a](/old)'],
    ['\\[a](/old)'],
    ['[a\\](/old)'],
    ['a](/old)'],
    ['[a] (/old)'],
    ['[a](/older) [b](/old/x)'],
    ['`[a](/old)`'],
    ['`` [a](/old) ``'],
    ['[a`](/old)`'],
    ['```\n[a](/old)\n```'],
    ['~~~\n[a](/old)\n~~~'],
    ['a\n\n    [a](/old)\n'],
    ['<!-- [a](/old) <a href="/old"> -->'],
    ['<code><a href="/old">x</a></code>'],
    ['<pre>\n[a](/old)\n</pre>'],
    ['{{< ref "[a](/old)" >}}'],
    ['{% raw %}\n[a](/old)\n{% endraw %}'],
    ['{{ "<a href=\'/old\'>" }}'],
    ['[a]({{< ref "/old" >}})'],
  ])('leaves alone: %s', (value) => {
    expect(update(value)).toBe(value);
  });

  test('keeps everything else byte for byte', () => {
    const value = [
      '# Title\r\n\r\n',
      '*  [a](/old)  \t\r\n',
      '| x | [b](/old) |\r\n',
      '&amp; \u200b<br/>\r\n',
    ].join('');

    expect(update(value)).toBe(value.replaceAll('(/old)', '(/new)'));
  });

  test.each([
    ['[a]: /old', '[a]: /new'],
    ['[a]: </old> "t"', '[a]: </new> "t"'],
    ['[a]:\n  /old\n  "t"', '[a]:\n  /new\n  "t"'],
    ['> [a]: /old', '> [a]: /new'],
    ['> [a]: /old\r\n> [b]: /old#x\r\n', '> [a]: /new\r\n> [b]: /new#x\r\n'],
    ['[/old]: /old', '[/old]: /new'],
    ['- [a]: /old', '- [a]: /new'],
  ])('rewrites a reference definition: %s', (value, expected) => {
    expect(update(value)).toBe(expected);
  });

  test.each([['[^a]: /old'], ['```\n[a]: /old\n```'], ['<!--\n[a]: /old\n-->']])(
    'leaves a definition alone: %s',
    (value) => {
      expect(update(value)).toBe(value);
    },
  );

  test.each([
    ['<a href="/old">x</a>', '<a href="/new">x</a>'],
    ["<a href='/old'>x</a>", "<a href='/new'>x</a>"],
    ['<a href=/old>x</a>', '<a href=/new>x</a>'],
    ['<A HREF="/old">x</A>', '<A HREF="/new">x</A>'],
    [
      '<a\n  class="b"\n  href="/old?a=1&amp;b=2"\n>x</a>',
      '<a\n  class="b"\n  href="/new?a=1&amp;b=2"\n>x</a>',
    ],
    ['<a title=\'href="/old"\' href="/old">x</a>', '<a title=\'href="/old"\' href="/new">x</a>'],
    ['<a href="/old#a&amp;b">x</a>', '<a href="/new#a&amp;b">x</a>'],
  ])('rewrites an HTML link: %s', (value, expected) => {
    expect(update(value)).toBe(expected);
  });

  test.each([
    ['<a name="x">x</a>'],
    ['<area href="/old">'],
    ['<link href="/old"><a id="y">y</a>'],
    ['<img src="/old"> <a href="/other">x</a>'],
  ])('leaves a tag alone: %s', (value) => {
    expect(update(value)).toBe(value);
  });

  test('decodes entities and backslash escapes, but not percent escapes', () => {
    expect(update('<a href="/a&amp;b">x</a>', { from: '/a&b' })).toBe('<a href="/new">x</a>');
    expect(update('[a](/a&amp;b)', { from: '/a&b' })).toBe('[a](/new)');
    expect(update('[a](/it&#39;s)', { from: "/it's" })).toBe('[a](/new)');
    expect(update('[a](/it&#x27;s#x)', { from: "/it's" })).toBe('[a](/new#x)');
    expect(update('[a](/a\\_b)', { from: '/a_b' })).toBe('[a](/new)');
    expect(update('<a href="/a\\_b">x</a>', { from: '/a_b' })).toBe('<a href="/a\\_b">x</a>');
    expect(update('[a](/a%20b)', { from: '/a%20b' })).toBe('[a](/new)');
  });

  test('writes the new URL encoded or not, like the old one', () => {
    expect(update('[a](/%E3%81%82)', { from: '/%E3%81%82', to: '/い' })).toBe('[a](/%E3%81%84)');
    expect(update('[a](/あ)', { from: '/あ', to: '/い' })).toBe('[a](/い)');
    expect(update('[a](</a b>)', { from: '/a b', to: '/c d' })).toBe('[a](</c d>)');
    expect(update('[a](/a%20b)', { from: '/a%20b', to: '/c d' })).toBe('[a](/c%20d)');
    expect(update('<a href="/a b">x</a>', { from: '/a b', to: '/c d' })).toBe(
      '<a href="/c d">x</a>',
    );
  });

  describe('a hostile new URL can’t break out of the link', () => {
    test.each([
      ['/a"b', '/a%22b'],
      ["/a'b", '/a%27b'],
      ['/a<b>c', '/a%3Cb%3Ec'],
      ['/a b', '/a%20b'],
      ['/a\nb', '/a%0Ab'],
      ['/a\tb', '/a%09b'],
      ['/a\u007fb', '/a%7Fb'],
      ['/a\u3000b', '/a%E3%80%80b'],
      ['/a`b', '/a%60b'],
      ['/a\\b', '/a%5Cb'],
      ['/a{{b}}', '/a%7B%7Bb%7D%7D'],
      ['/a|b', '/a%7Cb'],
    ])('%j', (to, encoded) => {
      expect(update('[a](/old)', { to })).toBe(`[a](${encoded})`);
      expect(update('<a href="/old">x</a>', { to })).toBe(`<a href="${encoded}">x</a>`);
      expect(update('[a]: /old', { to })).toBe(`[a]: ${encoded}`);
    });

    test('an equals sign, in a value without quotes', () => {
      const to = '/x=[c](//evil)';

      expect(update('<a href=/old>x</a>', { to })).toBe('<a href=/x&#61;[c](//evil)>x</a>');
      expect(update('<a href="/old">x</a>', { to })).toBe('<a href="/x=[c](//evil)">x</a>');
      expect(update('[a](/old)', { to: '/x=y' })).toBe('[a](/x=y)');
    });

    test('parentheses', () => {
      expect(update('[a](/old)', { to: '/a(b)c' })).toBe('[a](/a(b)c)');
      expect(update('[a](/old)', { to: '/a)b' })).toBe('[a](/a%29b)');
      expect(update('[a](/old)', { to: '/a(b' })).toBe('[a](/a%28b)');
      expect(update('[a](/old)', { to: '/a((b))' })).toBe('[a](/a%28%28b%29%29)');
      expect(update('<a href="/old">x</a>', { to: '/a)b' })).toBe('<a href="/a)b">x</a>');
    });

    test('character references', () => {
      expect(update('[a](/old)', { to: '/a&copy;' })).toBe('[a](/a&amp;copy;)');
      expect(update('[a](/old)', { to: '/a&#39;' })).toBe('[a](/a&amp;#39;)');
      expect(update('[a](/old)', { to: '/a&b' })).toBe('[a](/a&b)');
      expect(update('<a href="/old">x</a>', { to: '/a&copy;' })).toBe(
        '<a href="/a&amp;copy;">x</a>',
      );
      expect(update('<a href=/old>x</a>', { to: '/a&b' })).toBe('<a href=/a&amp;b>x</a>');
    });

    test('a lone surrogate', () => {
      expect(update('[a](/%E3%81%82)', { from: '/%E3%81%82', to: '/\ud800' })).toBe(
        '[a](/%EF%BF%BD)',
      );
    });
  });

  describe('edits never overlap', () => {
    test('leaves a definition-like line in an attribute of a tag alone', () => {
      const value = '<a href="/x" title="b\n[c]: /old\n">d</a>';

      expect(update(value)).toBe(value);
    });

    test('updates only the inline link after a definition-like line', () => {
      expect(update('[note\n[a]: /old#](/old)')).toBe('[note\n[a]: /old#](/new)');
    });

    test('updates a definition whose URL looks like a tag', () => {
      expect(update('[b]: </old>', { from: '/old' })).toBe('[b]: </new>');
    });

    test('makes no edit for a tag whose `href` stays', () => {
      expect(update('<a href="/x">[b](/old)</a>\n[c]: /old')).toBe(
        '<a href="/x">[b](/new)</a>\n[c]: /new',
      );
    });
  });

  test('doesn’t take a link in an equation for one', () => {
    const value = '$$\n[a](/old)\n$$\n\n[b](/old)';

    expect(update(value, { hasMath: true })).toBe('$$\n[a](/old)\n$$\n\n[b](/new)');
    expect(update(value)).toBe('$$\n[a](/new)\n$$\n\n[b](/new)');
  });

  describe('MDX', () => {
    const syntax = mdxEditorSyntax;

    test('rewrites links and the lower case tag only', () => {
      expect(update('[a](/old)\n\n<a href="/old">x</a> <A href="/old">y</A>', { syntax })).toBe(
        '[a](/new)\n\n<a href="/new">x</a> <A href="/old">y</A>',
      );
    });

    test.each([
      ['<a href={"/old"}>x</a>'],
      ['{/* [a](/old) */}'],
      ['export const a = "[a](/old)";'],
      ['<Link to="[a](/old)" />'],
    ])('leaves alone: %s', (value) => {
      expect(update(value, { syntax })).toBe(value);
    });

    test('rewrites an indented link, as MDX has no indented code', () => {
      expect(update('<Note>\n\n    [a](/old)\n\n</Note>', { syntax })).toBe(
        '<Note>\n\n    [a](/new)\n\n</Note>',
      );
    });

    test('leaves a value with syntax that can’t be read alone', () => {
      const value = '[a](/old)\n\n<Foo bar={>';

      expect(update(value, { syntax })).toBe(value);
    });
  });

  describe('HTML format', () => {
    const format = 'html';

    test('rewrites the elements but no Markdown', () => {
      expect(update('<p><a href="/old">[a](/old)</a></p>\n[b]: /old', { format })).toBe(
        '<p><a href="/new">[a](/old)</a></p>\n[b]: /old',
      );
    });

    test('leaves a comment and code alone', () => {
      const value = '<!-- <a href="/old"> --><pre><a href="/old">x</a></pre>';

      expect(update(value, { format })).toBe(value);
    });
  });
});
