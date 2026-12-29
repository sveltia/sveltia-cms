/**
 * Rewrite the instances of custom editor components in a Markdown value with the current output of
 * their `toBlock`, leaving the rest of the value as it is, byte for byte. An instance is found the
 * way the rich text editor imports it, and is left alone unless its rewrite is known to be safe.
 */

import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { createContentConverter } from '$lib/services/contents/fields/list/converter';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import { isCustomComponentId } from '$lib/services/contents/fields/rich-text/components/definitions';
import { getPropsFromMatch } from '$lib/services/contents/fields/rich-text/components/props';
import { normalizeProps } from '$lib/services/contents/fields/rich-text/components/utils';
import { findInstances } from '$lib/services/contents/fields/rich-text/instances/find-instances';
import { losesValues } from '$lib/services/contents/fields/rich-text/instances/lost-values';
import { applyRewrites } from '$lib/services/contents/fields/rich-text/instances/placement';
import {
  findDroppedWords,
  placeOutput,
  writeValues,
} from '$lib/services/contents/fields/rich-text/instances/write';
import {
  getAvailableComponentDefs,
  resolveAllowNestedComponents,
} from '$lib/services/contents/fields/rich-text/options';
import { getFieldSyntax } from '$lib/services/contents/fields/rich-text/syntax';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { Instance } from '$lib/services/contents/fields/rich-text/instances/instances';
 * @import { Rewrite } from '$lib/services/contents/fields/rich-text/instances/placement';
 * @import { EntryDraft, ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import { Field, FieldKeyPath, MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * @typedef {object} RewriteContext
 * @property {MarkdownField | RichTextField} fieldConfig Configuration of the field.
 * @property {MarkdownField | RichTextField} rootFieldConfig Configuration of the field of the entry
 * the value is in, which the components within another one follow.
 * @property {TextEditorSyntax | undefined} syntax Syntax of the field of the entry.
 * @property {string[]} parentComponentNames IDs of the components the value is within.
 * @property {(def: ResolvedEditorComponentDefinition) => void} onSkip Function called with the
 * definition of an instance that’s left as it is because it can’t be rewritten safely.
 * @property {(def: ResolvedEditorComponentDefinition, words: string[]) => void} onDrop Function
 * called with the definition of a rewritten instance and the words that are gone from it, because
 * its `fromBlock` doesn’t read them.
 */

/**
 * Check if a field holds Markdown.
 * @param {Field} field Field configuration.
 * @returns {boolean} Result.
 */
const isMarkdownField = (field) =>
  RICH_TEXT_FIELD_TYPES.includes(field.widget ?? 'string') &&
  getValueFormat(/** @type {MarkdownField | RichTextField} */ (field)) === 'markdown';

/**
 * Write an instance with the given field values, after rewriting the components nested in them. See
 * {@link writeValues}.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @param {Record<string, any>} props Field values.
 * @param {RegExpMatchArray} match Match the values are read from.
 * @param {RewriteContext} context Context of the value the instance is in.
 * @returns {unknown} Output of `toBlock`, which should be a string.
 */
const writeInstance = (def, props, match, context) => {
  const { fields = [], id } = def;

  const nestedContext = {
    ...context,
    parentComponentNames: [...context.parentComponentNames, id],
  };

  const rewriteNestedValues = createContentConverter({
    matches: isMarkdownField,
    /**
     * Rewrite the components in a Markdown value.
     * @param {any} value Value.
     * @param {Field} field Field configuration.
     * @returns {any} New value.
     */
    before: (value, field) =>
      typeof value === 'string'
        ? // eslint-disable-next-line no-use-before-define
          rewriteValue(value, {
            ...nestedContext,
            fieldConfig: /** @type {MarkdownField | RichTextField} */ (field),
          })
        : value,
  });

  return writeValues(def, props, match, (values) => rewriteNestedValues(values, fields));
};

/**
 * Get the new text of an instance. One that can’t be rewritten safely is reported.
 * @param {Instance} instance Instance.
 * @param {string} value Value the instance is in.
 * @param {RewriteContext} context Context. Its `onDrop` is called even if the new text isn’t put in
 * place in the end.
 * @returns {string | undefined} New text, or `undefined` if the instance is left as it is.
 */
const rewriteInstance = (instance, value, context) => {
  const { def, match, index, end } = instance;
  const original = value.slice(index, end);

  try {
    const props = getPropsFromMatch(def, match);
    const output = props ? writeInstance(def, props, match, context) : undefined;

    if (typeof output === 'string') {
      const result = placeOutput({
        value,
        instance,
        output,
        /**
         * Write what is read back from the new text.
         * @param {Record<string, any>} outputProps Values.
         * @param {RegExpMatchArray} outputMatch Match.
         * @returns {unknown} Output of `toBlock`.
         */
        rewrite: (outputProps, outputMatch) =>
          writeInstance(def, outputProps, outputMatch, {
            ...context,
            /**
             * The nested instances have been reported on the first pass.
             */
            onSkip: () => {},
          }),
      });

      if (result === 'unchanged') {
        return undefined;
      }

      if (
        result &&
        // Nothing the instance has can be gone
        !losesValues(
          normalizeProps(/** @type {Record<string, any>} */ (props)),
          normalizeProps(result.props),
        )
      ) {
        const words = findDroppedWords(
          def,
          match,
          original,
          result.core,
          normalizeProps(/** @type {Record<string, any>} */ (props)),
        );

        if (words.length) {
          context.onDrop(def, words);
        }

        return result.core;
      }
    }
  } catch {
    // `toBlock` is developer code
  }

  context.onSkip(def);

  return undefined;
};

/**
 * Rewrite the instances of the custom components in a Markdown value.
 * @param {string} value Value.
 * @param {RewriteContext} context Context.
 * @returns {string} New value, or the given one if nothing has changed.
 */
const rewriteValue = (value, context) => {
  const { fieldConfig, rootFieldConfig, syntax, parentComponentNames } = context;

  const defs = getAvailableComponentDefs({
    fieldConfig,
    format: 'markdown',
    syntax,
    allowNestedComponents: resolveAllowNestedComponents(rootFieldConfig),
    inEditorComponent: !!parentComponentNames.length,
    parentComponentNames,
  });

  if (!defs.some(({ id }) => isCustomComponentId(id))) {
    return value;
  }

  // The file is written with LF line endings either way
  const original = value.replaceAll('\r\n', '\n');
  const instances = findInstances(original, defs, context);
  /** @type {Rewrite[]} */
  const rewrites = [];
  /**
   * Arguments of the `onDrop` calls for each instance, including those within it, which are only
   * made once the new text is in place.
   * @type {Map<number, Parameters<RewriteContext['onDrop']>[]>}
   */
  const drops = new Map();

  instances.forEach((instance, index) => {
    /** @type {Parameters<RewriteContext['onDrop']>[]} */
    const instanceDrops = [];

    drops.set(index, instanceDrops);

    const core = isCustomComponentId(instance.def.id)
      ? rewriteInstance(instance, original, {
          ...context,
          /**
           * Remember what’s dropped.
           * @param {Parameters<RewriteContext['onDrop']>} args Arguments.
           */
          onDrop: (...args) => {
            instanceDrops.push(args);
          },
        })
      : undefined;

    if (core !== undefined) {
      rewrites.push([index, core]);
    }
  });

  /**
   * Report an instance that would be read differently.
   * @param {number} index Index of the instance.
   */
  const onSkip = (index) => {
    drops.delete(index);
    context.onSkip(instances[index].def);
  };

  const { text } = applyRewrites({ text: original, instances }, rewrites, {
    hasHTMLBlocks: syntax?.name !== mdxEditorSyntax.name,
    /**
     * Find the instances in a new text. They have been reported for the original value.
     * @param {string} newText Text.
     * @returns {Instance[]} Instances.
     */
    find: (newText) =>
      findInstances(newText, defs, {
        ...context,
        /**
         * Report nothing.
         */
        onSkip: () => {},
      }),
    onSkip,
  });

  rewrites.forEach(([index]) => {
    drops.get(index)?.forEach((args) => {
      context.onDrop(...args);
    });
  });

  return text === original ? value : text;
};

/**
 * Rewrite the instances of the custom editor components in the value of a Markdown/RichText field
 * with the current output of their `toBlock`.
 * @param {string} value Value.
 * @param {object} args Arguments.
 * @param {MarkdownField | RichTextField} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {EntryDraft} args.draft Entry draft, or a synthetic one, the syntax of the field is read
 * from.
 * @param {RewriteContext['onSkip']} [args.onSkip] Function called with the definition of an
 * instance that’s left as it is because it can’t be rewritten safely.
 * @param {RewriteContext['onDrop']} [args.onDrop] Function called with the definition of a
 * rewritten instance and the words that are gone from it, because its `fromBlock` doesn’t read
 * them.
 * @returns {string} New value, or the given one if nothing has changed.
 */
export const rewriteComponents = (
  value,
  { fieldConfig, keyPath, draft, onSkip = () => {}, onDrop = () => {} },
) => {
  if (getValueFormat(fieldConfig) !== 'markdown') {
    return value;
  }

  return rewriteValue(value, {
    fieldConfig,
    rootFieldConfig: fieldConfig,
    syntax: getFieldSyntax({ fieldConfig, keyPath, draft }),
    parentComponentNames: [],
    onSkip,
    onDrop,
  });
};
