/**
 * Write the instance of an editor component with new field values, and check that the output can
 * take its place. Shared by Re-save All and the updating of references to renamed or deleted
 * entries.
 */

import { isWithinTable } from '$lib/services/contents/fields/rich-text/components/lines';
import { findMatches } from '$lib/services/contents/fields/rich-text/components/matches';
import {
  getPropsFromMatch,
  writeComponent,
} from '$lib/services/contents/fields/rich-text/components/props';
import { isInlineComponentDef } from '$lib/services/contents/fields/rich-text/components/utils';
import { reconcileComponentValues } from '$lib/services/contents/fields/rich-text/components/values';
import { matchBlockInstance } from '$lib/services/contents/fields/rich-text/instances/instances';
import { breaksInlineSyntax } from '$lib/services/contents/fields/rich-text/instances/surroundings';
import { flattenKeys, isPlainObject } from '$lib/services/utils/object';

/**
 * @import { Instance } from '$lib/services/contents/fields/rich-text/instances/instances';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 */

/**
 * Get the words in the given text, in lower case.
 * @param {string} text Text.
 * @returns {string[]} Unique words.
 */
export const getWords = (text) => [...new Set(text.toLowerCase().match(/[\p{L}\p{M}\p{N}_]+/gu))];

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
export const findDroppedWords = ({ pattern }, match, original, core, props) => {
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
export const matchOutput = (def, core, trailing) => {
  if (isInlineComponentDef(def)) {
    const matches = core.includes('\n') ? [] : [...findMatches(core, def)];

    return matches.length === 1 && matches[0][0] === core ? matches[0] : undefined;
  }

  const found = matchBlockInstance(`${core}${trailing}`, def);

  return found?.core === core ? found.match : undefined;
};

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
 * Check if the new text of an instance has something that would break it where it is.
 * @param {string} value Value the instance is in.
 * @param {Instance} instance Instance.
 * @param {string} core New text.
 * @returns {boolean} Result.
 */
export const isBroken = (value, { def, index, end, isProtected = false }, core) => {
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
 * Write an instance with the given field values. If the output has `undefined` for a missing value,
 * it’s written again with the missing values filled in as in the editor.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @param {Record<string, any>} props Field values.
 * @param {RegExpMatchArray} match Match the values are read from.
 * @param {(values: any) => any} [transform] Function to change the values before they’re written,
 * e.g. to rewrite the components nested in them.
 * @returns {unknown} Output of `toBlock`, which should be a string.
 */
export const writeValues = (def, props, match, transform = (values) => values) => {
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

  /**
   * Write the instance.
   * @param {boolean} fillMissing Whether to fill in the missing values.
   * @returns {unknown} Output of `toBlock`.
   */
  const write = (fillMissing) =>
    writeComponent(def, transform(convertValue(props, reconciled, fillMissing)), match[1]);

  const output = write(false);

  // If the original text has the word as well, there’s no telling where the one in the output comes
  // from
  return typeof output === 'string' && countUndefined(output) && !countUndefined(match[0])
    ? write(true)
    : output;
};

/**
 * Put the output of `toBlock` in place of an instance, within the same whitespace, and check that
 * it can take its place: it has to be read as exactly one instance of the component, nothing around
 * it can be read differently, and writing what is read back has to give the same output, which
 * rules out e.g. a random ID.
 * @param {object} args Arguments.
 * @param {string} args.value Value the instance is in.
 * @param {Instance} args.instance Instance.
 * @param {string} args.output Output of `toBlock`.
 * @param {(props: Record<string, any>, match: RegExpMatchArray) => unknown} args.rewrite Function
 * to write what is read back from the new text.
 * @returns {{ core: string, props: Record<string, any> } | 'unchanged' | undefined} New text with
 * the values read from it, `'unchanged'` if it’s the current text, or `undefined` if it can’t take
 * the place of the instance.
 */
export const placeOutput = ({ value, instance, output, rewrite }) => {
  const { def, index, end, trailing } = instance;
  const original = value.slice(index, end);
  // A pattern can take the whitespace around an instance, which is kept rather than replaced
  const leading = original.slice(0, original.length - original.trimStart().length);
  const spacing = original.slice(original.trimEnd().length);
  // `toBlock` doesn’t know the indentation of a block component, e.g. one within a list item
  const isIndentedBlock = /[ \t]$/.test(leading) && !isInlineComponentDef(def);
  /**
   * Put the output in place of the instance, within the same whitespace.
   * @param {string} text Output of `toBlock`.
   * @returns {string} New text.
   */
  const format = (text) => `${leading}${text.trim()}${spacing}`;
  const core = format(output);

  if (core === original) {
    return 'unchanged';
  }

  const outputMatch =
    isIndentedBlock || isBroken(value, instance, core)
      ? undefined
      : matchOutput(def, core, trailing);

  const props = outputMatch && getPropsFromMatch(def, outputMatch);

  if (!outputMatch || !props) {
    return undefined;
  }

  const secondOutput = rewrite(props, outputMatch);

  return typeof secondOutput === 'string' && format(secondOutput) === core
    ? { core, props }
    : undefined;
};
