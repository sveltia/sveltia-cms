/**
 * Rewrite the instances of custom editor components in a Markdown value with the current output of
 * their `toBlock`, leaving the rest of the value as it is, byte for byte. An instance is found the
 * way the rich text editor imports it, and is left alone unless its rewrite is known to be safe.
 */

import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { createContentConverter } from '$lib/services/contents/fields/list/converter';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import { isCustomComponentId } from '$lib/services/contents/fields/rich-text/components/definitions';
import { findInstances } from '$lib/services/contents/fields/rich-text/components/find-instances';
import {
  isWithinTable,
  matchBlockInstance,
} from '$lib/services/contents/fields/rich-text/components/instances';
import { findMatches } from '$lib/services/contents/fields/rich-text/components/matches';
import { applyRewrites } from '$lib/services/contents/fields/rich-text/components/placement';
import {
  getPropsFromMatch,
  writeComponent,
} from '$lib/services/contents/fields/rich-text/components/props';
import { breaksInlineSyntax } from '$lib/services/contents/fields/rich-text/components/surroundings';
import {
  isInlineComponentDef,
  normalizeProps,
} from '$lib/services/contents/fields/rich-text/components/utils';
import { reconcileComponentValues } from '$lib/services/contents/fields/rich-text/components/values';
import {
  getAvailableComponentDefs,
  resolveAllowNestedComponents,
} from '$lib/services/contents/fields/rich-text/options';
import { getFieldSyntax } from '$lib/services/contents/fields/rich-text/syntax';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';
import { losesValues } from '$lib/services/utils/lost-keys';
import { flattenKeys, isPlainObject } from '$lib/services/utils/object';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { Instance } from '$lib/services/contents/fields/rich-text/components/instances';
 * @import { Rewrite } from '$lib/services/contents/fields/rich-text/components/placement';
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
 * Get the words in the given text, in lower case.
 * @param {string} text Text.
 * @returns {string[]} Unique words.
 */
const getWords = (text) => [...new Set(text.toLowerCase().match(/[\p{L}\p{M}\p{N}_]+/gu))];

/**
 * Find the words of an instance that are gone from its new text. Those in the field values have
 * been read, and those in the pattern are part of the syntax, so changing them isn’t a loss, unless
 * they’re captured, like an optional flag `fromBlock` ignores.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @param {RegExpMatchArray} match Match the values are read from.
 * @param {string} original Current text.
 * @param {string} core New text.
 * @param {Record<string, any>} props Field values.
 * @returns {string[]} Words.
 */
const findDroppedWords = ({ pattern }, match, original, core, props) => {
  const kept = new Set(getWords([core, ...Object.values(flattenKeys(props))].join(' ')));
  // Without the group names, and the escapes like `\s` and `\b`
  const syntax = new Set(getWords(pattern.source.replace(/\(\?<\w+>|\\[a-z]/gi, ' ')));

  const captured = new Set(
    // A group around the whole instance has the syntax as well
    getWords(
      match
        .slice(1)
        .filter((text) => text?.trim() !== original.trim())
        .join(' '),
    ),
  );

  return getWords(original).filter(
    (word) => !kept.has(word) && (captured.has(word) || !syntax.has(word)),
  );
};

/**
 * Match the whole of the given output as one instance of a component.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @param {string} core Output without newlines at its end.
 * @param {string} trailing Newlines following it.
 * @returns {RegExpMatchArray | undefined} Match, or `undefined` if the output isn’t one instance.
 */
const matchOutput = (def, core, trailing) => {
  if (isInlineComponentDef(def)) {
    const matches = core.includes('\n') ? [] : [...findMatches(core, def)];

    return matches.length === 1 && matches[0][0] === core ? matches[0] : undefined;
  }

  const found = matchBlockInstance(`${core}${trailing}`, def);

  return found?.core === core ? found.match : undefined;
};

/**
 * Check if a field holds Markdown.
 * @param {Field} field Field configuration.
 * @returns {boolean} Result.
 */
const isMarkdownField = (field) =>
  RICH_TEXT_FIELD_TYPES.includes(field.widget ?? 'string') &&
  getValueFormat(/** @type {MarkdownField | RichTextField} */ (field)) === 'markdown';

/**
 * Count the occurrences of the word `undefined`, which a template literal in `toBlock` writes for a
 * missing value.
 * @param {string} text Text.
 * @returns {number} Count.
 */
const countUndefined = (text) => (text.match(/\bundefined\b/g) ?? []).length;

/**
 * Convert a value read by `fromBlock` where `toBlock` would misread it: a string in a Boolean
 * field, like `false`. Any other value is kept as it is, like in the editor as long as the
 * component hasn’t been edited.
 * @param {any} value Value.
 * @param {any} reconciled The value as converted to the type of the field by the editor.
 * @param {boolean} fillMissing Whether to replace `undefined` with the converted value, e.g. an
 * empty string.
 * @returns {any} Converted value.
 */
const convertValue = (value, reconciled, fillMissing) => {
  if (value === undefined) {
    return fillMissing ? reconciled : value;
  }

  if (typeof value === 'string') {
    return typeof reconciled === 'boolean' ? reconciled : value;
  }

  if (Array.isArray(value)) {
    return value.map((item, index) => convertValue(item, reconciled?.[index], fillMissing));
  }

  return isPlainObject(value)
    ? Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          convertValue(item, reconciled?.[key], fillMissing),
        ]),
      )
    : value;
};

/**
 * Write an instance with the given field values, after rewriting the components nested in them. If
 * the output has `undefined` for a missing value, it’s written again with the missing values filled
 * in as in the editor.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @param {Record<string, any>} props Field values.
 * @param {RegExpMatchArray} match Match the values are read from.
 * @param {RewriteContext} context Context of the value the instance is in.
 * @returns {unknown} Output of `toBlock`, which should be a string.
 */
const writeInstance = (def, props, match, context) => {
  const { fields = [], id } = def;

  const reconciled = reconcileComponentValues({
    // The component name is added to the object
    values: { ...props },
    fields,
    componentName: id,
    // The fields of a component aren’t localized
    locale: '_default',
    defaultLocale: '_default',
  });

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

  /**
   * Write the instance.
   * @param {boolean} fillMissing Whether to fill in the missing values.
   * @returns {unknown} Output of `toBlock`.
   */
  const write = (fillMissing) =>
    writeComponent(
      def,
      rewriteNestedValues(convertValue(props, reconciled, fillMissing), fields),
      match[1],
    );

  const output = write(false);

  // If the original text has the word as well, there’s no telling where the one in the output comes
  // from
  return typeof output === 'string' && countUndefined(output) && !countUndefined(match[0])
    ? write(true)
    : output;
};

/**
 * Check if the new text of an instance has something that would break it where it is.
 * @param {string} value Value the instance is in.
 * @param {Instance} instance Instance.
 * @param {string} core New text.
 * @returns {boolean} Result.
 */
const isBroken = (value, { def, index, end, isProtected = false }, core) => {
  const original = value.slice(index, end);

  return (
    isProtected ||
    // A value `toBlock` expects but `fromBlock` hasn’t given
    countUndefined(core) > countUndefined(original) ||
    breaksInlineSyntax(value, { index, end }, core) ||
    // A pipe is escaped in a table, so it’s neither read nor written as it is
    (isInlineComponentDef(def) && `${original}${core}`.includes('|') && isWithinTable(value, index))
  );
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
  const { def, match, index, end, trailing } = instance;
  const original = value.slice(index, end);
  // A pattern can take the whitespace around an instance, which is kept rather than replaced
  const leading = original.slice(0, original.length - original.trimStart().length);
  const spacing = original.slice(original.trimEnd().length);
  // `toBlock` doesn’t know the indentation of a block component, e.g. one within a list item
  const isIndentedBlock = /[ \t]$/.test(leading) && !isInlineComponentDef(def);
  /**
   * Put the output in place of the instance, within the same whitespace.
   * @param {string} output Output of `toBlock`.
   * @returns {string} New text.
   */
  const format = (output) => `${leading}${output.trim()}${spacing}`;

  try {
    const props = getPropsFromMatch(def, match);
    const output = props ? writeInstance(def, props, match, context) : undefined;

    if (typeof output === 'string') {
      const core = format(output);

      if (core === original) {
        return undefined;
      }

      const outputMatch =
        isIndentedBlock || isBroken(value, instance, core)
          ? undefined
          : matchOutput(def, core, trailing);

      const outputProps = outputMatch && getPropsFromMatch(def, outputMatch);

      if (outputMatch && outputProps) {
        // The same output has to come out of the output, which rules out e.g. a random ID, and
        // nothing the instance has can be gone
        const secondOutput = writeInstance(def, outputProps, outputMatch, {
          ...context,
          /**
           * The nested instances have been reported on the first pass.
           */
          onSkip: () => {},
        });

        if (
          typeof secondOutput === 'string' &&
          format(secondOutput) === core &&
          !losesValues(
            normalizeProps(/** @type {Record<string, any>} */ (props)),
            normalizeProps(outputProps),
          )
        ) {
          const words = findDroppedWords(def, match, original, core, normalizeProps(props));

          if (words.length) {
            context.onDrop(def, words);
          }

          return core;
        }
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
