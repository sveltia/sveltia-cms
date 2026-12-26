/**
 * The rules of the `condition` option of a field, as the configuration editor shows and edits them.
 * See `condition-targets.js` for the fields a rule can refer to.
 */

import { isObject } from '@sveltia/utils/object';

import {
  CHOICE_LIST_VALUE,
  CHOICE_OBJECT_VALUE,
  CHOICE_TEXT_VALUE,
  toLinesValue,
} from '$lib/services/config/editor/option-values';
import { CONDITION_OPERATORS } from '$lib/services/contents/fields/condition-shape';

/**
 * @typedef {'all' | 'any'} ConditionCombinator
 */

/**
 * A condition as the form shows it.
 * @typedef {object} ParsedCondition
 * @property {Record<string, any>[]} rules Rules, which are the objects in the configuration, so
 * they can be edited in place.
 * @property {ConditionCombinator} combinator Whether all the rules have to be met, or any of them.
 */

/**
 * What the form remembers about a rule, as the configuration can’t hold it.
 * @typedef {object} RuleDraft
 * @property {string} [operator] Operator chosen, which stays shown while the value is empty.
 * @property {boolean} [list] Whether the value of the `value` operator was a list.
 * @property {boolean} [text] Whether the value is being typed in a text input, which stays even if
 * what’s typed would suit another input.
 */

/**
 * Input of the value of a rule.
 * @typedef {{ type: 'lines' | 'boolean' | 'number' | 'text' } |
 * { type: 'choice', choices: string[] }} ValueInput
 */

/**
 * Operators whose value is a list.
 */
const LIST_OPERATORS = ['in', 'not_in'];
/**
 * Check whether a value is a string, number or boolean.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
const isScalar = (value) => ['string', 'number', 'boolean'].includes(typeof value);

/**
 * Check whether a list can be shown in the lines input, with numbers and booleans as strings.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
const canShowList = (value) =>
  Array.isArray(value) &&
  value.every(isScalar) &&
  toLinesValue(value.map((item) => String(item))) !== undefined;

/**
 * Check whether the value of an operator can be shown.
 * @param {string} operator Operator.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
const canShowValue = (operator, value) => {
  if (LIST_OPERATORS.includes(operator)) {
    return canShowList(value);
  }

  if (operator === 'empty') {
    return typeof value === 'boolean';
  }

  return isScalar(value) || (operator === 'value' && canShowList(value));
};

/**
 * Get the operator keys a rule has.
 * @param {Record<string, any>} rule Rule.
 * @returns {string[]} Keys.
 */
const getOperatorKeys = (rule) => CONDITION_OPERATORS.filter((key) => rule[key] !== undefined);

/**
 * Check whether a rule can be shown in the form. It can be incomplete, without a field name or an
 * operator.
 * @param {unknown} rule Rule.
 * @returns {boolean} Result.
 */
const canShowRule = (rule) => {
  if (!isObject(rule)) {
    return false;
  }

  const object = /** @type {Record<string, any>} */ (rule);
  const operators = getOperatorKeys(object);

  return (
    typeof object.field === 'string' &&
    Object.keys(object).every((key) => key === 'field' || CONDITION_OPERATORS.includes(key)) &&
    operators.length <= 1 &&
    operators.every((operator) => canShowValue(operator, object[operator]))
  );
};

/**
 * Get the rules of a condition as the form shows them.
 * @param {unknown} condition Value of the `condition` option.
 * @returns {ParsedCondition | undefined} Rules, or `undefined` if the form can’t show the condition
 * without losing something.
 */
export const parseCondition = (condition) => {
  if (condition === undefined) {
    return { rules: [], combinator: 'all' };
  }

  if (!isObject(condition)) {
    return undefined;
  }

  const object = /** @type {Record<string, any>} */ (condition);
  const combinator = 'any' in object ? 'any' : 'all';

  if (!('all' in object || 'any' in object)) {
    return canShowRule(object) ? { rules: [object], combinator } : undefined;
  }

  const rules = object[combinator];

  return Object.keys(object).length === 1 &&
    Array.isArray(rules) &&
    rules.length &&
    rules.every(canShowRule)
    ? { rules, combinator }
    : undefined;
};

/**
 * Add an empty rule to the condition of a field. A second rule puts the first one under `all`.
 * @param {Record<string, any>} field Field, a deep state, whose condition can be shown.
 */
export const addRule = (field) => {
  const { condition } = field;
  const rule = { field: '' };

  if (condition === undefined) {
    field.condition = rule;
  } else if (condition.all ?? condition.any) {
    (condition.all ?? condition.any).push(rule);
  } else {
    field.condition = { all: [condition, rule] };
  }
};

/**
 * Delete a rule of the condition of a field. A single rule left is no longer in a list, and the
 * `condition` option is removed along with the last rule.
 * @param {Record<string, any>} field Field, a deep state, whose condition can be shown.
 * @param {number} index Index of the rule.
 */
export const deleteRule = (field, index) => {
  const { rules } = /** @type {ParsedCondition} */ (parseCondition(field.condition));

  if (rules.length === 1) {
    delete field.condition;
  } else if (rules.length === 2) {
    field.condition = rules[1 - index];
  } else {
    rules.splice(index, 1);
  }
};

/**
 * Change how the rules of a condition are combined.
 * @param {Record<string, any>} field Field, a deep state, with more than one rule.
 * @param {ConditionCombinator} combinator `all` or `any`.
 */
export const setCombinator = (field, combinator) => {
  const { rules, combinator: current } = /** @type {ParsedCondition} */ (
    parseCondition(field.condition)
  );

  if (combinator !== current) {
    field.condition = { [combinator]: rules };
  }
};

/**
 * Get the operator a rule shows.
 * @param {Record<string, any>} rule Rule.
 * @param {RuleDraft} [draft] What the form remembers about the rule.
 * @returns {string | undefined} Operator, or `undefined` if there is none yet.
 */
export const getRuleOperator = (rule, draft) => getOperatorKeys(rule)[0] ?? draft?.operator;

/**
 * Get the operators offered for a rule. `value`, the Static CMS-compatible alias of `eq` and `in`,
 * is only offered for a rule that already uses it.
 * @param {string | undefined} operator Operator the rule shows.
 * @returns {string[]} Operators.
 */
export const getOperatorOptions = (operator) =>
  operator === 'value' ? CONDITION_OPERATORS : CONDITION_OPERATORS.filter((key) => key !== 'value');

/**
 * Check whether the value of an operator is a list.
 * @param {Record<string, any>} rule Rule.
 * @param {string} operator Operator.
 * @param {RuleDraft} [draft] What the form remembers about the rule.
 * @returns {boolean} Result.
 */
const isListValue = (rule, operator, draft) =>
  LIST_OPERATORS.includes(operator) ||
  (operator === 'value' && (rule.value === undefined ? !!draft?.list : Array.isArray(rule.value)));

/**
 * Set the value of a rule, or remove it, while the operator stays shown.
 * @param {Record<string, any>} rule Rule, a deep state.
 * @param {string} operator Operator.
 * @param {unknown} value Value, or `undefined` to remove it.
 * @param {RuleDraft} [draft] What the form remembers about the rule.
 * @returns {RuleDraft} What the form has to remember about the rule.
 */
export const setRuleValue = (rule, operator, value, draft) => {
  const list = isListValue(rule, operator, draft);

  if (value === undefined) {
    delete rule[operator];
  } else {
    rule[operator] = value;
  }

  return { ...draft, operator, list };
};

/**
 * Change the operator of a rule, keeping the value if the new input can show it: a single value
 * stays one, and a list stays a list. The flag of the `empty` operator isn’t a value to compare
 * with, so it’s not kept, and choosing the operator sets it.
 * @param {Record<string, any>} rule Rule, a deep state.
 * @param {string} operator New operator.
 * @param {RuleDraft} [draft] What the form remembers about the rule.
 * @returns {RuleDraft} What the form has to remember about the rule.
 */
export const setRuleOperator = (rule, operator, draft) => {
  const oldOperator = getRuleOperator(rule, draft);

  if (operator === oldOperator) {
    return { ...draft, operator };
  }

  const oldValue = oldOperator ? rule[oldOperator] : undefined;
  const wasList = !!oldOperator && isListValue(rule, oldOperator, draft);
  const list = LIST_OPERATORS.includes(operator);
  /** @type {unknown} */
  let value;

  if (oldOperator) {
    delete rule[oldOperator];
  }

  if (operator === 'empty') {
    value = true;
  } else if (oldOperator !== 'empty' && oldValue !== undefined && list === wasList) {
    value = operator === 'pattern' ? String(oldValue) : oldValue;
  }

  if (value !== undefined) {
    rule[operator] = value;
  }

  return { operator, list };
};

/**
 * Get the choices of a Select field, if the value of a rule can be chosen from them.
 * @param {Record<string, any>} target Field.
 * @returns {string[] | undefined} Option values, or `undefined` if one of them isn’t a string.
 */
const getSelectChoices = ({ widget, options }) => {
  if (widget !== 'select' || !Array.isArray(options)) {
    return undefined;
  }

  const values = options.map((option) => (isObject(option) ? option.value : option));

  if (!values.every((value) => typeof value === 'string')) {
    return undefined;
  }

  // The list uses these for its own choices
  const reserved = ['', CHOICE_OBJECT_VALUE, CHOICE_TEXT_VALUE, CHOICE_LIST_VALUE];
  const choices = [...new Set(values)].filter((value) => !reserved.includes(value));

  return choices.length ? choices : undefined;
};

/**
 * Get the input of the value of a rule, which depends on the operator and the target field.
 * @param {Record<string, any>} rule Rule.
 * @param {string} operator Operator the rule shows.
 * @param {Record<string, any> | undefined} target Target field, if known.
 * @param {RuleDraft} [draft] What the form remembers about the rule.
 * @returns {ValueInput} Input.
 */
export const getValueInput = (rule, operator, target, draft) => {
  const value = rule[operator];

  if (isListValue(rule, operator, draft)) {
    return { type: 'lines' };
  }

  if (operator === 'empty') {
    return { type: 'boolean' };
  }

  if (operator === 'pattern' || draft?.text || !target) {
    return { type: 'text' };
  }

  if (target.widget === 'boolean' && (value === undefined || typeof value === 'boolean')) {
    return { type: 'boolean' };
  }

  if (
    target.widget === 'number' &&
    // The number input can’t show the exponential notation
    (value === undefined || (Number.isFinite(value) && !String(value).includes('e')))
  ) {
    return { type: 'number' };
  }

  const choices = getSelectChoices(target);

  if (choices && (value === undefined || (typeof value === 'string' && value !== ''))) {
    return { type: 'choice', choices };
  }

  return { type: 'text' };
};
