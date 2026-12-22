/**
 * The shape of the `condition` field option, which the configuration checks and the runtime share.
 * See `condition.js` for how a condition is evaluated.
 */

import { isObject } from '@sveltia/utils/object';

import { COMPARISON_OPERATORS } from '$lib/services/common/view';

/**
 * @import { Field, FieldCondition, FieldConditionRule } from '$lib/types/public';
 */

/**
 * Keys of a rule that define how the target’s value is matched. `value` is a Static CMS-compatible
 * alias of `eq` and `in`.
 */
export const CONDITION_OPERATORS = [...COMPARISON_OPERATORS, 'pattern', 'value'];

/**
 * Check whether a rule of a condition is well formed.
 * @param {any} rule Rule.
 * @returns {string | null | undefined} Error message key, `null` if the rule isn’t an object, which
 * the JSON schema reports, or `undefined` if the rule is fine.
 */
const getRuleShapeError = (rule) => {
  if (Array.isArray(rule)) {
    return 'condition_nested';
  }

  if (!isObject(rule)) {
    return null;
  }

  const { all, any, field } = /** @type {Record<string, any>} */ (rule);

  if (all !== undefined || any !== undefined) {
    return 'condition_nested';
  }

  if (typeof field !== 'string' || !field) {
    return 'condition_no_field';
  }

  return CONDITION_OPERATORS.some((key) => /** @type {any} */ (rule)[key] !== undefined)
    ? undefined
    : 'condition_no_operator';
};

/**
 * Check whether a `condition` option is well formed.
 * @param {any} condition Option value.
 * @returns {{ strKey: string | null, field?: string } | undefined} Error message key and, for a
 * rule without an operator, its target field. The key is `null` for a mistake the JSON schema
 * reports on its own, such as a condition that is a string. `undefined` if the option is fine.
 */
export const getConditionShapeError = (condition) => {
  if (Array.isArray(condition)) {
    return { strKey: 'condition_list' };
  }

  if (!isObject(condition)) {
    return { strKey: null };
  }

  const { all, any } = /** @type {Record<string, any>} */ (condition);

  if (all !== undefined && any !== undefined) {
    return { strKey: 'condition_all_and_any' };
  }

  const list = all ?? any;

  if (list === undefined) {
    const strKey = getRuleShapeError(condition);

    return strKey
      ? { strKey, field: /** @type {Record<string, any>} */ (condition).field }
      : undefined;
  }

  if (
    ['field', ...CONDITION_OPERATORS].some(
      (key) => /** @type {any} */ (condition)[key] !== undefined,
    )
  ) {
    return { strKey: 'condition_mixed' };
  }

  if (!Array.isArray(list)) {
    return { strKey: null };
  }

  if (!list.length) {
    return { strKey: 'condition_empty_list' };
  }

  const rule = list.find((item) => getRuleShapeError(item) !== undefined);

  return rule === undefined
    ? undefined
    : { strKey: /** @type {string | null} */ (getRuleShapeError(rule)), field: rule?.field };
};

/**
 * Get the rules of a well-formed condition.
 * @param {FieldCondition} condition Condition.
 * @returns {{ rules: FieldConditionRule[], any: boolean }} Rules, and whether one of them is enough
 * rather than all of them being required.
 */
export const getConditionRules = (condition) => {
  const { all, any } = /** @type {Record<string, any>} */ (condition);

  return {
    rules: all ?? any ?? [condition],
    any: any !== undefined,
  };
};

/**
 * Check whether a field has a `condition` option of its own, well formed or not.
 * @param {Field | undefined} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const hasCondition = (fieldConfig) =>
  /** @type {{ condition?: unknown } | undefined} */ (fieldConfig)?.condition !== undefined;

/**
 * Cache of {@link hasAnyCondition} results. The configuration is stable once loaded.
 * @type {WeakMap<Field[], boolean>}
 */
const anyConditionCache = new WeakMap();

/**
 * Check whether any of the given fields, or any field nested in them, has a `condition` option, so
 * the callers don’t have to evaluate anything for the sites that don’t use the option.
 * @param {Field[] | undefined} fields Fields.
 * @returns {boolean} Result.
 */
export const hasAnyCondition = (fields) => {
  if (!fields) {
    return false;
  }

  const cached = anyConditionCache.get(fields);

  if (cached !== undefined) {
    return cached;
  }

  const result = fields.some((fieldConfig) => {
    // The configuration check runs before anything has ruled out an empty list entry
    const { field, fields: subFields, types } = /** @type {any} */ (fieldConfig ?? {});

    return (
      hasCondition(fieldConfig) ||
      hasAnyCondition(field ? [field] : undefined) ||
      hasAnyCondition(subFields) ||
      !!types?.some((/** @type {any} */ type) => hasAnyCondition(type?.fields))
    );
  });

  anyConditionCache.set(fields, result);

  return result;
};
