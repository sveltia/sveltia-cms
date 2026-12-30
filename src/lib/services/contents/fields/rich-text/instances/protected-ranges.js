/**
 * Find the text of a Markdown value in which a component can’t be changed: the rich text editor
 * reads one there, though it’s something else on the site, like code or part of a URL.
 */

import { CONTENT_START_SOURCE } from '$lib/services/contents/fields/rich-text/components/lines';
import {
  findMultilineLinkAndTagRanges,
  findRanges,
} from '$lib/services/contents/fields/rich-text/instances/link-ranges';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 */

/**
 * Regular expression to match raw HTML without any text to be shown: a script, a style sheet, a
 * comment, a processing instruction, a CDATA section or a declaration, unless it’s escaped. One
 * without an end goes on to the end of the value: a script or style sheet anywhere, as that’s how a
 * browser reads it, and any other where a block can start.
 * @see https://spec.commonmark.org/0.31.2/#html-blocks
 */
const RAW_HTML_REGEX = new RegExp(
  [
    ['<script(?=[\\s>])', '<\\/script[ \\t]*>|$(?![^])'],
    ['<style(?=[\\s>])', '<\\/style[ \\t]*>|$(?![^])'],
    ['<!--', '-->'],
    ['<\\?', '\\?>'],
    ['<!\\[CDATA\\[', '\\]\\]>'],
    ['<![a-z]', '>'],
  ]
    .map(([start, end]) => `(?<!\\\\)${start}[^]*?(?:${end})|${CONTENT_START_SOURCE}${start}[^]*`)
    .join('|'),
  'gim',
);

/**
 * Regular expression to match an HTML element that holds code, unless it’s escaped.
 */
const CODE_ELEMENT_REGEX = /(?<!\\)<(pre|code)(?=[\s>])[^]*?<\/\1\s*>/gi;

/**
 * Regular expression to match a script, a style sheet or an element that holds code in MDX, unless
 * it’s escaped. Unlike in HTML, a self-closing one has no content, and a capitalized one is a
 * component, like `<Script src="…" />`. A tag can have an arrow function in it.
 */
const MDX_ELEMENT_REGEX =
  /(?<!\\)<(script|style|pre|code)(?=[\s>])(?!(?:=>|"[^"]*"|'[^']*'|[^>"'])*\/>)[^]*?<\/\1\s*>/g;

/**
 * Regular expression to match a block of a template language whose content is code or isn’t shown,
 * like `{{< highlight js >}}…{{< /highlight >}}` or `{{% code %}}…{{% /code %}}`. A self-closing
 * tag, like `{{< code file="…" />}}`, has no content.
 */
const TEMPLATE_CODE_BLOCK_REGEX = (() => {
  const start = String.raw`(?:\{\{[<%]|\{%-?)\s*`;
  const name = '(code(?:-?block|-toggle)?|comment|highlight|raw|verbatim)(?![\\w-])';
  const selfClosing = '(?:"[^"]*"|\x60[^\x60]*\x60|[^"\x60}])*\\/\\s*[>%]\\}\\}';
  const end = String.raw`(?:\/\s*|end)\1\s*(?:[>%]\}\}|-?%\})`;

  return new RegExp(`${start}${name}(?!${selfClosing})[^]*?${start}${end}`, 'g');
})();

/**
 * Regular expression to match a shortcode or another tag of a template language, like
 * `{{< tweet "@user" >}}`, `{{ site.title }}` or `{% raw %}`, which can go over lines.
 */
const TEMPLATE_TAG_REGEX = /\{\{(?:(?!\n[ \t]*\n)[^])*?\}\}|\{%(?:(?!\n[ \t]*\n)[^])*?%\}/g;

/**
 * Regular expression to match a URL or an email address that is made a link on its own.
 * @see https://github.github.com/gfm/#autolinks-extension-
 */
const BARE_AUTOLINK_REGEX =
  /(?<![a-z\d])(?:https?:\/\/|www\.)(?:(?!\]\()[^\s<])+|(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;

/**
 * Find the raw HTML without any text to be shown, the HTML elements that hold code, and the tags
 * and code blocks of a template language. Nothing in them is a link or a component.
 * @param {string} value Value.
 * @param {TextRange[]} codeRanges Ranges of the code, where there are none of them.
 * @param {TextEditorSyntax} [syntax] Syntax of the field.
 * @returns {TextRange[]} Ranges.
 */
export const findLiteralRanges = (value, codeRanges, syntax) =>
  [
    ...(syntax?.name === mdxEditorSyntax.name
      ? [MDX_ELEMENT_REGEX]
      : [RAW_HTML_REGEX, CODE_ELEMENT_REGEX]),
    TEMPLATE_CODE_BLOCK_REGEX,
    TEMPLATE_TAG_REGEX,
  ].flatMap((regex) => findRanges(value, regex, codeRanges));

/**
 * Find the ranges in which a component can’t be changed. One that starts along with a range is not
 * in it, as it can be a whole tag or comment itself, like `<script src="…"></script>`.
 * @param {string} value Value.
 * @param {object} options Options.
 * @param {TextRange[]} options.codeRanges Ranges of the fenced code blocks and code spans.
 * @param {TextRange[]} options.codeLineRanges Ranges of the lines of code blocks, including those
 * that `codeRanges` doesn’t have.
 * @param {TextEditorSyntax} [options.syntax] Syntax of the field.
 * @returns {TextRange[]} Ranges.
 */
export const findProtectedRanges = (value, { codeRanges, codeLineRanges, syntax }) => {
  const allCodeRanges = [...codeRanges, ...codeLineRanges];

  const ranges = [
    ...findLiteralRanges(value, allCodeRanges, syntax),
    ...findMultilineLinkAndTagRanges(value, allCodeRanges),
  ];

  return [
    ...ranges,
    // A URL in a link or a tag ends there, so what follows it isn’t part of the URL
    ...findRanges(value, BARE_AUTOLINK_REGEX, [...allCodeRanges, ...ranges]),
    ...codeLineRanges,
  ];
};
