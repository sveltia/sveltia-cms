/* eslint-disable jsdoc/require-jsdoc */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config';

import { rewriteComponents } from './rewrite';

/**
 * Register components with the registry.
 * @param {...any} definitions Definitions.
 */
const register = (...definitions) => {
  definitions.forEach((definition) => {
    customComponentRegistry.set(definition.id, definition);
  });
};

/**
 * Sort the parameters of a shortcode.
 * @param {string} params Parameters.
 * @returns {string} Sorted parameters.
 */
const sortParams = (params) => params.trim().split(/\s+/).sort().join(' ');

/** A shortcode whose `toBlock` sorts its parameters. */
const SHORTCODE = {
  id: 'video',
  label: 'Video',
  fields: [{ name: 'params' }],
  pattern: /{{< video (.*?) >}}/,
  fromBlock: (/** @type {string[]} */ [, params]) => ({ params }),
  toBlock: (/** @type {any} */ { params }) => `{{< video ${sortParams(params)} >}}`,
};

/** A mention, like `@ann`, which is written with braces. */
const MENTION = {
  id: 'user',
  label: 'User',
  fields: [{ name: 'name' }],
  pattern: /@\{(\w+)\}|@(\w+)/,
  fromBlock: (/** @type {string[]} */ [, a, b]) => ({ name: a ?? b }),
  toBlock: (/** @type {any} */ { name }) => `@{${name}}`,
};

/** A block component with a Markdown field. */
const ASIDE = {
  id: 'aside',
  label: 'Aside',
  fields: [{ name: 'body', widget: 'markdown' }],
  pattern: /^<aside>\n([\s\S]*?)\n<\/aside>/,
  fromBlock: (/** @type {string[]} */ [, body]) => ({ body }),
  toBlock: (/** @type {any} */ { body }) => `<aside class="note">\n${body}\n</aside>`,
};

/** A block component whose output still matches. */
const BOX = {
  id: 'box',
  label: 'Box',
  fields: [{ name: 'body', widget: 'markdown' }],
  pattern: /^<box[^>]*>\n([\s\S]*?)\n<\/box>/m,
  fromBlock: (/** @type {string[]} */ [, body]) => ({ body }),
  toBlock: (/** @type {any} */ { body }) => `<box v="2">\n${body}\n</box>`,
};

/**
 * Rewrite a value of a `body` field of a collection.
 * @param {string} value Value.
 * @param {object} [options] Options.
 * @param {any} [options.fieldConfig] Field configuration.
 * @param {any} [options.collection] Collection.
 * @returns {{ result: string, skipped: string[] }} Result and the skipped components.
 */
const rewrite = (value, { fieldConfig, collection } = {}) => {
  /** @type {string[]} */
  const skipped = [];

  const result = rewriteComponents(value, {
    fieldConfig: fieldConfig ?? { name: 'body', widget: 'markdown' },
    keyPath: 'body',
    draft: /** @type {any} */ ({ collection: collection ?? {} }),
    /**
     * Record a skipped component.
     * @param {any} def Definition.
     */
    onSkip: (def) => {
      skipped.push(def.id);
    },
  });

  return { result, skipped };
};

beforeEach(() => {
  cmsConfig.current = /** @type {any} */ ({});
});

afterEach(() => {
  customComponentRegistry.clear();
});

describe('rewriteComponents()', () => {
  test('rewrites a component nested in itself with `delimiters`', () => {
    register({ ...BOX, delimiters: { open: /^<box[^>]*>$/m, close: '</box>' } });

    const value = '<box>\n<box>\nText\n</box>\n</box>\n';

    expect(rewrite(value)).toEqual({
      result: '<box v="2">\n<box v="2">\nText\n</box>\n</box>\n',
      skipped: [],
    });
  });

  test('rewrites each instance, leaving the other text as it is', () => {
    register(SHORTCODE);

    const value =
      'Some *text*  \n\n{{< video b=1 a=2 >}}\n\n* item {{< video d c >}} and {{< video a >}}\n';

    expect(rewrite(value)).toEqual({
      result:
        'Some *text*  \n\n{{< video a=2 b=1 >}}\n\n* item {{< video c d >}} and {{< video a >}}\n',
      skipped: [],
    });
  });

  test('returns the value itself if nothing changes, even with CRLF line endings', () => {
    register(SHORTCODE);

    const value = 'a\r\n{{< video a b >}}\r\n';

    expect(rewrite(value).result).toBe(value);
    expect(rewrite('a\r\n{{< video b a >}}').result).toBe('a\n{{< video a b >}}');
  });

  test('does nothing without custom components, or in an HTML field', () => {
    expect(rewrite('{{< video b a >}}').result).toBe('{{< video b a >}}');

    register(SHORTCODE);

    expect(
      rewrite('{{< video b a >}}', {
        fieldConfig: { name: 'body', widget: 'richtext', format: 'html' },
      }).result,
    ).toBe('{{< video b a >}}');
    expect(
      rewrite('{{< video b a >}}', {
        fieldConfig: { name: 'body', widget: 'markdown', editor_components: ['image'] },
      }).result,
    ).toBe('{{< video b a >}}');
  });

  test('leaves built-in images, the More Tag and their content alone', () => {
    register(SHORTCODE);

    const value = [
      '![a]({{< video b a >}})',
      '',
      '![{{< video d c >}}](x.jpg "{{< video f e >}}")',
      '',
      '<!--more-->',
      '',
      '{{< video h g >}} ![b](y.jpg)',
    ].join('\n');

    expect(
      rewrite(value, {
        fieldConfig: {
          name: 'body',
          widget: 'markdown',
          editor_components: ['image', 'more', 'video'],
        },
      }).result,
    ).toBe(value.replace('{{< video h g >}}', '{{< video g h >}}'));
  });

  test('lets a component that replaces the image syntax be rewritten if it comes first', () => {
    register({
      id: 'yt',
      label: 'YouTube',
      fields: [{ name: 'id' }],
      pattern: /!\[yt\]\((\w+)\)/,
      fromBlock: (/** @type {string[]} */ [, id]) => ({ id }),
      toBlock: (/** @type {any} */ { id }) => `![yt](${id.toLowerCase()})`,
    });

    expect(
      rewrite('![yt](ABC)', {
        fieldConfig: { name: 'body', widget: 'markdown', editor_components: ['yt', 'image'] },
      }).result,
    ).toBe('![yt](abc)');
    expect(rewrite('![yt](ABC)').result).toBe('![yt](ABC)');
  });

  test('skips code and, with the `math` option, equations', () => {
    register(SHORTCODE);

    const value = 'a `{{< video b a >}}`\n\n```\n{{< video b a >}}\n```\n\n$x {{< video b a >}} y$';

    expect(rewrite(value).result).toBe(
      value.replace('$x {{< video b a >}}', '$x {{< video a b >}}'),
    );
    expect(rewrite(value, { fieldConfig: { widget: 'markdown', math: true } }).result).toBe(value);
  });

  test('doesn’t read a code span across blocks', () => {
    register(SHORTCODE);

    [
      '## The ` key\nWrite `{{< video b a >}}` x',
      '- type ` to start\n- `{{< video b a >}}`',
      '| a | b |\n| - | - |\n| ` | t |\n| `{{< video b a >}}` | x |',
    ].forEach((value) => {
      expect(rewrite(value).result).toBe(value);
    });

    const value = '- type `\n  {{< video b a >}}` x';

    expect(rewrite(value).result).toBe(value);
  });

  test('matches an anchored inline pattern at the start of each line’s content', () => {
    register({ ...SHORTCODE, pattern: /^{{< video (.*?) >}}$/ });

    expect(rewrite('x\n{{< video b a >}}\n- {{< video d c >}}\n> # {{< video f e >}}').result).toBe(
      'x\n{{< video a b >}}\n- {{< video c d >}}\n> # {{< video e f >}}',
    );
    expect(rewrite('x {{< video b a >}}').result).toBe('x {{< video b a >}}');
  });

  test('rewrites a block component at the start of a line, followed only by whitespace', () => {
    register(BOX);

    const value =
      'a\n\n<box>\nb\n</box>  \n\n<box>\nc\n</box> d\n\n text <box>\ne\n</box>\n\n```\n<box>\nf\n</box>\n```';

    expect(rewrite(value).result).toBe(value.replace('<box>\nb', '<box v="2">\nb'));
  });

  test('keeps a newline that is part of the match', () => {
    register({ ...BOX, pattern: /^<box[^>]*>\n([\s\S]*?)\n<\/box>\n+/m });

    expect(rewrite('<box>\nb\n</box>\n\nc').result).toBe('<box v="2">\nb\n</box>\n\nc');
  });

  test('matches a block pattern without the `m` flag only at the end, as the editor does', () => {
    register({ ...ASIDE, pattern: /^<aside>\n([\s\S]*?)\n<\/aside>$/ });

    expect(rewrite('<aside>\na\n</aside>\n\nb').result).toBe('<aside>\na\n</aside>\n\nb');
    expect(rewrite('b\n\n<aside>\na\n</aside>').skipped).toEqual(['x-aside']);
  });

  test('keeps the whitespace around an instance that its pattern takes', () => {
    register({ ...SHORTCODE, pattern: /\s*{{< video (.*?) >}}\s*/ });

    expect(rewrite('x {{< video b a >}} y').result).toBe('x {{< video a b >}} y');

    customComponentRegistry.clear();
    register({ ...BOX, pattern: /^<box[^>]*>\n([\s\S]*?)\n<\/box>\s*$/m });

    expect(rewrite('<box>\nb\n</box>\n  \nc').result).toBe('<box v="2">\nb\n</box>\n  \nc');
  });

  test('leaves an indented block component as is, as it would lose its indentation', () => {
    register({ ...BOX, pattern: /^[ \t]*<box[^>]*>\n([\s\S]*?)\n[ \t]*<\/box>/m });

    const value = '- a\n\n  <box>\n  b\n  </box>';

    expect(rewrite(value)).toEqual({ result: value, skipped: ['x-box'] });
  });

  test('passes normalized values to `toBlock`', () => {
    const toBlock = vi.fn(() => '{{< video a >}}');

    register({
      ...SHORTCODE,
      fromBlock: () => ({ params: 'a', __sc_component_name: 'x-video' }),
      toBlock,
    });
    rewrite('{{< video b >}}');

    expect(toBlock).toHaveBeenCalledWith({ params: 'a' });
  });

  test.each([
    [
      '`fromBlock` throws',
      {
        fromBlock: () => {
          throw new Error('No');
        },
      },
    ],
    [
      '`toBlock` throws',
      {
        toBlock: () => {
          throw new Error('No');
        },
      },
    ],
    ['the output isn’t a string', { toBlock: () => ({}) }],
    ['the output isn’t matched', { toBlock: () => 'gone' }],
    ['the output is only partly matched', { toBlock: () => '{{< video a >}} more' }],
    ['the output has more than one instance', { toBlock: () => '{{< video a >}}{{< video b >}}' }],
    ['the output has a newline', { toBlock: () => '{{< video\na >}}' }],
    ['the output is empty', { toBlock: () => '' }],
    [
      'the output changes each time',
      { toBlock: () => `{{< video ${Math.random().toString().slice(2)} >}}` },
    ],
    [
      'a value is lost',
      {
        fromBlock: (/** @type {string[]} */ [, params]) =>
          params === 'b a' ? { params, extra: 'x' } : { params },
        toBlock: () => '{{< video a >}}',
      },
    ],
    [
      'the output can’t be read',
      {
        fromBlock: (/** @type {string[]} */ [, params]) => {
          if (params === 'a') {
            throw new Error('No');
          }

          return { params };
        },
        toBlock: () => '{{< video a >}}',
      },
    ],
    [
      'the second output isn’t a string',
      {
        toBlock: (/** @type {any} */ { params }) => (params === 'a' ? null : '{{< video a >}}'),
      },
    ],
  ])('leaves an instance as is and reports it if %s', (_label, overrides) => {
    register({ ...SHORTCODE, ...overrides });

    expect(rewrite('{{< video b a >}}')).toEqual({
      result: '{{< video b a >}}',
      skipped: ['x-video'],
    });
  });

  test('accepts added values', () => {
    register({
      ...SHORTCODE,
      fromBlock: (/** @type {string[]} */ [, params]) =>
        params.includes('n=1') ? { params, n: '1' } : { params },
      toBlock: () => '{{< video n=1 >}}',
    });

    expect(rewrite('{{< video b >}}').result).toBe('{{< video n=1 >}}');
  });

  test('uses the next component if `fromBlock` of a block component throws', () => {
    register(
      {
        ...BOX,
        id: 'broken',
        fromBlock: () => {
          throw new Error('No');
        },
      },
      BOX,
    );

    expect(rewrite('<box>\nb\n</box>')).toEqual({
      result: '<box v="2">\nb\n</box>',
      skipped: ['x-broken'],
    });
  });

  test('rewrites the Markdown values within a component first', () => {
    register(SHORTCODE, BOX);

    expect(rewrite('<box>\n{{< video b a >}}\n</box>').result).toBe(
      '<box v="2">\n{{< video a b >}}\n</box>',
    );
  });

  test('reports a nested instance once, and still rewrites the outer one', () => {
    register({ ...SHORTCODE, toBlock: () => 'gone' }, BOX);

    expect(rewrite('<box>\n{{< video a >}}\n</box>')).toEqual({
      result: '<box v="2">\n{{< video a >}}\n</box>',
      skipped: ['x-video'],
    });
  });

  test.each([
    [false, '{{< video b a >}}'],
    [true, '{{< video a b >}}'],
    ['exclude_self', '{{< video a b >}}'],
  ])('honors `allow_nested_components: %s`', (allow, nested) => {
    register(SHORTCODE, {
      ...BOX,
      id: 'wrap',
      pattern: /^<wrap[^>]*>\n([\s\S]*?)\n<\/wrap>/m,
      fromBlock: (/** @type {string[]} */ [, body]) => ({ body }),
      toBlock: (/** @type {any} */ { body }) => `<wrap v="2">\n${body}\n</wrap>`,
    });

    const fieldConfig = { name: 'body', widget: 'markdown', allow_nested_components: allow };

    expect(rewrite('<wrap>\n{{< video b a >}}\n</wrap>', { fieldConfig }).result).toBe(
      `<wrap v="2">\n${nested}\n</wrap>`,
    );
  });

  test('doesn’t rewrite a component within itself with `exclude_self`', () => {
    register(SHORTCODE, {
      id: 'wrap',
      label: 'Wrap',
      fields: [{ name: 'body', widget: 'markdown' }],
      pattern: /^<wrap[^>]*>\n([\s\S]*)\n<\/wrap>/m,
      fromBlock: (/** @type {string[]} */ [, body]) => ({ body }),
      toBlock: (/** @type {any} */ { body }) => `<wrap v="2">\n${body}\n</wrap>`,
    });

    const value = '<wrap>\n<wrap>\n{{< video b a >}}\n</wrap>\n</wrap>';

    expect(
      rewrite(value, {
        fieldConfig: { widget: 'markdown', allow_nested_components: 'exclude_self' },
      }).result,
    ).toBe('<wrap v="2">\n<wrap>\n{{< video a b >}}\n</wrap>\n</wrap>');
    expect(rewrite(value, { fieldConfig: { widget: 'markdown' } }).result).toBe(
      '<wrap v="2">\n<wrap v="2">\n{{< video a b >}}\n</wrap>\n</wrap>',
    );
  });

  test('rewrites Markdown values within lists and objects of a component', () => {
    const fields = [
      { name: 'items', widget: 'list', field: { name: 'item', widget: 'markdown' } },
      { name: 'objects', widget: 'list', fields: [{ name: 'text', widget: 'markdown' }] },
      {
        name: 'blocks',
        widget: 'list',
        types: [{ name: 't', fields: [{ name: 'text', widget: 'markdown' }] }],
      },
      {
        name: 'group',
        widget: 'object',
        fields: [
          { name: 'text', widget: 'richtext' },
          { name: 'html', widget: 'richtext', format: 'html' },
        ],
      },
      { name: 'title' },
      { name: 'none', widget: 'list' },
      { name: 'absent', widget: 'object' },
    ];

    register(SHORTCODE, {
      id: 'data',
      label: 'Data',
      fields,
      pattern: /^<!-- data (.*) -->$/m,
      fromBlock: (/** @type {string[]} */ [, json]) => JSON.parse(json),
      toBlock: (/** @type {any} */ props) => `<!-- data ${JSON.stringify(props)} -->`,
    });

    const s = '{{< video b a >}}';
    const t = '{{< video a b >}}';

    const input = {
      items: [s, 1],
      objects: [{ text: s }],
      blocks: [
        { type: 't', text: s },
        { type: 'u', text: s },
      ],
      group: { text: s, html: s, other: s },
      title: s,
      none: ['x'],
      absent: 'y',
    };

    expect(rewrite(`<!-- data ${JSON.stringify(input)} -->`).result).toBe(
      `<!-- data ${JSON.stringify({
        items: [t, 1],
        objects: [{ text: t }],
        blocks: [
          { type: 't', text: t },
          { type: 'u', text: s },
        ],
        group: { text: t, html: s, other: s },
        title: s,
        none: ['x'],
        absent: 'y',
      })} -->`,
    );
  });

  test('keeps a list value that isn’t an array', () => {
    register({
      id: 'data',
      label: 'Data',
      fields: [{ name: 'items', widget: 'list', fields: [] }],
      pattern: /^<!-- data (.*) -->$/m,
      fromBlock: () => ({ items: 'x' }),
      toBlock: () => '<!-- data x -->',
    });

    expect(rewrite('<!-- data y -->').result).toBe('<!-- data x -->');
  });

  test('leaves an instance as is if it would merge with the one next to it', () => {
    register(
      { ...MENTION, toBlock: (/** @type {any} */ { name }) => `@${name}` },
      {
        id: 'shout',
        label: 'Shout',
        fields: [{ name: 'text' }],
        pattern: /\[\[(\w+)\]\]|(\w+)!/,
        fromBlock: (/** @type {string[]} */ [, a, b]) => ({ text: a ?? b }),
        toBlock: (/** @type {any} */ { text }) => `${text}!`,
      },
    );

    expect(rewrite('@{ann}[[bob]] and @{cat} [[dan]]')).toEqual({
      result: '@{ann}bob! and @cat dan!',
      skipped: ['x-user'],
    });
  });

  describe('reporting the text `fromBlock` doesn’t read', () => {
    /** A shortcode that only reads one parameter. */
    const PARTIAL = {
      ...SHORTCODE,
      fields: [{ name: 'id' }],
      pattern: /{{<\s*video id="(.*?)".*? >}}/,
      fromBlock: (/** @type {string[]} */ [, id]) => ({ id }),
      toBlock: (/** @type {any} */ { id }) => `{{< video id="${id}" >}}`,
    };

    const findDrops = (/** @type {string} */ value) => {
      const onDrop = vi.fn();

      rewriteComponents(value, {
        fieldConfig: { name: 'body', widget: 'markdown' },
        keyPath: 'body',
        draft: /** @type {any} */ ({ collection: {} }),
        onDrop,
      });

      return onDrop.mock.calls.map(([{ id }, words]) => [id, words]);
    };

    test('lists the words that are gone', () => {
      register(PARTIAL);

      expect(findDrops('{{< video id="a" autoplay="true" >}} {{< video id="b" >}}')).toEqual([
        ['x-video', ['autoplay', 'true']],
      ]);
    });

    test('includes a word in the pattern if it’s captured', () => {
      register({
        ...PARTIAL,
        pattern: /({{< video id="(?<id>.*?)"(?<autoplay> autoplay)?(?: old)? >}})/,
        fromBlock: (/** @type {any} */ { groups }) => ({ id: groups.id }),
      });

      expect(findDrops('{{< video id="a" autoplay old >}}')).toEqual([['x-video', ['autoplay']]]);
    });

    test('ignores a change of the syntax or of the values', () => {
      register({
        ...PARTIAL,
        pattern: /<video name="(.*?)">|\[(.*?)\]/,
        fromBlock: (/** @type {string[]} */ [, a, b]) => ({ id: a ?? b }),
        toBlock: (/** @type {any} */ { id }) => `[${id.trim().toLowerCase()}]`,
      });

      expect(findDrops('<video name="A b">')).toEqual([]);
    });

    test('includes an instance within another one', () => {
      register(BOX, PARTIAL);

      expect(findDrops('<box>\n{{< video id="a" muted >}}\n</box>')).toEqual([
        ['x-video', ['muted']],
      ]);
    });

    test('ignores an instance that’s left as is', () => {
      register({
        ...PARTIAL,
        pattern: /@\{(\w+)[^}]*\}|@(\w+)/,
        fromBlock: (/** @type {string[]} */ [, a, b]) => ({ id: a ?? b }),
        toBlock: (/** @type {any} */ { id }) => `@${id}`,
      });

      expect(findDrops('@{ann old}s')).toEqual([]);
      expect(findDrops('@{ann old} s')).toEqual([['x-video', ['old']]]);
    });
  });

  test('leaves what the editor doesn’t read as a component alone', () => {
    register(MENTION);

    expect(
      rewrite('@a [@b](https://x.com/@c "@d") <https://x.com/@e> <i title="@f">@g</i> <!-- @h -->'),
    ).toEqual({
      result:
        '@{a} [@{b}](https://x.com/@c "@d") <https://x.com/@e> <i title="@f">@{g}</i> <!-- @h -->',
      skipped: [],
    });
    expect(
      rewrite("import { A } from '@a/b'\n\n@c {f('@d')}\n\n<A e=\"@f\" />\n", {
        collection: { _file: { extension: 'mdx' } },
      }),
    ).toEqual({
      result: "import { A } from '@a/b'\n\n@{c} {f('@d')}\n\n<A e=\"@f\" />\n",
      skipped: [],
    });
  });

  test('leaves the lines the editor keeps as raw source alone', () => {
    register(MENTION);

    [
      '<style>@media print {}</style>',
      '<script>\nconst a = "@ann";\n\nconst b = "@bob";\n</script>',
      '<p>Hi @ann and @bob</p>',
      '[r]: /@ann "t"',
    ].forEach((value) => {
      expect(rewrite(value)).toEqual({ result: value, skipped: [] });
    });

    expect(rewrite('<p>\n@ann and @bob\n</p>\n\n@eve').result).toBe(
      '<p>\n@{ann} and @{bob}\n</p>\n\n@{eve}',
    );
    expect(rewrite('<p>@ann').result).toBe('<p>@{ann}');
    expect(rewrite('<p>@ann @bob').result).toBe('<p>@ann @bob');
    // The same goes for another component before it
    register(SHORTCODE);
    expect(rewrite('<p>{{< video b a >}} @bob').result).toBe('<p>{{< video b a >}} @bob');
    // A tag of MDX is read with the syntax
    expect(rewrite('<p>Hi @ann!</p>', { collection: { _file: { extension: 'mdx' } } }).result).toBe(
      '<p>Hi @{ann}!</p>',
    );
  });

  test('reports an instance in a script, a style sheet, a comment or a link definition', () => {
    register(MENTION);

    [
      '<style>\n@media print {\n}\n</style>',
      '<script>\nconst a = 1; // @ann\n</script>',
      '<!--\n@ann\n-->',
      '[r]: https://example.com/@ann',
    ].forEach((value) => {
      expect(rewrite(value)).toEqual({ result: value, skipped: ['x-user'] });
    });

    // Without an end
    [
      '<!-- a\n@ann',
      '<script>\n@ann',
      '<?a\n@ann\n?>',
      '<![CDATA[\n@ann\n]]>',
      '<!A\n@ann\n>',
    ].forEach((value) => {
      expect(rewrite(value)).toEqual({ result: value, skipped: ['x-user'] });
    });

    // Nothing to report
    expect(rewrite('<!--\n@{ann}\n-->').skipped).toEqual([]);
    expect(rewrite('<style>\n</style>\n\n@ann').result).toBe('<style>\n</style>\n\n@{ann}');
  });

  test('leaves links, multi-line tags, link definitions and indented code alone', () => {
    register(MENTION);

    [
      '[long\nlink](https://example.com/@ann)',
      "[a](https://example.com/@ann 'b')",
      '[a](<https://example.com/a b/@ann>)',
    ].forEach((value) => {
      expect(rewrite(value)).toEqual({ result: value, skipped: [] });
    });

    [
      'a <img\n  src="https://example.com/@ann"\n  alt="b">',
      '[a](\nhttps://example.com/@ann)',
      'a <!-- b\n@ann c -->',
      '> [r]: https://example.com/@ann',
      '1. a\n\n    [r]: https://example.com/@ann',
      'a\n\n    @ann\n    b',
    ].forEach((value) => {
      expect(rewrite(value)).toEqual({ result: value, skipped: ['x-user'] });
    });

    expect(rewrite('1. a\n\n    @ann').result).toBe('1. a\n\n    @{ann}');
    // There is no indented code in MDX
    expect(rewrite('    @ann', { collection: { _file: { extension: 'mdx' } } }).result).toBe(
      '    @{ann}',
    );
  });

  test('reports an instance in a URL, a template tag, a label or code in a list or blockquote', () => {
    register(MENTION);

    [
      'https://example.com/@ann',
      'me@example.com',
      '{{< tweet "@ann" >}}',
      '[@ann]\n\n[@ann]: /a',
      '- ```\n  @ann\n  ```',
      '> ~~~\n> @ann\n> ~~~',
      '-     @ann',
      '* * *\n\t@ann',
      '> <!-- @ann',
      '<script src="a"></script><script>\n@ann',
      '`<!--`\n\n<!--\n@ann\n-->',
      '<pre><code>@ann\n</code></pre>',
      '<PRE>@ann\n</PRE>',
      '{{< code-toggle >}}\n@ann\n{{< /code-toggle >}}',
      '{{< highlight py >}}\n@ann\n{{< /highlight >}}',
    ].forEach((value) => {
      const { result, skipped } = rewrite(value);

      expect(result).toBe(value);
      expect(skipped[0]).toBe('x-user');
    });

    // What follows isn’t protected
    [
      'https://example.com ',
      '[a](https://example.com)',
      '<img src="https://example.com/a.png">',
      '    <script>\n\n',
      '1. ```bash\n   a\n   ```\n\n',
      '> ~~~\n> a\n\n',
    ].forEach((value) => {
      expect(rewrite(`${value}@ann`).result).toBe(`${value}@{ann}`);
    });
  });

  test('leaves a component that is the text or the label of a link as is', () => {
    register({
      id: 'gallery',
      label: 'Gallery',
      fields: [{ name: 'name' }],
      pattern: /\[(gallery\w*)\]|{{< (gallery\w*) >}}/,
      fromBlock: (/** @type {string[]} */ [, a, b]) => ({ name: a ?? b }),
      toBlock: (/** @type {any} */ { name }) => `{{< ${name} >}}`,
    });

    ['[gallery](/a)', '[gallery][b]\n\n[b]: /a', '[gallery]: /a'].forEach((value) => {
      expect(rewrite(value).result).toBe(value);
    });

    expect(rewrite('[gallery] (a)').result).toBe('{{< gallery >}} (a)');
    expect(rewrite('{{< gallery >}}')).toEqual({ result: '{{< gallery >}}', skipped: [] });
  });

  test('finds an anchored component that looks like a tag, or is next to an expression', () => {
    register({
      id: 'icon',
      label: 'Icon',
      fields: [{ name: 'name' }],
      pattern: /^<x-icon name="(\w+)"(?: new)?>$/,
      fromBlock: (/** @type {string[]} */ [, name]) => ({ name }),
      toBlock: (/** @type {any} */ { name }) => `<x-icon name="${name}" new>`,
    });

    expect(rewrite('| <x-icon name="a"> | **<x-icon name="b">** |').result).toBe(
      '| <x-icon name="a" new> | **<x-icon name="b" new>** |',
    );

    register({
      ...SHORTCODE,
      pattern: /^\[video (.*?)\]$/,
      toBlock: (/** @type {any} */ { params }) => `[video ${sortParams(params)}]`,
    });

    expect(
      rewrite('<A b={1}>[video b a]</A>', { collection: { _file: { extension: 'mdx' } } }).result,
    ).toBe('<A b={1}>[video a b]</A>');
    expect(
      rewrite('$x$[video b a]', { fieldConfig: { name: 'body', widget: 'markdown', math: true } })
        .result,
    ).toBe('$x$[video a b]');
  });

  test('rewrites a component that is a script or a comment itself', () => {
    register({
      id: 'gist',
      label: 'Gist',
      fields: [{ name: 'src' }],
      pattern: /^<script src="(.*?)"(?: async)?><\/script>$/m,
      fromBlock: (/** @type {string[]} */ [, src]) => ({ src }),
      toBlock: (/** @type {any} */ { src }) => `<script src="${src}" async></script>`,
    });

    expect(rewrite('<script src="/a.js"></script>')).toEqual({
      result: '<script src="/a.js" async></script>',
      skipped: [],
    });

    // An inline one, more than once on a line and before other text
    register({
      id: 'embed',
      label: 'Embed',
      fields: [{ name: 'src' }],
      pattern: /<script id="(.*?)"(?: async)?><\/script>/,
      fromBlock: (/** @type {string[]} */ [, src]) => ({ src }),
      toBlock: (/** @type {any} */ { src }) => `<script id="${src}" async></script>`,
    });

    expect(rewrite('<script id="a"></script><script id="b"></script>')).toEqual({
      result: '<script id="a" async></script><script id="b" async></script>',
      skipped: [],
    });
  });

  test('leaves an MDX value with syntax that can’t be read alone', () => {
    const collection = { _file: { extension: 'mdx' } };

    register(SHORTCODE);

    ['{{< video b a >}}\n\n{', "{ a\n\nimport A from '{{< video b a >}}'"].forEach((value) => {
      expect(rewrite(value, { collection })).toEqual({ result: value, skipped: ['x-video'] });
    });

    // An equation isn’t read as an expression
    expect(
      rewrite('$\\left\\{ x$ {{< video b a >}}', {
        collection,
        fieldConfig: { name: 'body', widget: 'markdown', math: true },
      }).result,
    ).toBe('$\\left\\{ x$ {{< video a b >}}');
  });

  test('finds a component with an anchored pattern in a piece of text of its own', () => {
    register({ ...SHORTCODE, pattern: /^{{< video (.*?) >}}$/ });

    const before = '{{< video b a >}}';
    const after = '{{< video a b >}}';

    [
      'X',
      '- X',
      '**X**',
      'a _X_ ~~X~~',
      'X**a**',
      '**_X_**',
      '[X](/a)',
      '<b>X</b>',
      '`a`X',
      'a <b>*X*</b>',
    ].forEach((template) => {
      expect(rewrite(template.replaceAll('X', before).replace(/^<b>/, 'a <b>')).result).toBe(
        template.replaceAll('X', after).replace(/^<b>/, 'a <b>'),
      );
    });

    expect(rewrite(`| ${before} | b \\| c |\n| --- | --- |\n| c | ${before} |`)).toEqual({
      result: `| ${after} | b \\| c |\n| --- | --- |\n| c | ${after} |`,
      skipped: [],
    });

    [`a ${before}`, `\\**${before}\\**`, `<p>${before}</p>`, `\`${before}\``].forEach((value) => {
      expect(rewrite(value)).toEqual({ result: value, skipped: [] });
    });

    // Next to another component
    register({
      id: 'user',
      label: 'User',
      fields: [{ name: 'name' }],
      pattern: /@(\w+)/,
      fromBlock: (/** @type {string[]} */ [, name]) => ({ name }),
      toBlock: (/** @type {any} */ { name }) => `@${name}`,
    });

    expect(rewrite(`@ann${before}`).result).toBe(`@ann${after}`);
  });

  describe('values and pipes', () => {
    /** A wiki link with an optional label, which can be written as a tag. */
    const WIKI = {
      id: 'wiki',
      label: 'Wiki',
      fields: [{ name: 'page' }, { name: 'label' }, { name: 'wide', widget: 'boolean' }],
      pattern: /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|<wiki page="(.*?)" label="(.*?)"( wide)?>/,
      fromBlock: (/** @type {string[]} */ [, a, b, c, d, e]) => ({
        page: a ?? c,
        label: b ?? d,
        ...(c ? { wide: e ? 'true' : '' } : {}),
      }),
      toBlock: (/** @type {any} */ { page, label, wide }) =>
        `<wiki page="${page}" label="${label}"${wide ? ' wide' : ''}>`,
    };

    test('converts the values to the types of the fields', () => {
      register(WIKI);

      expect(rewrite('[[Page]] [[Page|Label]]')).toEqual({
        result: '<wiki page="Page" label=""> <wiki page="Page" label="Label">',
        skipped: [],
      });
    });

    test('leaves a missing value to `toBlock` if it handles it', () => {
      register({
        ...WIKI,
        toBlock: (/** @type {any} */ { page, label }) =>
          `<wiki page="${page}" label="${label ?? page}">`,
      });

      expect(rewrite('[[Page]]').result).toBe('<wiki page="Page" label="Page">');
    });

    test('keeps the types of the values, except for a string in a Boolean field', () => {
      register({
        id: 'data',
        label: 'Data',
        fields: [
          { name: 'text' },
          { name: 'list', widget: 'list' },
          { name: 'on', widget: 'boolean' },
          {
            name: 'group',
            widget: 'object',
            fields: [{ name: 'on', widget: 'boolean' }, { name: 'text' }],
          },
        ],
        pattern: /^<!-- data +(.*) -->$/m,
        fromBlock: (/** @type {string[]} */ [, json]) => JSON.parse(json),
        toBlock: (/** @type {any} */ props) => `<!-- data ${JSON.stringify(props)} -->`,
      });

      expect(
        rewrite(
          '<!-- data  {"text":5,"list":[1,null],"on":"false","group":{"on":"true","text":null}} -->',
        ).result,
      ).toBe('<!-- data {"text":5,"list":[1,null],"on":false,"group":{"on":true,"text":null}} -->');
    });

    test('leaves an instance as is if a missing value would be written', () => {
      register({ ...WIKI, fromBlock: (/** @type {string[]} */ [, a, , c]) => ({ page: a ?? c }) });

      expect(rewrite('[[Page]]')).toEqual({ result: '[[Page]]', skipped: ['x-wiki'] });
    });

    test('leaves an instance as is if a missing value is written next to the same word', () => {
      register({
        id: 'link',
        label: 'Link',
        fields: [{ name: 'a' }, { name: 'b' }],
        pattern: /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/,
        fromBlock: (/** @type {string[]} */ [, a, b]) => ({ a, b }),
        toBlock: (/** @type {any} */ { a, b }) => `[[${a}|${b}]]`,
      });

      expect(rewrite('[[undefined behavior]]')).toEqual({
        result: '[[undefined behavior]]',
        skipped: ['x-link'],
      });
    });

    test('leaves an instance with a pipe in a table as is', () => {
      register(WIKI);

      const table = '| a | b |\n| --- | --- |\n| [[A\\|B]] | [[C]] |';

      expect(rewrite(table)).toEqual({
        result: table.replace('[[C]]', '<wiki page="C" label="">'),
        skipped: ['x-wiki'],
      });

      register({
        ...WIKI,
        toBlock: (/** @type {any} */ { page, label }) => `[[${page}|${label}]]`,
      });

      expect(rewrite('| <wiki page="A" label="B"> |')).toEqual({
        result: '| <wiki page="A" label="B"> |',
        skipped: ['x-wiki'],
      });
      expect(rewrite('<wiki page="A" label="B">').result).toBe('[[A|B]]');
    });
  });

  test('searches the value again only once if every instance can be rewritten', () => {
    const matchAll = vi.spyOn(String.prototype, 'matchAll');
    const value = Array(200).fill('{{< video b a >}}').join('\n');

    /**
     * Count the searches of the whole value.
     * @returns {number} Count.
     */
    const countSearches = () =>
      matchAll.mock.contexts.filter((text) => String(text).length === value.length).length;

    register(SHORTCODE);
    expect(rewrite(value).result).toBe(value.replaceAll('b a', 'a b'));

    const count = countSearches();

    matchAll.mockRestore();
    // Code spans, in the original and the new value
    expect(count).toBe(2);
  });

  test('keeps a value that can’t be converted to the type of the field', () => {
    register({
      id: 'data',
      label: 'Data',
      fields: [{ name: 'text', widget: 'markdown' }],
      pattern: /^<!-- data +(.*) -->$/m,
      fromBlock: (/** @type {string[]} */ [, json]) => ({ text: JSON.parse(json) }),
      toBlock: (/** @type {any} */ { text }) => `<!-- data ${JSON.stringify(text)} -->`,
    });

    expect(rewrite('<!-- data  {"a":1} -->')).toEqual({
      result: '<!-- data {"a":1} -->',
      skipped: [],
    });
  });

  test('rewrites a component registered without fields', () => {
    register({ ...SHORTCODE, fields: undefined });

    expect(rewrite('{{< video b a >}}').result).toBe('{{< video a b >}}');
  });

  test('rewrites a pattern-based inline component with `toInline`', () => {
    register({
      id: 'user',
      type: 'inline',
      label: 'User',
      trigger: '@',
      pattern: /@\[(\w+)\]/,
      fromInline: (/** @type {string[]} */ [, name]) => ({ name }),
      toInline: (/** @type {any} */ { name }) => `@[${name.toLowerCase()}]`,
    });

    expect(rewrite('Hi @[Ann] and `@[Bob]`').result).toBe('Hi @[ann] and `@[Bob]`');
  });

  test('reads a tag component with the syntax of the field, keeping its source', () => {
    register({
      id: 'callout',
      label: 'Callout',
      jsx: { name: 'Callout' },
      fields: [{ name: 'type' }, { name: 'children', widget: 'markdown' }],
    });
    register(SHORTCODE);

    const value = "<Callout type='info'>\n{{< video b a >}}\n</Callout>\n\nA *b*";

    const { result, skipped } = rewrite(value, {
      collection: { _file: { extension: 'mdx' } },
    });

    expect(skipped).toEqual([]);
    expect(result).toContain('{{< video a b >}}');
    expect(result.endsWith('\n</Callout>\n\nA *b*')).toBe(true);
    expect(result).toContain("type='info'");
  });

  test('doesn’t take a blank line into a block component', () => {
    register({ ...BOX, pattern: /^\s*<box[^>]*>\n([\s\S]*?)\n<\/box>/ });

    expect(rewrite('a\n\n<box>\nb\n</box>').result).toBe('a\n\n<box v="2">\nb\n</box>');
  });

  test('rewrites the items of a list with an object subfield', () => {
    register(SHORTCODE, {
      id: 'data',
      label: 'Data',
      fields: [
        {
          name: 'items',
          widget: 'list',
          field: { name: 'item', widget: 'object', fields: [{ name: 'text', widget: 'markdown' }] },
        },
      ],
      pattern: /^<!-- data (.*) -->$/m,
      fromBlock: (/** @type {string[]} */ [, json]) => JSON.parse(json),
      toBlock: (/** @type {any} */ props) => `<!-- data ${JSON.stringify(props)} -->`,
    });

    expect(rewrite('<!-- data {"items":[{"text":"{{< video b a >}}"}]} -->').result).toBe(
      '<!-- data {"items":[{"text":"{{< video a b >}}"}]} -->',
    );
  });

  test('leaves an instance as is if a nested value would be lost', () => {
    register({
      ...SHORTCODE,
      fromBlock: (/** @type {string[]} */ [, params]) => ({
        image: params === 'b a' ? { src: 'x', alt: 'y' } : { src: 'x' },
      }),
      toBlock: () => '{{< video a >}}',
    });

    expect(rewrite('{{< video b a >}}')).toEqual({
      result: '{{< video b a >}}',
      skipped: ['x-video'],
    });
  });

  test.each([
    ['an inline', /@\{(\w+)\}|@(\w+)/, '@{ann}bob'],
    ['a block', /^@\{(\w+)\}|^@(\w+)$/m, '@{ann}\nbob'],
  ])('leaves %s instance as is if its output would read differently in place', (_l, pattern, v) => {
    register({
      id: 'user',
      label: 'User',
      fields: [{ name: 'name' }],
      pattern,
      fromBlock: (/** @type {string[]} */ [, a, b]) => ({ name: a ?? b }),
      toBlock: (/** @type {any} */ { name }) => `@${name}`,
    });

    const { result, skipped } = rewrite(v);

    expect({ result, skipped }).toEqual(
      v.includes('\n') ? { result: '@ann\nbob', skipped: [] } : { result: v, skipped: ['x-user'] },
    );
  });
  test('rewrites the Markdown within an inline tag component', () => {
    register(SHORTCODE, {
      id: 'badge',
      label: 'Badge',
      jsx: { name: 'Badge', inline: true },
      fields: [{ name: 'label', widget: 'markdown' }],
    });

    const { result, skipped } = rewrite('A <Badge label="{{< video b a >}}" /> *b*', {
      collection: { _file: { extension: 'mdx' } },
    });

    expect(skipped).toEqual([]);
    expect(result).toContain('{{< video a b >}}');
    expect(result.startsWith('A <Badge ')).toBe(true);
    expect(result.endsWith(' *b*')).toBe(true);
  });
  test('doesn’t remove an instance, even if the pattern matches the newlines left', () => {
    register({ ...BOX, pattern: /^(<x>)?\n+/m, toBlock: () => '' });

    expect(rewrite('<x>\n\nb')).toEqual({ result: '<x>\n\nb', skipped: ['x-box'] });
  });

  test('doesn’t add a missing subfield, and doesn’t need `onSkip`', () => {
    register({
      id: 'data',
      label: 'Data',
      fields: [{ name: 'group', widget: 'object', fields: [{ name: 'text', widget: 'markdown' }] }],
      pattern: /^<!-- data (.*) -->$/m,
      fromBlock: (/** @type {string[]} */ [, json]) => JSON.parse(json),
      toBlock: (/** @type {any} */ props) => {
        if (props.group.fail) {
          throw new Error('No');
        }

        return `<!-- data  ${JSON.stringify(props)} -->`;
      },
    });

    /**
     * Rewrite a value without the `onSkip` option.
     * @param {string} value Value.
     * @returns {string} Result.
     */
    const run = (value) =>
      rewriteComponents(value, {
        fieldConfig: { name: 'body', widget: 'markdown' },
        keyPath: 'body',
        draft: /** @type {any} */ ({ collection: {} }),
      });

    expect(run('<!-- data {"group":{}} -->')).toBe('<!-- data  {"group":{}} -->');
    expect(run('<!-- data {"group":{"fail":true}} -->')).toBe(
      '<!-- data {"group":{"fail":true}} -->',
    );
  });

  test('skips an instance if the new text would change how the text around it is read', () => {
    /** A shortcode that becomes HTML. */
    const FIGURE = {
      id: 'figure',
      label: 'Figure',
      fields: [{ name: 'src' }],
      pattern: /^{{< figure (\S+) >}}$|^<figure>(.*?)<\/figure>$/m,
      fromBlock: (/** @type {string[]} */ [, a, b]) => ({ src: a ?? b }),
      toBlock: (/** @type {any} */ { src }) => `<figure>${src}</figure>`,
    };

    register(MENTION, FIGURE);

    expect(rewrite('**@ann**さん、**@ann** です')).toEqual({
      result: '**@ann**さん、**@{ann}** です',
      skipped: ['x-user'],
    });

    // Only the instance with text below is left as it is
    expect(
      rewrite('{{< figure a >}}\n{{< figure b >}}\n\n{{< figure c >}}\n**d**\n\n{{< figure e >}}'),
    ).toEqual({
      result:
        '<figure>a</figure>\n<figure>b</figure>\n\n{{< figure c >}}\n**d**\n\n<figure>e</figure>',
      skipped: ['x-figure'],
    });

    // The text is raw HTML already
    expect(rewrite('<p>\n<b>a</b> b\n{{< figure c >}}\nd\n</p>')).toEqual({
      result: '<p>\n<b>a</b> b\n<figure>c</figure>\nd\n</p>',
      skipped: [],
    });

    register({ ...FIGURE, toBlock: (/** @type {any} */ { src }) => `<figure>${src}!</figure>` });
    expect(rewrite('<figure>a</figure>\n**b**').skipped).toEqual(['x-figure']);

    register({
      ...FIGURE,
      pattern: /^<figure>(.*?)<\/figure>$|^<div>(.*?)<\/div>$/m,
      toBlock: (/** @type {any} */ { src }) => `<div>${src}</div>`,
    });
    expect(rewrite('<figure>a</figure>\n**b**')).toEqual({
      result: '<div>a</div>\n**b**',
      skipped: [],
    });
  });
});
