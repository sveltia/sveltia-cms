import { describe, expect, test } from 'vitest';

import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';

import { findCodeLines } from './code-lines';
import { findLiteralRanges, findProtectedRanges } from './protected-ranges';

describe('findProtectedRanges()', () => {
  /**
   * Find the protected text.
   * @param {string} value Value.
   * @param {object} [options] Options.
   * @param {[number, number][]} [options.codeRanges] Ranges of the code.
   * @param {any} [options.syntax] Syntax.
   * @returns {string[]} Text.
   */
  const find = (value, { codeRanges = [], syntax } = {}) =>
    findProtectedRanges(value, {
      codeRanges,
      codeLineRanges: findCodeLines(value, { hasIndentedCode: !syntax }).ranges,
      syntax,
    }).map(([start, end]) => value.slice(Math.max(start, 0), end));

  test('finds raw HTML without text', () => {
    expect(find('<style>\na\n\nb</style> c')).toContain('<style>\na\n\nb</style>');
    expect(find('<script a></script><script b></script>')).toEqual(
      expect.arrayContaining(['<script a></script>', '<script b></script>']),
    );
    expect(find('<?a?> <![CDATA[b]]> <!C d>')).toEqual(['<?a?>', '<![CDATA[b]]>', '<!C d>']);
  });

  test('finds a script in MDX, except for a self-closing one and a component', () => {
    const syntax = mdxEditorSyntax;

    expect(find('<script>\na\n</script>', { syntax })).toContain('<script>\na\n</script>');
    expect(find('<script a="b" />\n\n<Script c="d" />\n\n<Style>\n\ne', { syntax })).toEqual([
      '<script a="b" />',
      '<Script c="d" />',
      '<Style>',
    ]);
  });

  test('ignores a self-closing tag', () => {
    const syntax = mdxEditorSyntax;

    expect(find('<pre />\n\na\n\n<pre>b</pre>', { syntax })).toEqual([
      '<pre>b</pre>',
      '<pre />',
      '<pre>',
      '</pre>',
    ]);
    expect(find('<script a={() => b()} />\n\nc\n\n<script>d</script>', { syntax })).toContain(
      '<script>d</script>',
    );
    // A slash in the content doesn’t make the tag a self-closing one
    expect(find('<code a="/>">b <c /></code>', { syntax })).toContain(
      '<code a="/>">b <c /></code>',
    );
    // HTML has no such tag
    expect(find('<pre />a</pre>')).toContain('<pre />a</pre>');
    expect(find('{{< code a="b}" />}}\n\nc\n\n{{< code d="/" >}}e{{< /code >}}')).toEqual([
      '{{< code d="/" >}}e{{< /code >}}',
      '{{< code a="b}" />}}',
      '{{< code d="/" >}}',
      '{{< /code >}}',
    ]);
  });

  test('finds code in HTML elements and template blocks', () => {
    expect(find('<pre a>\nb\n\nc</pre>')).toContain('<pre a>\nb\n\nc</pre>');
    expect(find('a <code>b</code> c')).toContain('<code>b</code>');
    expect(find('<PRE>a</PRE>')).toContain('<PRE>a</PRE>');
    expect(find('<Code>a</Code>', { syntax: mdxEditorSyntax })).toEqual(['<Code>', '</Code>']);
    expect(find('a \\<code>b</code>')).not.toContain('<code>b</code>');

    [
      '{{< highlight js >}}\na\n\nb\n{{< /highlight >}}',
      '{{% code %}}a{{% / code %}}',
      '{% highlight js %}a{% endhighlight %}',
      '{%- raw -%}a{%- endraw -%}',
      '{% codeblock a.js %}a{% endcodeblock %}',
      '{{< code-toggle >}}a{{< /code-toggle >}}',
    ].forEach((value) => {
      expect(find(`${value} c`)).toContain(value);
    });

    expect(find('{{< code-tabs >}}a{{< code >}}b{{< /code >}}')).toContain(
      '{{< code >}}b{{< /code >}}',
    );
    expect(find('{{< note >}}a{{< /note >}}')).toEqual(['{{< note >}}', '{{< /note >}}']);
  });

  test('goes on to the end of the value if there is no end', () => {
    expect(find('a\n  <!-- b\n\nc')).toEqual(['<!-- b\n\nc']);
    expect(find('> - <!-- b\n\nc')).toEqual(['<!-- b\n\nc']);
    expect(find('a <!-- b\n\nc')).toEqual([]);
    // A script or a style sheet does anywhere
    expect(find('<script></script><script>\n\na\n')).toContain('<script>\n\na\n');
    expect(find('a <style>\n\nb')).toContain('<style>\n\nb');
    expect(find('a \\<style>\n\nb')).toEqual([]);
  });

  test('ignores raw HTML in code', () => {
    expect(find('`<!--` a -->', { codeRanges: [[0, 6]] })).toEqual([]);
    expect(find('`<!--` a\n\n<!--\nb\n\nc', { codeRanges: [[0, 6]] })).toEqual(['<!--\nb\n\nc']);
  });

  test('ignores a tag in indented code, or in fenced code in a list item', () => {
    expect(find('    <script>\n\na')).toEqual(['    <script>']);
    expect(find('- ```\n  <!-- a\n  ```\n\nb')).toEqual(['```', '\n  <!-- a', '\n  ```']);
  });

  test('finds template tags', () => {
    expect(find('{{< a "b" >}} {{ c }} {% d\ne %} { f }')).toEqual([
      '{{< a "b" >}}',
      '{{ c }}',
      '{% d\ne %}',
    ]);
    expect(find('{{ a\n\nb }}')).toEqual([]);
  });

  test('finds bare URLs and email addresses', () => {
    expect(find('(https://a.com/@b) _www.c.com/@d_ e.f@g.com @h awww.i')).toEqual([
      'https://a.com/@b)',
      'www.c.com/@d_',
      'e.f@g.com',
    ]);
    expect(find('[http://a.com](/b)')).toEqual(['](/b)', 'http://a.com']);
    // The URL of a link or a tag ends along with it
    expect(find('[a](http://b.com)@c')).toEqual(['](http://b.com)']);
    expect(find('<a href="http://b.com">@c</a>')).toEqual(['<a href="http://b.com">', '</a>']);
  });

  test('finds links and indented code, except in MDX', () => {
    expect(find('[a]: /b\n\n    c')).toEqual(['[a]: /b', '[a]', '\n    c']);
    expect(find('[a]: /b\n\n    c', { syntax: mdxEditorSyntax })).toEqual(['[a]: /b', '[a]']);
  });
});

describe('findLiteralRanges()', () => {
  /**
   * Find the literal text.
   * @param {string} value Value.
   * @param {any} [syntax] Syntax.
   * @returns {string[]} Text.
   */
  const find = (value, syntax) =>
    findLiteralRanges(value, [], syntax).map(([start, end]) =>
      value.slice(Math.max(start, 0), end),
    );

  test('finds code elements, comments and template tags, but no link or tag', () => {
    const value = '<pre>a</pre> {{ b }} {% c %} [d](/e) <br>';

    expect(find(value)).toEqual(expect.arrayContaining(['<pre>a</pre>', '{{ b }}', '{% c %}']));
    expect(find('[d](/e) <br>')).toEqual([]);
  });

  test('leaves HTML to the MDX syntax in MDX', () => {
    expect(find('<pre>a</pre>', mdxEditorSyntax)).toEqual(['<pre>a</pre>']);
    expect(find('<!C d>', mdxEditorSyntax)).toEqual([]);
  });

  test('ignores what starts in code', () => {
    expect(findLiteralRanges('`{{a}}`', [[0, 7]])).toEqual([]);
  });
});
