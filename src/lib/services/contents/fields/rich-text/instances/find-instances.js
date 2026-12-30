/**
 * Find all the instances of editor components in a Markdown value, telling which of them can’t be
 * changed because of where they are.
 */

import { isInlineComponentDef } from '$lib/services/contents/fields/rich-text/components/utils';
import {
  findBlockInstances,
  findInlineInstances,
} from '$lib/services/contents/fields/rich-text/instances/instances';
import { findLinkAndTagRanges } from '$lib/services/contents/fields/rich-text/instances/link-ranges';
import { findProtectedRanges } from '$lib/services/contents/fields/rich-text/instances/protected-ranges';
import { findRawLineRanges } from '$lib/services/contents/fields/rich-text/instances/raw-lines';
import { findTextRanges } from '$lib/services/contents/fields/rich-text/instances/text-ranges';
import { hasMathOption } from '$lib/services/contents/fields/rich-text/math';
import {
  isWithinRanges,
  maskRanges,
} from '$lib/services/contents/fields/rich-text/previews/syntax';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { Instance } from '$lib/services/contents/fields/rich-text/instances/instances';
 * @import { TextRange } from '$lib/services/contents/fields/rich-text/previews/syntax';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import { MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * Find all the instances of the given components in a Markdown value.
 * @param {string} value Value.
 * @param {ResolvedEditorComponentDefinition[]} defs Component definitions.
 * @param {object} context Context.
 * @param {MarkdownField | RichTextField} context.fieldConfig Configuration of the field.
 * @param {MarkdownField | RichTextField} context.rootFieldConfig Configuration of the field of the
 * entry the value is in.
 * @param {TextEditorSyntax | undefined} context.syntax Syntax of the field of the entry.
 * @param {(def: ResolvedEditorComponentDefinition) => void} context.onSkip Function called with the
 * definition of an instance that’s skipped because its `fromBlock` has thrown.
 * @returns {Instance[]} Instances in the order they appear.
 */
export const findInstances = (value, defs, { fieldConfig, rootFieldConfig, syntax, onSkip }) => {
  const { codeLineRanges, codeRanges, mathRanges, syntaxRanges, hasError, maskedValue } =
    findTextRanges(value, { syntax, hasMath: hasMathOption(fieldConfig, rootFieldConfig) });

  const linkAndTagRanges = findLinkAndTagRanges(value, codeRanges);
  const rawLineRanges = findRawLineRanges(maskRanges(maskedValue, syntaxRanges));

  // The editor doesn’t load a value with syntax that can’t be read, and what follows that can be
  // anything
  const protectedRanges = hasError
    ? [/** @type {TextRange} */ ([-1, value.length])]
    : findProtectedRanges(value, { codeRanges, codeLineRanges, syntax });

  /**
   * Check if the syntax at the given index is literal text.
   * @param {number} index Index.
   * @returns {boolean} Result.
   */
  const isLiteral = (index) =>
    [codeRanges, mathRanges, syntaxRanges].some((ranges) => isWithinRanges(index, ranges));

  /**
   * Check if an instance can’t be changed. It can also be the text of a link, like `[note]` in
   * `[note](/x)`, in which case it ends with the bracket the range of the link starts with.
   * @param {Instance} instance Instance.
   * @returns {boolean} Result.
   */
  const isProtected = ({ index, end }) =>
    isWithinRanges(index, protectedRanges) ||
    protectedRanges.some(([start]) => value[start] === ']' && end === start + 1);

  const blocks = findBlockInstances(
    value,
    defs.filter((def) => !isInlineComponentDef(def)),
    { isLiteral, onSkip },
  );

  const inlineInstances = findInlineInstances(value, defs.filter(isInlineComponentDef), {
    /**
     * Check if the syntax at the given index is literal text for an inline component.
     * @param {number} index Index.
     * @returns {boolean} Result.
     */
    isLiteral: (index) => isLiteral(index) || isWithinRanges(index, linkAndTagRanges),
    blocks,
    rawLineRanges,
    cuts: [...codeRanges, ...mathRanges, ...syntaxRanges, ...linkAndTagRanges],
  });

  return [...blocks, ...inlineInstances]
    .sort((a, b) => a.index - b.index)
    .map((instance) => ({
      ...instance,
      isProtected: isProtected(instance),
      ...(hasError ? { isUnreadable: true } : {}),
    }));
};
