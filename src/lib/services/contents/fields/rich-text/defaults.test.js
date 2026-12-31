// @vitest-environment happy-dom
/* eslint-disable no-script-url */
import { stripTags } from '@sveltia/utils/string';
import { marked } from 'marked';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customFileFormatRegistry } from '$lib/services/api/registries';

import { getDefaultValueMap } from './defaults';

// Keep a spy handle that individual tests can override
vi.mock('@sveltia/utils/string', async (importOriginal) => {
  const original = /** @type {any} */ (await importOriginal());

  return { ...original, stripTags: vi.fn(original.stripTags) };
});

vi.mock('$lib/services/config');

beforeEach(async () => {
  // @ts-ignore
  (await import('$lib/services/config')).cmsConfig = { current: null };
});

/**
 * @import { RichTextField } from '$lib/types/public';
 */

/** @type {Pick<RichTextField, 'widget' | 'name'>} */
const baseFieldConfig = {
  widget: 'richtext',
  name: 'test_richtext',
};

describe('Test getDefaultValueMap()', () => {
  describe('without dynamicValue', () => {
    test('should return default markdown value', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        default: '# Hello World\n\nThis is a **markdown** document.',
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
      });

      expect(result).toEqual({
        content: '# Hello World\n\nThis is a **markdown** document.',
      });
    });

    test('should return empty string when no default', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
      });

      expect(result).toEqual({ content: '' });
    });

    test('should return empty string when default is null', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        // @ts-expect-error - Testing edge case
        default: null,
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
      });

      expect(result).toEqual({ content: '' });
    });

    test('should return empty string when default is undefined', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        default: undefined,
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
      });

      expect(result).toEqual({ content: '' });
    });

    test('should handle different key paths', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        default: 'Sample content',
      };

      const keyPath = 'article.body';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
      });

      expect(result).toEqual({ 'article.body': 'Sample content' });
    });
  });

  describe('with dynamicValue', () => {
    test('should prioritize dynamicValue over default', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        default: 'Default content',
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue: '# Dynamic Content\n\nThis is dynamic.',
      });

      expect(result).toEqual({
        content: '# Dynamic Content\n\nThis is dynamic.',
      });
    });

    test('should sanitize HTML tags in dynamicValue', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        default: 'Default content',
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue:
          '<script>alert("xss")</script># Safe Content\n\n<img src="x" onerror="alert(1)">Safe text',
      });

      // The stripTags function should remove HTML tags
      expect(result.content).not.toContain('<script>');
      expect(result.content).not.toContain('<img');
      expect(result.content).toContain('# Safe Content');
      expect(result.content).toContain('Safe text');
    });

    test('should not turn character references into HTML tags', () => {
      /** @type {RichTextField} */
      const fieldConfig = { ...baseFieldConfig };

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath: 'content',
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue:
          '&lt;svg&gt;&lt;animate onbegin="alert(1)" attributeName=x dur=1s&gt;&lt;/svg&gt; `1 < 2`',
      });

      expect(result.content).toBe(
        '&lt;svg>&lt;animate onbegin="alert(1)" attributeName=x dur=1s>&lt;/svg> `1 < 2`',
      );
    });

    test('should remove the placeholders of the editor, which could hide a tag', () => {
      /**
       * Sanitize the given value.
       * @param {string} dynamicValue Value.
       * @returns {string} Sanitized value.
       */
      const sanitize = (dynamicValue) =>
        getDefaultValueMap({
          fieldConfig: { ...baseFieldConfig },
          keyPath: 'content',
          locale: '_default',
          defaultLocale: '_default',
          dynamicValue,
        }).content;

      expect(sanitize('a \u27e6\ue008aadmaagj\ue009\u27e7 b')).toBe('a \u27e6aadmaagj\u27e7 b');
      expect(sanitize('[&lt;\ue002img src=x onerror=alert(1)>]:')).toBe(
        '[&lt;img src=x onerror=alert(1)>]:',
      );
      expect(sanitize('&lt;&#xE002;&#57346;img src=x>')).toBe('&lt;img src=x>');
      // Sveltia UI 0.104 uses noncharacters instead of private use characters
      expect(sanitize('a \ufdd8{b}\ufdd9 \ufdd0\ufdefc \ufdcf\ufdf0')).toBe('a {b} c \ufdcf\ufdf0');
      expect(sanitize('[&lt;\ufdd7img src=x onerror=alert(1)>]:')).toBe(
        '[&lt;img src=x onerror=alert(1)>]:',
      );
      expect(sanitize('&lt;&#xFDD2;&#64976;img src=x>')).toBe('&lt;img src=x>');
      expect(sanitize('&lt;_Foo> &lt;$Foo> &lt;\u00c9a> 1 < 2')).toBe(
        '&lt;_Foo> &lt;$Foo> &lt;\u00c9a> 1 < 2',
      );
    });

    test('should handle empty dynamicValue', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        default: 'Default content',
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue: '',
      });

      expect(result).toEqual({ content: '' });
    });

    test('should handle dynamicValue when no default exists', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue: 'Dynamic markdown content',
      });

      expect(result).toEqual({ content: 'Dynamic markdown content' });
    });

    test('should preserve markdown formatting in dynamicValue', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        default: 'Default content',
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue: '# Title\n\n**Bold** and *italic* text\n\n- List item 1\n- List item 2',
      });

      expect(result).toEqual({
        content: '# Title\n\n**Bold** and *italic* text\n\n- List item 1\n- List item 2',
      });
    });

    test('should use regex fallback when stripTags throws (e.g. no DOMParser)', () => {
      vi.mocked(stripTags).mockImplementationOnce(() => {
        throw new Error('DOMParser not available');
      });

      /** @type {RichTextField} */
      const fieldConfig = { ...baseFieldConfig };

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath: 'content',
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue: '<b>Bold</b> text with <em>emphasis</em>',
      });

      // The catch-block regex fallback should strip tags
      expect(result.content).toBe('Bold text with emphasis');
    });

    test('should escape an unclosed tag in the regex fallback', () => {
      vi.mocked(stripTags).mockImplementationOnce(() => {
        throw new Error('DOMParser not available');
      });

      /** @type {RichTextField} */
      const fieldConfig = { ...baseFieldConfig };

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath: 'content',
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue: '<b>Bold</b> 1 < 2 <img src=x onerror=alert(1)',
      });

      expect(result.content).toBe('Bold 1 < 2 &lt;img src=x onerror=alert(1)');
    });

    test('should handle undefined dynamicValue', () => {
      /** @type {RichTextField} */
      const fieldConfig = {
        ...baseFieldConfig,
        default: 'Default content',
      };

      const keyPath = 'content';

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath,
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue: undefined,
      });

      expect(result).toEqual({ content: 'Default content' });
    });
  });

  describe('with field_defaults fallback', () => {
    test('should use field_defaults when field has no default', async () => {
      // @ts-ignore
      (await import('$lib/services/config')).cmsConfig = {
        current: {
          field_defaults: { richtext: { default: '# Default from config' } },
        },
      };

      /** @type {RichTextField} */
      const fieldConfig = { ...baseFieldConfig };

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath: 'content',
        locale: '_default',
        defaultLocale: '_default',
      });

      expect(result).toEqual({ content: '# Default from config' });
    });

    test('should prefer field-level default over field_defaults', async () => {
      // @ts-ignore
      (await import('$lib/services/config')).cmsConfig = {
        current: {
          field_defaults: { richtext: { default: '# Default from config' } },
        },
      };

      /** @type {RichTextField} */
      const fieldConfig = { ...baseFieldConfig, default: '# Field default' };

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath: 'content',
        locale: '_default',
        defaultLocale: '_default',
      });

      expect(result).toEqual({ content: '# Field default' });
    });

    test('should return empty string when field_defaults has no default', async () => {
      // @ts-ignore
      (await import('$lib/services/config')).cmsConfig = {
        current: {
          field_defaults: { richtext: {} },
        },
      };

      /** @type {RichTextField} */
      const fieldConfig = { ...baseFieldConfig };

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath: 'content',
        locale: '_default',
        defaultLocale: '_default',
      });

      expect(result).toEqual({ content: '' });
    });

    test('dynamicValue takes precedence over field_defaults', async () => {
      // @ts-ignore
      (await import('$lib/services/config')).cmsConfig = {
        current: {
          field_defaults: { richtext: { default: '# Default from config' } },
        },
      };

      /** @type {RichTextField} */
      const fieldConfig = { ...baseFieldConfig };

      const result = getDefaultValueMap({
        fieldConfig,
        keyPath: 'content',
        locale: '_default',
        defaultLocale: '_default',
        dynamicValue: 'Dynamic content',
      });

      expect(result).toEqual({ content: 'Dynamic content' });
    });
  });
});

/**
 * Get the schemes of the links and images that the given Markdown renders.
 * @param {string} markdown Markdown.
 * @returns {string[]} URL protocols.
 */
const getProtocols = (markdown) => {
  const html = /** @type {string} */ (marked.parse(markdown));
  const doc = new DOMParser().parseFromString(html, 'text/html');

  return [...doc.querySelectorAll('[href], [src]')].map(
    (element) =>
      new URL(
        /** @type {string} */ (element.getAttribute('href') ?? element.getAttribute('src')),
        'https://example.com/',
      ).protocol,
  );
};

describe('Test getDefaultValueMap() with links in dynamicValue', () => {
  /**
   * Sanitize the given value.
   * @param {string} dynamicValue Value.
   * @returns {string} Sanitized value.
   */
  const sanitize = (dynamicValue) =>
    getDefaultValueMap({
      fieldConfig: { ...baseFieldConfig },
      keyPath: 'content',
      locale: '_default',
      defaultLocale: '_default',
      dynamicValue,
    }).content;

  const unsafeProtocols = ['javascript:', 'vbscript:', 'data:'];

  test.each([
    ['[Text](javascript:X)', '[Text]&#40;javascript:X)'],
    ['![alt](data:text/html,X)', '![alt]&#40;data:text/html,X)'],
    ['[Text](VBScript:X "Title")', '[Text]&#40;VBScript:X "Title")'],
    ['[![alt](/a.png)](javascript:X)', '[![alt](/a.png)]&#40;javascript:X)'],
    ['[[a](javascript:X)](javascript:Y)', '[[a]&#40;javascript:X)]&#40;javascript:Y)'],
    ['[a](  JavaScript:X)', '[a]&#40;  JavaScript:X)'],
    ['[a](\njavascript:X)', '[a]&#40;\njavascript:X)'],
    ['> [a](\n> javascript:X)', '> [a]&#40;\n> javascript:X)'],
    ['[a](< javascript:X>)', '[a]&#40;< javascript:X>)'],
    ['[a](&lt;javascript:X>)', '[a]&#40;&lt;javascript:X>)'],
    ['[a](&amp;#106;avascript:X)', '[a]&#40;&#106;avascript:X)'],
    ['[a](&amp;#x6A;avascript:X)', '[a]&#40;&#x6A;avascript:X)'],
    ['[a](javascript&amp;colon;X)', '[a]&#40;javascript&colon;X)'],
    ['[a](javascript\\:X)', '[a]&#40;javascript\\:X)'],
    ['[a](java\tscript:X)', '[a]&#40;java\tscript:X)'],
    ['[a](java\nscript:X)', '[a]&#40;java\nscript:X)'],
    ['[a](java&amp;#10;script:X)', '[a]&#40;java&#10;script:X)'],
    ['`[a](javascript:X)`', '`[a]&#40;javascript:X)`'],
    ['[r]: javascript:X\n\n[r]', '[r]&#58; javascript:X\n\n[r]'],
    ['[r]:javascript:X\n\n[r]', '[r]&#58;javascript:X\n\n[r]'],
    ['> [r]: javascript:X\n\n[r]', '> [r]&#58; javascript:X\n\n[r]'],
    ['- [r]: javascript:X\n\n[r]', '- [r]&#58; javascript:X\n\n[r]'],
    ['1. [r]:\n   javascript:X\n\n[r]', '1. [r]&#58;\n   javascript:X\n\n[r]'],
    ['> [r]:\n> javascript:X\n\n[r]', '> [r]&#58;\n> javascript:X\n\n[r]'],
    ['[a\\]b]: javascript:X\n\n[a\\]b]', '[a\\]b]&#58; javascript:X\n\n[a\\]b]'],
    ['[r]: < javascript:X>\n\n![r]', '[r]&#58; < javascript:X>\n\n![r]'],
    ['[^1]: javascript:X', '[^1]&#58; javascript:X'],
  ])('should turn %j into text', (input, output) => {
    const result = sanitize(input);

    expect(result).toBe(output);
    expect(getProtocols(result).filter((p) => unsafeProtocols.includes(p))).toEqual([]);
  });

  test.each([
    '[a](javascript:X)',
    '[![alt](/a.png)](javascript:X)',
    '![a](data:text/html,X)',
    '[a](\njavascript:X)',
    '> [a](\n> javascript:X)',
    '[a](&#106;avascript:X)',
    '[a](javascript&colon;X)',
    '[r]: javascript:X\n\n[r]',
    '> [r]:\n> javascript:X\n\n[r]',
  ])('should remove the unsafe URL that %j renders', (input) => {
    expect(getProtocols(input).some((p) => unsafeProtocols.includes(p))).toBe(true);
    expect(getProtocols(sanitize(input)).filter((p) => unsafeProtocols.includes(p))).toEqual([]);
  });

  test.each([
    '[a](https://example.com/?u=javascript:x&b=1)',
    '[a](/about "About us") [b](page.html#data:x)',
    '![a](image%20(1).png) [b](ftp://example.com/) [c](mailto:a@example.com)',
    '[![a](/a.png)](/b.md "javascript: guide")',
    '[a](/a%7Bb%7D) {c} [d](e{f}) { % g }',
    '[a](https://example.com/x "{title}") [b](ftp://a)',
    '[a](see data: here)',
    '[r]: https://example.com/\n\n[r]',
    '[note]: see data: here',
    '[^1]: A footnote about javascript: links.',
    '[x] (javascript:x) javascript:x data: {a}',
    'a [b]: c',
  ])('should keep %j', (input) => {
    expect(sanitize(input)).toBe(input);
  });

  test('should keep a named reference in a title in the regex fallback', () => {
    vi.mocked(stripTags).mockImplementationOnce(() => {
      throw new Error('DOMParser not available');
    });

    const input = '[a](/about "About &copy; us")';

    expect(sanitize(input)).toBe(input);
  });

  test('should neutralize links in the regex fallback', () => {
    vi.mocked(stripTags).mockImplementationOnce(() => {
      throw new Error('DOMParser not available');
    });

    expect(sanitize('<b>[a](javascript:X)</b>')).toBe('[a]&#40;javascript:X)');
  });

  test.each(['](', '[', ']:', ']({{', ']({%', ']{{a}}', '](\n>', '](&a', '{', ']({{a}}'])(
    'should handle a long run of %j quickly',
    (part) => {
      const input = part.repeat(50000);
      const start = performance.now();

      sanitize(input);

      expect(performance.now() - start).toBeLessThan(1000);
    },
  );
});

describe('Test getDefaultValueMap() with braces in dynamicValue', () => {
  /**
   * Set the site configuration.
   * @param {Record<string, any>} config Configuration.
   */
  const setConfig = async (config) => {
    // @ts-ignore
    (await import('$lib/services/config')).cmsConfig = { current: config };
  };

  /**
   * Sanitize the given value.
   * @param {string} dynamicValue Value.
   * @param {object} [options] Options.
   * @param {any} [options.fieldConfig] Field configuration.
   * @param {string} [options.keyPath] Key path.
   * @returns {string} Sanitized value.
   */
  const sanitize = (dynamicValue, { fieldConfig = baseFieldConfig, keyPath = 'body' } = {}) =>
    getDefaultValueMap({
      fieldConfig,
      keyPath,
      locale: '_default',
      defaultLocale: '_default',
      dynamicValue,
    })[keyPath];

  const mdxField = { ...baseFieldConfig, format: 'mdx' };
  const INPUT = 'Hi {alert(1)}';
  const LIVE = INPUT;
  const INERT = 'Hi &#123;alert(1)&#125;';

  test.each([
    ['Text {: onclick="X"}', 'Text &#123;: onclick="X"}'],
    ['Text\n{:.a onclick="X"}', 'Text\n&#123;:.a onclick="X"}'],
    ['{::nomarkdown}x{:/}', '&#123;::nomarkdown}x&#123;:/}'],
    ['a \\{: b}', 'a \\&#123;: b}'],
    ['[a]({x}) {: b}', '[a]({x}) &#123;: b}'],
  ])('should make the kramdown syntax in %j inert', (input, output) => {
    expect(sanitize(input)).toBe(output);
    expect(sanitize(input, { fieldConfig: { ...baseFieldConfig, format: 'html' } })).toBe(output);
    expect(sanitize(input, { fieldConfig: { widget: 'markdown', name: 'body' } })).toBe(output);
  });

  test.each([
    ['{{ a }} {% b %} {# c #}', '&#123;{ a }} &#123;% b %} &#123;# c #}'],
    ['{{{ a }}} {{{{b}}}}', '&#123;&#123;{ a }}} &#123;&#123;&#123;{b}}}}'],
    ['{%- a -%} {{- b -}}', '&#123;%- a -%} &#123;{- b -}}'],
    ['{{% a %}} {{< b >}} {{<c>}}', '&#123;&#123;% a %}} &#123;{&lt; b >}} &#123;{&lt;c>}}'],
    [
      '[x]{% comment %}a{% endcomment %}(javascript:X)',
      '[x]&#123;% comment %}a&#123;% endcomment %}(javascript:X)',
    ],
    ['[x{{ "]" }}(javascript:X)', '[x&#123;{ "]" }}(javascript:X)'],
    ['[x]{{ "(" }}javascript:X)', '[x]&#123;{ "(" }}javascript:X)'],
    ['{{ "[x](javascript" }}:X)', '&#123;{ "[x](javascript" }}:X)'],
    ['{{ "%3Cscript%3E" | url_decode }}', '&#123;{ "%3Cscript%3E" | url_decode }}'],
    ['[x](java{{ "script" }}:X)', '[x](java&#123;{ "script" }}:X)'],
    ['[a]({% if x %}{% endif %}javascript:X)', '[a](&#123;% if x %}&#123;% endif %}javascript:X)'],
    ['[a](java{% x %}script:X)', '[a](java&#123;% x %}script:X)'],
  ])('should turn the template code in %j into text', (input, output) => {
    // Leave in what a tag stripper could take for a tag
    vi.mocked(stripTags).mockImplementationOnce((value) => value);

    const result = sanitize(input);

    expect(result).toBe(output);
    vi.mocked(stripTags).mockImplementationOnce((value) => value);
    expect(sanitize(input, { fieldConfig: { ...baseFieldConfig, format: 'html' } })).toBe(output);
    // With no opening delimiter left, a template language keeps the value as is
    expect(result).not.toMatch(/\{[{%#:]/);
    expect(
      getProtocols(result).filter((p) => ['javascript:', 'vbscript:', 'data:'].includes(p)),
    ).toEqual([]);
  });

  test.each(['{{', '{%', '{{<', '{#', '{{{'])('should handle a long run of %j quickly', (part) => {
    const start = performance.now();

    sanitize(part.repeat(50000));

    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('should keep other braces and words in Markdown', () => {
    const input = '{d} {\n\nimport x from "y"\nexport const a = 1';

    expect(sanitize(input)).toBe(input);
  });

  test.each([
    [INPUT, INERT],
    ['{{ a }} {% b %}', '&#123;&#123; a &#125;&#125; &#123;% b %&#125;'],
    ['a \\{b} {: c}', 'a \\&#123;b&#125; &#123;: c&#125;'],
    ['import x from "y"', '&#105;mport x from "y"'],
    ['export const a = 1', '&#101;xport const a = 1'],
    ['a\n\nimport{a} from "y"', 'a\n\n&#105;mport&#123;a&#125; from "y"'],
    ['a\r\nexport*from "y"', 'a\r\n&#101;xport*from "y"'],
    ['import"y"', '&#105;mport"y"'],
    ['a\nexport\n{a}', 'a\n&#101;xport\n&#123;a&#125;'],
    ['[a](javascript:X) {b}', '[a]&#40;javascript:X) &#123;b&#125;'],
    ['[a]({% x %}javascript:X)', '[a](&#123;% x %&#125;javascript:X)'],
  ])('should make %j inert in MDX', (input, output) => {
    expect(sanitize(input, { fieldConfig: mdxField })).toBe(output);
  });

  test.each([
    ['<>', '&lt;>'],
    ['a <-b> <3 a <= b', 'a &lt;-b> &lt;3 a &lt;= b'],
    ['a <', 'a &lt;'],
    ['a < \n\nb', 'a &lt; \n\nb'],
    ['# a <\nb', '# a &lt;\nb'],
    ['| a < |', '| a &lt; |'],
    ['a <\u00a0b', 'a &lt;\u00a0b'],
    ['<{x}', '&lt;&#123;x&#125;'],
  ])('should escape the `<` in %j in MDX', (input, output) => {
    // Leave in what a tag stripper could take for a tag
    vi.mocked(stripTags).mockImplementationOnce((value) => value);

    expect(sanitize(input, { fieldConfig: mdxField })).toBe(output);
  });

  test('should keep a `<` followed by a space in MDX, and any in Markdown and HTML', () => {
    expect(sanitize('a < b <\tc', { fieldConfig: mdxField })).toBe('a < b <\tc');

    const input = '<> <-a> <3 a <';
    const htmlField = { ...baseFieldConfig, format: 'html' };

    vi.mocked(stripTags).mockImplementationOnce((value) => value);
    expect(sanitize(input)).toBe(input);
    vi.mocked(stripTags).mockImplementationOnce((value) => value);
    expect(sanitize(input, { fieldConfig: htmlField })).toBe(input);
  });

  test('should keep words that don’t start a statement in MDX', () => {
    const input = 'important\nexports are up\nWe import goods\n> import x\n- export x\n  imports';

    expect(sanitize(input, { fieldConfig: mdxField })).toBe(input);
  });

  test('should render the same text once MDX is neutralized', () => {
    const input = 'import {a} from "b"';

    expect(marked.parse(sanitize(input, { fieldConfig: mdxField }))).toBe(marked.parse(input));
  });

  test('should keep a byte order mark before a neutralized statement', () => {
    vi.mocked(stripTags).mockImplementationOnce(() => {
      throw new Error('DOMParser not available');
    });

    expect(sanitize('\uFEFFimport x from "y"', { fieldConfig: mdxField })).toBe(
      '\uFEFF&#105;mport x from "y"',
    );
  });

  test('should keep a configured default', () => {
    const fieldConfig = { ...mdxField, default: 'import a from "b"\n\n{a} {: b}' };

    expect(
      getDefaultValueMap({
        fieldConfig: /** @type {any} */ (fieldConfig),
        keyPath: 'body',
        locale: '_default',
        defaultLocale: '_default',
      }).body,
    ).toBe(fieldConfig.default);
  });

  test('should use the format of the field defaults', async () => {
    await setConfig({ field_defaults: { richtext: { format: 'mdx' } } });

    expect(sanitize(INPUT, { keyPath: 'intro' })).toBe(INERT);
    expect(sanitize(INPUT, { fieldConfig: { widget: 'markdown', name: 'body' } })).toBe(LIVE);
  });

  describe('in the body of a file', () => {
    const body = { name: 'body', widget: 'markdown' };

    test.each([
      ['an entry collection', { collections: [{ extension: 'mdx', fields: [body] }] }],
      ['a file', { collections: [{ files: [{ file: 'a.mdx', fields: [body] }] }] }],
      ['a singleton', { singletons: [{ file: 'a.mdx', fields: [body] }] }],
      ['an array file', { collections: [{ file: 'a.mdx', fields: [body] }] }],
      [
        'an index file',
        { collections: [{ fields: [], index_file: { extension: 'mdx', fields: [body] } }] },
      ],
      [
        'an index file with the collection’s extension and fields',
        { collections: [{ extension: 'mdx', fields: [body], index_file: {} }] },
      ],
      [
        'an index file with the collection’s fields',
        { collections: [{ fields: [body], index_file: { extension: 'mdx' } }] },
      ],
      [
        'a collection with `index_file: true`',
        { collections: [{ extension: 'mdx', index_file: true, fields: [body] }] },
      ],
      ['a divider next to it', { collections: [{ divider: true }, { extension: 'mdx' }] }],
    ])('should make MDX inert in %s', async (name, config) => {
      await setConfig(config);

      // Without a field list, as after the divider, the file is found by the body field name
      expect(sanitize(INPUT, { fieldConfig: body })).toBe(INERT);
    });

    test('should use the format of a custom file format', async () => {
      customFileFormatRegistry.set('custom', /** @type {any} */ ({ extension: 'mdx' }));
      await setConfig({ collections: [{ format: 'custom', fields: [body] }] });

      expect(sanitize(INPUT, { fieldConfig: body })).toBe(INERT);
      customFileFormatRegistry.delete('custom');
    });

    test('should use the body field name', async () => {
      const content = { name: 'content', widget: 'markdown' };

      await setConfig({
        collections: [{ extension: 'mdx', body_field: { key: 'content' }, fields: [content] }],
      });

      expect(sanitize(INPUT, { fieldConfig: content, keyPath: 'content' })).toBe(INERT);
      expect(sanitize(INPUT, { fieldConfig: body })).toBe(LIVE);
    });

    test('should look at the collection that has the field', async () => {
      const other = { ...body };

      await setConfig({
        collections: [
          { fields: [body] },
          { extension: 'mdx', fields: [other] },
          { files: [{ file: 'a.md' }] },
        ],
      });

      expect(sanitize(INPUT, { fieldConfig: body })).toBe(LIVE);
      expect(sanitize(INPUT, { fieldConfig: other })).toBe(INERT);
      // A copy of the field configuration could be in any of them
      expect(sanitize(INPUT, { fieldConfig: { ...body } })).toBe(INERT);
    });

    test('should apply to another format as the site still reads MDX', async () => {
      const fieldConfig = { ...baseFieldConfig, format: 'markdown' };

      await setConfig({ collections: [{ extension: 'mdx', fields: [fieldConfig] }] });

      expect(sanitize(INPUT, { fieldConfig })).toBe(INERT);
    });

    test('should keep braces in other files and fields', async () => {
      await setConfig({ collections: [{ extension: 'md', fields: [body] }] });
      expect(sanitize(INPUT, { fieldConfig: body })).toBe(LIVE);

      await setConfig({ collections: [{ extension: 'mdx', fields: [body] }] });
      expect(sanitize(INPUT, { fieldConfig: body, keyPath: 'intro' })).toBe(LIVE);
    });
  });

  test.each(['<', '< ', '{', '{:', '}', '\nimport', '\nimport ', '\uFEFF', '\nexport{'])(
    'should handle a long run of %j quickly',
    (part) => {
      const input = part.repeat(50000);
      const start = performance.now();

      sanitize(input, { fieldConfig: mdxField });
      sanitize(input);

      expect(performance.now() - start).toBeLessThan(1000);
    },
  );
});
