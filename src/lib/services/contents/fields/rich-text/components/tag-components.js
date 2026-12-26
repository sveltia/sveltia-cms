/**
 * Editor components written as tags of a syntax, like `<Callout type="info">…</Callout>` in MDX or
 * `{{< note >}}…{{< /note >}}` in Hugo, which have the `tag` option, or the `jsx` one for MDX,
 * instead of `pattern`, `fromBlock` and `toBlock`.
 */

import { findSyntaxTokens } from '@sveltia/ui';

import { takesWholeLines } from '$lib/services/contents/fields/rich-text/components/lines';
import { createPairing } from '$lib/services/contents/fields/rich-text/components/pairing';
import {
  readTag,
  reportSyntaxError,
} from '$lib/services/contents/fields/rich-text/components/syntax-calls';
import {
  fromTagElement,
  restoreSource,
  toTagElement,
} from '$lib/services/contents/fields/rich-text/components/tag-element';
import { normalizeProps } from '$lib/services/contents/fields/rich-text/components/utils';
import { findSyntax } from '$lib/services/contents/fields/rich-text/syntax';
import { getOrCreateBounded } from '$lib/services/utils/cache';
import { createMatcher } from '$lib/services/utils/regex';

/**
 * @import { TagComponent } from '$lib/services/contents/fields/rich-text/components/tag-element';
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { SyntaxToken, ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import {
 * CustomEditorComponentDefinition,
 * JsxEditorComponentDefinition,
 * TagComponentOptions,
 * TagEditorComponentDefinition,
 * } from '$lib/types/public';
 */

/**
 * Name of the syntax of the `jsx` option, which is the shorthand of a `tag` option for MDX.
 */
const JSX_SYNTAX_NAME = 'mdx';
/**
 * Number of sources of a component to remember how they’re written.
 */
const REWRITTEN_SOURCES_LIMIT = 1000;
/**
 * Names of the components already reported as unusable, so each is only once.
 * @type {Set<string>}
 */
const reportedIds = new Set();
/**
 * Tags of the components already reported as reading no variant, so each is only once.
 * @type {WeakSet<TagComponentOptions>}
 */
const reportedVariantTags = new WeakSet();

/**
 * Check if the given component definition is written as a tag, with the `tag` option or the `jsx`
 * shorthand.
 * @param {{ jsx?: any, tag?: any } | CustomEditorComponentDefinition | undefined} definition
 * Definition passed to the `CMS.registerEditorComponent()` API, or a resolved one.
 * @returns {definition is JsxEditorComponentDefinition | TagEditorComponentDefinition} Result.
 */
export const isTagComponent = (definition) =>
  !!definition &&
  (('jsx' in definition && definition.jsx !== undefined) ||
    ('tag' in definition && definition.tag !== undefined));

/**
 * Get the options of the tag of a component: the `tag` option, or the `jsx` one, which is the same
 * as `tag` with the MDX syntax.
 * @param {JsxEditorComponentDefinition | TagEditorComponentDefinition} definition Definition.
 * @returns {TagComponentOptions} Options.
 */
export const getTagOptions = (definition) => {
  const { jsx, tag } = /** @type {Record<string, any>} */ (definition);

  return tag ?? { syntax: JSX_SYNTAX_NAME, name: jsx.name, inline: jsx.inline };
};

/**
 * Get the syntax of the tag of a component, if it’s registered and can read and write tags.
 * @param {{ tag: TagComponentOptions }} component Component.
 * @returns {TextEditorSyntax | undefined} Syntax.
 */
const getTagSyntax = ({ tag }) => {
  const syntax = findSyntax(tag.syntax);

  return syntax?.tags ? syntax : undefined;
};

/**
 * Report a component written as a tag whose syntax isn’t registered, or can’t read and write tags,
 * once. It’s called when the component is left out of an editor rather than when its definition is
 * resolved, as a syntax can be registered until then.
 * @param {ResolvedEditorComponentDefinition} component Component.
 */
export const reportUnavailableTagComponent = ({ id, tag }) => {
  if (!tag || getTagSyntax({ tag }) || reportedIds.has(id)) {
    return;
  }

  reportedIds.add(id);

  // eslint-disable-next-line no-console
  console.warn(
    `The editor component “${id}” is written as a tag of the “${tag.syntax}” syntax, which ` +
      'isn’t registered with `CMS.registerEditorSyntax()` or has no `tags`, so the component is ' +
      'not available',
  );
};

/**
 * Report a tag with the name of a component that isn’t read because it has a variant and the
 * component has no `variant` option, once.
 * @param {string} source Source of the element.
 * @param {TagComponent} component Component.
 * @param {TextEditorSyntax} syntax Syntax.
 */
const reportUnreadVariant = (source, { tag }, syntax) => {
  if (tag.variant || reportedVariantTags.has(tag) || !readTag(source, syntax)?.variant) {
    return;
  }

  reportedVariantTags.add(tag);

  // eslint-disable-next-line no-console
  console.warn(
    `A “${tag.name}” tag is left as code, because it has a variant and its editor component has ` +
      'no `variant` option',
  );
};

/**
 * Find the tags of the given element.
 * @param {string} text Text.
 * @param {string} elementName Name of the element.
 * @param {TextEditorSyntax} syntax Syntax.
 * @returns {SyntaxToken[]} Tags in the order they appear.
 */
const findTags = (text, elementName, syntax) =>
  findSyntaxTokens(text, syntax).tokens.filter(
    ({ type, name }) => type === 'tag' && name === elementName,
  );

/**
 * Find the end of the element starting with each of the given tags.
 * @param {SyntaxToken[]} tags Tags with the same name.
 * @returns {(number | undefined)[]} For each tag, the index right after the element, or `undefined`
 * if the tag is a closing one, or the element isn’t closed.
 */
const findElementEnds = (tags) => {
  /** @type {(number | undefined)[]} */
  const ends = new Array(tags.length).fill(undefined);

  const pairing = createPairing((index, end) => {
    ends[index] = end;
  });

  tags.forEach(({ kind, end }, index) => {
    if (kind === 'open') {
      pairing.wait(pairing.open(), index);
    } else if (kind === 'close') {
      pairing.close(end);
    } else {
      // A self-closing tag is an element on its own
      ends[index] = end;
    }
  });

  return ends;
};

/**
 * Match the component at the given position.
 * @param {string} text Text.
 * @param {TagComponent} component Component.
 * @param {TextEditorSyntax} syntax Syntax.
 * @param {number} start Index of the element.
 * @param {number} end Index right after the element.
 * @returns {RegExpExecArray | undefined} Match like that of a regular expression that captures the
 * whole element, or `undefined` if the element isn’t an instance of the component.
 */
const matchElement = (text, component, syntax, start, end) => {
  const source = text.slice(start, end);

  // An inline element is within a line, and a block takes whole lines
  const isInPlace = component.tag.inline
    ? !source.includes('\n')
    : takesWholeLines(text, start, end);

  if (!isInPlace) {
    return undefined;
  }

  if (!fromTagElement(source, component, syntax)) {
    reportUnreadVariant(source, component, syntax);

    return undefined;
  }

  return /** @type {RegExpExecArray} */ (
    Object.assign([source, source], { index: start, input: text, groups: undefined })
  );
};

/**
 * Find the instances of a component in the given text. An instance within another one is part of
 * it.
 * @param {string} text Text.
 * @param {TagComponent} component Component.
 * @returns {RegExpExecArray[]} Matches in the order they appear.
 */
export const findTagMatches = (text, component) => {
  const { name } = component.tag;
  const syntax = getTagSyntax(component);

  if (!syntax || !text.includes(name)) {
    return [];
  }

  const tags = findTags(text, name, syntax);
  const ends = findElementEnds(tags);
  /** @type {RegExpExecArray[]} */
  const matches = [];
  let lastEnd = 0;

  tags.forEach(({ start }, index) => {
    const end = start < lastEnd ? undefined : ends[index];
    const match = end ? matchElement(text, component, syntax, start, end) : undefined;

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
 * @param {TagComponent} component Component.
 * @returns {RegExpExecArray | undefined} Match.
 */
const matchAtStart = (text, component) => {
  const { name } = component.tag;
  const syntax = getTagSyntax(component);
  const lineEnd = text.indexOf('\n');
  // The name is on the first line of the opening tag, or close after it
  const nameRange = Math.max(name.length + 32, lineEnd === -1 ? text.length : lineEnd);

  // Most lines aren’t the start of an element, which the syntax doesn’t have to read to tell
  if (
    !syntax ||
    !syntax.startCharacters.includes(text[0]) ||
    !text.slice(0, nameRange).includes(name)
  ) {
    return undefined;
  }

  let length = 0;
  /** @type {number | undefined} */
  let end;

  while (end === undefined && length < text.length) {
    const breakIndex = text.indexOf('\n\n', Math.max(length * 2, 1000));

    length = breakIndex === -1 ? text.length : breakIndex;

    const { tokens, errorIndex } = findSyntaxTokens(text.slice(0, length), syntax);
    const [first] = tokens;

    // Read further only if the element may start here: its tag is here, or it’s cut off
    if (
      first ? first.start !== 0 || first.name !== name || first.kind === 'close' : errorIndex !== 0
    ) {
      return undefined;
    }

    [end] = findElementEnds(tokens.filter((token) => token.type === 'tag' && token.name === name));
  }

  return end ? matchElement(text, component, syntax, 0, end) : undefined;
};

/**
 * Create a regular expression that matches an element. One for a block has the `m` flag, which
 * tells it from an inline component, and only matches at the start of the text.
 * @param {TagComponent} component Component.
 * @returns {RegExp} Regular expression.
 */
const createTagPattern = (component) => {
  const { inline } = component.tag;

  return createMatcher(new RegExp('(?!)', inline ? '' : 'm'), (text) =>
    inline ? findTagMatches(text, component)[0] : matchAtStart(text, component),
  );
};

/**
 * Convert the definition of a component with the `tag` or `jsx` option to the shape of any other
 * field-based one, so the editor and the preview can handle it the same way. A tag that has been
 * read is written back in the variant it was in.
 * @param {JsxEditorComponentDefinition | TagEditorComponentDefinition} definition Definition passed
 * to the `CMS.registerEditorComponent()` API.
 * @returns {ResolvedEditorComponentDefinition & { tag: TagComponentOptions }} Resolved definition.
 */
export const resolveTagComponent = (definition) => {
  const tag = getTagOptions(definition);
  const resolved = { ...definition, tag };
  const pattern = createTagPattern(resolved);
  /**
   * What each source an element has been read from would be written as, as an element is written
   * again on each change in its field. It’s kept for each syntax, which can be registered again.
   * @type {WeakMap<TextEditorSyntax, Map<string, string | undefined>>}
   */
  const rewrittenSourcesBySyntax = new WeakMap();

  /**
   * Write an element with the given field values.
   * @param {Record<string, any>} props Field values.
   * @param {string} [variant] Variant of the tag they have been read from.
   * @returns {string} Source, or an empty string if the syntax can’t write it.
   */
  const write = (props, variant) => {
    const syntax = getTagSyntax(resolved);

    if (!syntax) {
      return '';
    }

    try {
      return toTagElement(props, resolved, syntax, variant);
    } catch (ex) {
      // An error here would stop the whole field from being updated
      reportSyntaxError(syntax, 'tags', ex);

      return '';
    }
  };

  /**
   * Write the source of an element as it would be written from its own values. The source can come
   * from a paste, so it has to be an instance of the component as a whole: anything else would be
   * read as empty values, or have text that isn’t part of them.
   * @param {string} source Source.
   * @returns {string | undefined} Output, or `undefined` if the source isn’t such an element.
   */
  const rewrite = (source) => {
    const syntax = getTagSyntax(resolved);

    if (!syntax || source.match(pattern)?.[0] !== source) {
      return undefined;
    }

    // The pattern has matched, so the element can be read
    const values = /** @type {Record<string, any>} */ (fromTagElement(source, resolved, syntax));

    return write(normalizeProps(values), readTag(source, syntax)?.variant);
  };

  return {
    ...resolved,
    pattern,
    /**
     * Get the field values. The whole element is captured as well, because the match itself can
     * have placeholders of the editor.
     * @param {RegExpMatchArray} match Match.
     * @returns {Record<string, any>} Values.
     */
    fromBlock: ([, source]) =>
      /** @type {Record<string, any>} */ (
        fromTagElement(source, resolved, /** @type {TextEditorSyntax} */ (getTagSyntax(resolved)))
      ),
    /**
     * Write a new element.
     * @param {Record<string, any>} props Field values.
     * @returns {string} Source.
     */
    toBlock: (props) => write(props),
    /**
     * Write an element that has been read, keeping what the author has written as far as the values
     * allow. They’re compared rather than the element marked as changed, so a source can’t stand
     * for anything but the values, e.g. when pasted.
     * @param {Record<string, any>} props Field values.
     * @param {string} source Source the element has been read from.
     * @returns {string} Source.
     */
    writeWithSource: (props, source) => {
      const syntax = getTagSyntax(resolved);
      // A syntax can be replaced by one without tags after a source has been remembered
      let rewritten;

      if (syntax) {
        const sources = rewrittenSourcesBySyntax.get(syntax) ?? new Map();

        rewrittenSourcesBySyntax.set(syntax, sources);
        rewritten = getOrCreateBounded(
          sources,
          source,
          () => rewrite(source),
          REWRITTEN_SOURCES_LIMIT,
        );
      }

      if (!syntax || rewritten === undefined) {
        return write(props);
      }

      const output = write(props, readTag(source, syntax)?.variant);

      // Keep the element as it was if the new values can’t be written
      return output ? restoreSource({ output, source, rewritten, syntax }) : source;
    },
  };
};
