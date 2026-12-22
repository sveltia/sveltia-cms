/**
 * Placeholders for the equations in the preview of a RichText field with the `math` option.
 */

import { lexer, walkTokens } from 'marked';

import { getLine, getLineStart } from '$lib/services/contents/fields/rich-text/components/lines';
import {
  findMathRanges,
  mathChunk,
  renderEquation,
} from '$lib/services/contents/fields/rich-text/math';
import { hashString } from '$lib/services/contents/fields/rich-text/previews/hash';
import {
  getCodeRanges,
  isWithinRanges,
} from '$lib/services/contents/fields/rich-text/previews/syntax';

/**
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 */

/**
 * Regular expression to match a line up to within the alternative text of an image, the title of a
 * link or a bare URL, where a preview placeholder would break the Markdown.
 */
const NO_PLACEHOLDER_PREFIX_REGEX = new RegExp(
  [
    String.raw`!\[[^\]]*$`,
    // A destination followed by a title that isn’t closed yet
    [
      String.raw`\]\([ \t]*(?:<[^<>\n]*>|(?:[^\s()<>]|\([^\s()]*\))*)[ \t]+`,
      String.raw`(?:"(?:[^"\\]|\\.)*|'(?:[^'\\]|\\.)*|\((?:[^()\\]|\\.)*)$`,
    ].join(''),
    String.raw`(?<=^|[\s*_~]|(?<!\])\()(?:https?:\/\/|www\.)[^\s<>]*$`,
  ].join('|'),
);

/**
 * Find the ranges of the HTML elements whose content is shown as is, like `<pre>`.
 * @param {string} markdown Markdown.
 * @returns {TextRange[]} Ranges.
 */
const findHTMLCodeRanges = (markdown) => {
  // A tag within Markdown code is text
  const text = getCodeRanges(markdown).reduce(
    (result, [start, end]) =>
      `${result.slice(0, start)}${' '.repeat(end - start)}${result.slice(end)}`,
    markdown,
  );

  return [...text.matchAll(/<(pre|code|kbd|samp)\b[^>]*>[^]*?<\/\1\s*>/gi)].map(
    ({ 0: element, index }) => [index, index + element.length],
  );
};

/**
 * Find the equations in the given Markdown that can be replaced with a placeholder.
 * @param {string} markdown Markdown.
 * @returns {TextRange[]} Ranges.
 */
const findPreviewRanges = (markdown) => {
  const htmlCodeRanges = findHTMLCodeRanges(markdown);

  return findMathRanges(markdown).filter(
    ([start]) =>
      !isWithinRanges(start, htmlCodeRanges) &&
      !NO_PLACEHOLDER_PREFIX_REGEX.test(markdown.slice(getLineStart(markdown, start), start)),
  );
};

/**
 * Regular expression to match the delimiter row of a table, which has at least one pipe.
 */
const TABLE_DELIMITER_REGEX =
  /^(?:[ \t]*>)*[ \t]*\|?(?:[ \t]*:?-+:?[ \t]*\|)+(?:[ \t]*:?-+:?)?[ \t]*$/;

/**
 * Check if a line of the given Markdown is in a table.
 * @param {string} markdown Markdown.
 * @param {number} index Index on the line.
 * @returns {boolean} Result.
 */
const isInTable = (markdown, index) => {
  const before = markdown.slice(0, index).split(/\n[ \t>]*\n/);
  const lines = /** @type {string} */ (before.at(-1)).split('\n');
  const lineEnd = markdown.indexOf('\n', index);
  // The line after the header row is the delimiter row
  const nextLine = lineEnd < 0 ? '' : getLine(markdown, lineEnd + 1);

  return (
    /^(?:[ \t]*>)*[ \t]*\|/.test(/** @type {string} */ (lines.at(-1))) ||
    // Without leading pipes, the delimiter row tells a table from a paragraph
    [...lines, nextLine].some((line) => TABLE_DELIMITER_REGEX.test(line))
  );
};

/**
 * Get the TeX of an equation, without its delimiters, the blockquote markers of its lines, and the
 * backslashes a table has before its pipes.
 * @param {string} markdown Markdown.
 * @param {TextRange} range Range of the equation.
 * @returns {{ tex: string, displayMode: boolean }} TeX, and whether it’s a display equation.
 */
const getTex = (markdown, [start, end]) => {
  const displayMode = markdown.startsWith('$$', start);
  const delimiterLength = displayMode ? 2 : 1;
  const tex = markdown.slice(start + delimiterLength, end - delimiterLength);
  const prefix = markdown.slice(getLineStart(markdown, start), start);
  // The pattern matches any line, so there is always a result
  const [markers] = /** @type {RegExpExecArray} */ (/^(?:[ \t]*>)*/.exec(prefix));
  const depth = markers.split('>').length;

  const unquoted =
    depth > 1 ? tex.replace(new RegExp(`\\n(?: {0,3}> ?){1,${depth - 1}}`, 'g'), '\n') : tex;

  return {
    // As in the rest of a table cell, where `\|` is a `|`
    // The table check reads all that comes before, so it’s only run when it matters
    tex:
      unquoted.includes('\\|') && isInTable(markdown, start)
        ? unquoted.replaceAll('\\|', '|')
        : unquoted,
    displayMode,
  };
};

/**
 * Typeset an equation in its preview element, once Temml is loaded. The source stays if it can’t
 * be.
 * @param {HTMLElement} element Preview element.
 * @param {{ tex: string, displayMode: boolean }} equation Equation.
 */
const typeset = (element, { tex, displayMode }) => {
  /**
   * Render the equation in the element.
   * @param {any} chunk The `math` chunk.
   */
  const render = (chunk) => {
    const html = renderEquation(chunk, tex, displayMode);

    if (html !== undefined) {
      element.innerHTML = html;
    }
  };

  if (mathChunk.loaded.current) {
    render(mathChunk.get());
  } else {
    mathChunk
      .load()
      .then(render)
      .catch((error) => {
        // eslint-disable-next-line no-console
        console.error(error);
      });
  }
};

/**
 * Create the preview element of an equation, which shows the source until it’s typeset.
 * @param {string} source Source, delimiters included.
 * @returns {HTMLElement} Element.
 */
const createMathElement = (source) => {
  const element = document.createElement('span');

  element.textContent = source;

  return element;
};

/**
 * Put back the source of each equation Marked reads as code, where a placeholder would show as
 * text. An indented code block can only be told apart by parsing the Markdown.
 * @param {string} markdown Markdown with placeholders.
 * @param {Map<string, string>} sources Sources of the equations, keyed by placeholder.
 * @returns {string} Markdown.
 */
const restoreInCode = (markdown, sources) => {
  let result = markdown;

  walkTokens(lexer(markdown), (token) => {
    if (token.type === 'code' || token.type === 'codespan') {
      [...token.text.matchAll(/<span data-component-key="math-[^"]*"><\/span>/g)].forEach(
        ([placeholder]) => {
          // A placeholder of the value’s own is left as is
          result = result.replace(placeholder, () => sources.get(placeholder) ?? placeholder);
        },
      );
    }
  });

  return result;
};

/**
 * Replace the equations in the given Markdown with placeholders, and add their previews to the
 * given map, so they are rendered like the previews of editor components.
 * @param {string} markdown Markdown.
 * @param {object} maps Preview maps.
 * @param {Map<string, any>} maps.previewMap Map to add the previews to.
 * @param {Map<string, any>} [maps.previousPreviewMap] Previews of the previous run, to be reused.
 * @returns {string} Markdown with placeholders.
 */
export const addMathPreviews = (markdown, { previewMap, previousPreviewMap }) => {
  /** @type {Map<string, number>} */
  const counts = new Map();
  /** @type {Map<string, string>} */
  const sources = new Map();
  let result = '';
  let copied = 0;

  findPreviewRanges(markdown).forEach((range) => {
    const [start, end] = range;
    const source = markdown.slice(start, end);

    // A component between two dollar signs has been replaced with a placeholder already
    if (source.includes('<span data-component-key=')) {
      return;
    }

    const equation = getTex(markdown, range);
    const hash = hashString(`${equation.displayMode} ${equation.tex}`);
    const count = counts.get(hash) ?? 0;
    // An element can only be in one place, so each occurrence has one of its own
    const key = `math-${hash}-${count}`;

    counts.set(hash, count + 1);

    const element = previousPreviewMap?.get(key) ?? createMathElement(source);

    // Not typeset yet, as Temml is new, still loading or has failed to load
    if (!element.firstElementChild) {
      typeset(element, equation);
    }

    previewMap.set(key, element);

    const placeholder = `<span data-component-key="${key}"></span>`;

    sources.set(placeholder, source);
    result += `${markdown.slice(copied, start)}${placeholder}`;
    copied = end;
  });

  result += markdown.slice(copied);

  return sources.size ? restoreInCode(result, sources) : result;
};
