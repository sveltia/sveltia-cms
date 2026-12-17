/**
 * Editor components written as JSX elements, like `<Callout type="info">…</Callout>`, which have
 * the `jsx` option instead of `pattern`, `fromBlock` and `toBlock`.
 */

import { findMdxTokens } from '@sveltia/ui';

import {
  fromJsxElement,
  toJsxElement,
} from '$lib/services/contents/fields/rich-text/components/jsx-element';
import { createMatcher } from '$lib/services/utils/regex';

/**
 * @import { JsxComponent } from '$lib/services/contents/fields/rich-text/components/jsx-element';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import {
 * CustomEditorComponentDefinition,
 * JsxEditorComponentDefinition,
 * } from '$lib/types/public';
 */

/**
 * @typedef {ReturnType<typeof findMdxTokens>['tokens'][number]} MdxToken
 */

/**
 * Check if the given component definition has the `jsx` option.
 * @param {{ jsx?: any } | CustomEditorComponentDefinition | undefined} definition Definition passed
 * to the `CMS.registerEditorComponent()` API.
 * @returns {definition is JsxEditorComponentDefinition} Result.
 */
export const isJsxComponent = (definition) =>
  !!definition && 'jsx' in definition && definition.jsx !== undefined;

/**
 * Find the tags of the given element.
 * @param {string} text Text.
 * @param {string} elementName Name of the element.
 * @returns {MdxToken[]} Tags in the order they appear.
 */
const findTags = (text, elementName) =>
  findMdxTokens(text).tokens.filter(({ type, name }) => type === 'tag' && name === elementName);

/**
 * Find the end of the element starting with one of the given tags.
 * @param {MdxToken[]} tags Tags with the same name.
 * @param {number} index Index of the opening or self-closing tag.
 * @returns {number | undefined} Index right after the element, or `undefined` if it’s not closed.
 */
const findElementEnd = (tags, index) => {
  let depth = 0;

  return tags.slice(index).find(({ kind }) => {
    if (kind === 'open') {
      depth += 1;
    } else if (kind === 'close') {
      depth -= 1;
    }

    return depth === 0;
  })?.end;
};

/**
 * Match the component at the given position.
 * @param {string} text Text.
 * @param {JsxComponent} component Component.
 * @param {number} start Index of the element.
 * @param {number} end Index right after the element.
 * @returns {RegExpExecArray | undefined} Match like that of a regular expression that captures the
 * whole element, or `undefined` if the element isn’t an instance of the component.
 */
const matchElement = (text, component, start, end) => {
  const source = text.slice(start, end);

  // An inline element is within a line, and a block takes whole lines
  const isInPlace = component.jsx.inline
    ? !source.includes('\n')
    : (start === 0 || text[start - 1] === '\n') && /^[ \t]*(?:\n|$)/.test(text.slice(end));

  return isInPlace && fromJsxElement(source, component)
    ? /** @type {RegExpExecArray} */ (
        Object.assign([source, source], { index: start, input: text, groups: undefined })
      )
    : undefined;
};

/**
 * Find the instances of a component in the given text. An instance within another one is part of
 * it.
 * @param {string} text Text.
 * @param {JsxComponent} component Component.
 * @returns {RegExpExecArray[]} Matches in the order they appear.
 */
export const findJsxMatches = (text, component) => {
  const { name } = component.jsx;

  if (!text.includes(`<${name}`)) {
    return [];
  }

  const tags = findTags(text, name);
  /** @type {RegExpExecArray[]} */
  const matches = [];
  let lastEnd = 0;

  tags.forEach(({ start, kind }, index) => {
    const end = start < lastEnd || kind === 'close' ? undefined : findElementEnd(tags, index);
    const match = end ? matchElement(text, component, start, end) : undefined;

    if (match) {
      matches.push(match);
      lastEnd = /** @type {number} */ (end);
    }
  });

  return matches;
};

/**
 * Match a component at the start of the given text. The editor tries this with the rest of the
 * document on every line, so read only as many paragraphs as it takes to find the end of the
 * element. The text is never cut within a paragraph, where that could change what the syntax means.
 * @param {string} text Text.
 * @param {JsxComponent} component Component.
 * @returns {RegExpExecArray | undefined} Match.
 */
const matchAtStart = (text, component) => {
  const { name } = component.jsx;

  if (!text.startsWith(`<${name}`) || !/[\s/>]/.test(text[name.length + 1])) {
    return undefined;
  }

  let length = 0;
  /** @type {number | undefined} */
  let end;

  while (end === undefined && length < text.length) {
    const breakIndex = text.indexOf('\n\n', Math.max(length * 2, 1000));

    length = breakIndex === -1 ? text.length : breakIndex;

    const tags = findTags(text.slice(0, length), name);

    end = tags[0]?.start === 0 ? findElementEnd(tags, 0) : undefined;
  }

  return end ? matchElement(text, component, 0, end) : undefined;
};

/**
 * Create a regular expression that matches an element. One for a block has the `m` flag, which
 * tells it from an inline component, and only matches at the start of the text.
 * @param {JsxComponent} component Component.
 * @returns {RegExp} Regular expression.
 */
const createJsxPattern = (component) => {
  const { inline } = component.jsx;

  return createMatcher(new RegExp('(?!)', inline ? '' : 'm'), (text) =>
    inline ? findJsxMatches(text, component)[0] : matchAtStart(text, component),
  );
};

/**
 * Convert the definition of a component with the `jsx` option to the shape of any other field-based
 * one, so the editor and the preview can handle it the same way.
 * @param {JsxEditorComponentDefinition} definition Definition passed to the
 * `CMS.registerEditorComponent()` API.
 * @returns {ResolvedEditorComponentDefinition} Resolved definition.
 */
export const resolveJsxComponent = (definition) => ({
  ...definition,
  pattern: createJsxPattern(definition),
  /**
   * Get the field values. The whole element is captured as well, because the match itself can have
   * placeholders of the editor.
   * @param {RegExpMatchArray} match Match.
   * @returns {Record<string, any>} Values.
   */
  fromBlock: ([, source]) =>
    /** @type {Record<string, any>} */ (fromJsxElement(source, definition)),
  /**
   * Write the element.
   * @param {Record<string, any>} props Field values.
   * @returns {string} Source.
   */
  toBlock: (props) => toJsxElement(props, definition),
});
