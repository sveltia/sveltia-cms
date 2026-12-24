/**
 * Equations of a RichText field with the `math` option. They are found with the rules of the
 * editor, and rendered as MathML with Temml, which is loaded on demand.
 */

import { findSyntaxTokens, mathSyntax } from '@sveltia/ui';

import { createChunkModule } from '$lib/services/app/chunks';
import { cmsConfig } from '$lib/services/config';

/**
 * @import { TextEditorSyntax, TextEditorSyntaxToken } from '@sveltia/ui';
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 * @import { MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * The `math` chunk: Temml and its styles.
 */
export const mathChunk = createChunkModule('math');

/**
 * Add math to a syntax the way the editor does: the syntax is read first, then math, so TeX like
 * `a <b` isn’t read as the start of a tag.
 * @param {TextEditorSyntax} syntax Syntax.
 * @returns {TextEditorSyntax} Syntax that reads math as well, marking its tokens.
 */
const withEquations = (syntax) => {
  const { name, startCharacters, readsLinkDestinations, hasInertLinks } =
    /** @type {TextEditorSyntax & { hasInertLinks?: boolean }} */ (syntax);

  return /** @type {TextEditorSyntax} */ (
    /** @type {unknown} */ ({
      name,
      startCharacters: `${startCharacters}$`,
      keptEscapes: '$',
      linkSyntax: syntax,
      readsLinkDestinations,
      hasInertLinks,
      /**
       * Read the token at the given index.
       * @type {TextEditorSyntax['readToken']}
       */
      readToken: (text, start, context) => {
        const token = syntax.readToken(text, start, context);

        if (token !== null) {
          return token;
        }

        const equation = mathSyntax.readToken(text, start, context);

        return (
          equation &&
          /** @type {TextEditorSyntaxToken & { isEquation: boolean }} */ ({
            ...equation,
            isEquation: true,
          })
        );
      },
    })
  );
};

/**
 * Find the tokens of the equations in the given Markdown.
 * @param {string} markdown Markdown.
 * @param {TextEditorSyntax | undefined} syntax Syntax of the value, if any.
 * @returns {{ start: number, end: number }[]} Tokens.
 */
const findEquationTokens = (markdown, syntax) => {
  /**
   * Find the equations of plain Markdown. A `\$` kept as written is a token too.
   * @returns {{ start: number, end: number }[]} Tokens.
   */
  const findPlain = () =>
    findSyntaxTokens(markdown, mathSyntax).tokens.filter(({ start }) => markdown[start] === '$');

  if (!syntax) {
    return findPlain();
  }

  const { tokens, errorIndex } = findSyntaxTokens(markdown, withEquations(syntax));
  const equations = tokens.filter((token) => 'isEquation' in token);

  // Nothing is read after syntax that can’t be, so the rest is taken as plain Markdown
  return errorIndex === undefined
    ? equations
    : [...equations, ...findPlain().filter(({ start }) => start >= errorIndex)];
};

/**
 * Find the equations the editor reads in the given Markdown.
 * @param {string} markdown Markdown.
 * @param {object} [options] Options.
 * @param {TextEditorSyntax} [options.syntax] Syntax of the value, like MDX, which can have dollar
 * signs of its own, like in `import A from '$lib/a'`.
 * @returns {TextRange[]} Ranges, delimiters included.
 */
export const findMathRanges = (markdown, { syntax } = {}) =>
  // An equation starts with a dollar sign, so a value without one isn’t scanned
  markdown.includes('$')
    ? findEquationTokens(markdown, syntax).map(({ start, end }) => [start, end])
    : [];

/**
 * Check if the given RichText/Markdown field has the `math` option, falling back to the field
 * defaults. It has no effect on HTML.
 * @param {MarkdownField | RichTextField} fieldConfig Field configuration.
 * @param {MarkdownField | RichTextField} [rootFieldConfig] Configuration of the root field, for a
 * field within an editor component, whose value is part of that field’s.
 * @returns {boolean} Result.
 */
export const hasMathOption = (fieldConfig, rootFieldConfig) =>
  !!(
    fieldConfig.math ??
    rootFieldConfig?.math ??
    cmsConfig.current?.field_defaults?.richtext?.math
  );

/**
 * @typedef {object} Equation
 * @property {string} tex TeX, without delimiters.
 * @property {boolean} displayMode Whether it’s a block equation, between `$$`, rather than one
 * within a line, between `$`.
 */

/**
 * Get the TeX of an equation in the editor, without its delimiters, blank lines and the indentation
 * its lines have in common.
 * @param {string} source Source, delimiters included.
 * @returns {Equation} Equation.
 */
export const parseEquation = (source) => {
  const displayMode = source.startsWith('$$');
  const length = displayMode ? 2 : 1;

  const lines = source
    .slice(length, -length)
    .split('\n')
    .filter((line) => line.trim());

  const indent = Math.min(...lines.map((line) => line.length - line.trimStart().length));

  return { tex: lines.map((line) => line.slice(indent).trimEnd()).join('\n'), displayMode };
};

/**
 * Check if the editor and the preview read the given source as one equation.
 * @param {string} source Source.
 * @returns {boolean} Result.
 */
const isEquation = (source) => {
  const [token] = findSyntaxTokens(source, mathSyntax).tokens;

  return token?.start === 0 && token.end === source.length;
};

/**
 * Write the Markdown of an equation. A block equation goes on lines of its own.
 * @param {Equation & { oneLine?: boolean }} equation Equation. With `oneLine`, a block equation
 * written on a single line stays that way if it can.
 * @returns {string | undefined} Source, or `undefined` if the TeX can’t be written between dollar
 * signs, like one with a `$` of its own.
 */
export const formatEquation = ({ tex, displayMode, oneLine = false }) => {
  // A blank line would end the paragraph, and TeX doesn’t allow one in math anyway
  const content = tex
    .split('\n')
    .filter((line) => line.trim())
    .join('\n')
    .trim();

  if (!content) {
    return undefined;
  }

  const candidates = displayMode
    ? [...(oneLine && !content.includes('\n') ? [`$$${content}$$`] : []), `$$\n${content}\n$$`]
    : // A line of TeX can look like the start of a block in Markdown, like `- b`
      [`$${content}$`, `$${content.replace(/\s*\n\s*/g, ' ')}$`];

  return candidates.find(isEquation);
};

/**
 * Hide the equations in the given Markdown from a conversion or check of its syntax, which would
 * read TeX like `a <b` or `{1}` as syntax. The line breaks, and the indentation and blockquote
 * markers after them, are kept.
 * @param {string} markdown Markdown.
 * @param {TextRange[]} ranges Ranges of the equations.
 * @returns {{ masked: string, restore: (text: string) => string }} Markdown of the same length with
 * the equations blanked out, and a function to put them back in a text made from it.
 */
export const maskEquations = (markdown, ranges) => {
  /**
   * Characters that have been replaced, keyed by the filler of their equation.
   * @type {Map<string, string[]>}
   */
  const originals = new Map();
  let masked = '';
  let copied = 0;

  ranges.forEach(([start, end], index) => {
    // A code point that isn’t a character, so text doesn’t have it. There are 32 of them, so an
    // equation a conversion drops doesn’t shift the ones after it
    const filler = String.fromCharCode(0xfdd0 + (index % 32));
    const chars = originals.get(filler) ?? [];

    originals.set(filler, chars);
    masked += markdown.slice(copied, start);
    masked += markdown.slice(start, end).replace(/(\n[ \t>]*)|[^\n]/g, (char, lineBreak) => {
      if (lineBreak) {
        return lineBreak;
      }

      chars.push(char);

      return filler;
    });
    copied = end;
  });

  return {
    masked: masked + markdown.slice(copied),
    /**
     * Put the equations back.
     * @param {string} text Text made from the masked Markdown.
     * @returns {string} Text with the equations.
     */
    restore: (text) =>
      text.replace(/[\uFDD0-\uFDEF]/g, (filler) => originals.get(filler)?.shift() ?? filler),
  };
};

/**
 * Typeset an equation as MathML. TeX that can’t be read is shown in red, and commands like `\href`
 * are left disabled.
 * @param {any} chunk The `math` chunk.
 * @param {string} tex TeX.
 * @param {boolean} displayMode Whether it’s a block equation.
 * @returns {string | undefined} HTML, or `undefined` if Temml can’t take the TeX at all, as it can
 * still overflow the stack with deeply nested TeX.
 */
export const renderEquation = ({ temml }, tex, displayMode) => {
  try {
    // Not `temml.render()`, which refuses a page without a doctype
    return temml.renderToString(tex, { displayMode, throwOnError: false });
  } catch {
    return undefined;
  }
};
