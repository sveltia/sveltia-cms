/**
 * Evaluation of the `condition` field option, which shows a field only when other fields have given
 * values. A field is hidden if its own condition isn’t met or if any field holding it is hidden. A
 * hidden field counts as having no value when another condition reads it.
 *
 * The name a rule refers to is looked up among the field’s siblings, then in each enclosing level
 * out to the top-level fields, and the rest of the dot-separated path is resolved down from there.
 * Anything that can’t be resolved, including a circular reference, leaves the field shown, as the
 * values of hidden fields aren’t saved.
 * @see https://sveltiacms.app/docs/conditional-fields
 */

import { cmsConfig } from '$lib/services/config';
import {
  matchesConditions,
  prepareConditions,
  usesCurrentTime,
} from '$lib/services/contents/collection/view/conditions';
import { isFieldRequired } from '$lib/services/contents/entry/fields';
import { getParentKeyPath } from '$lib/services/contents/entry/key-paths';
import {
  getConditionRules,
  getConditionShapeError,
  hasAnyCondition,
} from '$lib/services/contents/fields/condition-shape';
import {
  getDateTimeSubFields,
  getTimeZoneKeyPath,
  isExpandedDateTimeField,
} from '$lib/services/contents/fields/date-time/properties';
import { resolveDateTimeFieldConfig } from '$lib/services/contents/fields/date-time/zoned';
import { isInternalPropKey } from '$lib/services/contents/fields/internal-props';
import { getFlatSubFields } from '$lib/services/contents/fields/list/subfields';
import { isPlainObject } from '$lib/services/utils/object';

/**
 * @import { FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 * @import { DateTimeField, Field, FieldConditionRule, FieldKeyPath } from '$lib/types/public';
 */

/**
 * A level of fields a name can be looked up in.
 * @typedef {object} Scope
 * @property {Field[]} fields Fields.
 * @property {string} prefix Key path of the object or list item holding them, or an empty string
 * for the top-level fields.
 * @property {boolean} [single] Whether the only field is the single `field` of a List field, which
 * takes the key path of the list item itself.
 */

/**
 * A field found along a key path.
 * @typedef {object} FieldNode
 * @property {Field} field Field configuration.
 * @property {FieldKeyPath} keyPath Key path of the field.
 * @property {Scope[]} scopes Levels a name is looked up in, from the outermost one to the field’s
 * own.
 */

/**
 * Function returning the values of a locale. It’s given the key path to be read, so a reactive
 * caller can depend on the values under it only.
 * @typedef {(keyPath: FieldKeyPath) => FlattenedEntryContent} ValueReader
 */

/**
 * What a condition is evaluated against.
 * @typedef {object} ConditionContext
 * @property {Field[]} fields Top-level fields of the entry.
 * @property {ValueReader} read Read the values of the locale.
 * @property {{ isShared: (keyPath: FieldKeyPath) => boolean, read: ValueReader }} [shared] For a
 * locale other than the default, the values of the fields that aren’t localized, which are read
 * from the default locale.
 * @property {InternalLocaleCode} [locale] Locale, which a DateTime value may be written in.
 * @property {{ keyPaths: Set<FieldKeyPath>, cycle: boolean }} [checking] Key paths of the fields
 * being checked, to detect a cycle, and whether one has been met.
 * @property {Map<FieldKeyPath, boolean>} [cache] Results per field, which can only be given while
 * the values don’t change.
 * @property {{ usesCurrentTime?: boolean }} [flags] Object to be told that a result depends on the
 * current time, so it can change while the values don’t.
 */

/**
 * Prepared rules, kept as long as they don’t depend on the current time.
 * @type {WeakMap<FieldConditionRule, { locale: InternalLocaleCode | undefined,
 * dateFieldConfig: DateTimeField | undefined, prepared:
 * ReturnType<typeof prepareConditions>[] }>}
 */
const preparedRuleCache = new WeakMap();

/**
 * Get the key path of a field in the given level.
 * @param {Scope} scope Level.
 * @param {string} name Field name.
 * @returns {FieldKeyPath} Key path.
 */
const getScopedKeyPath = ({ prefix, single }, name) =>
  single ? prefix : prefix ? `${prefix}.${name}` : name;

/**
 * Get the value at a key path, reading it from the default locale if it isn’t localized.
 * @param {ConditionContext} context Context.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {FlattenedEntryContent} Values of the locale holding the key path.
 */
const readValues = ({ read, shared }, keyPath) =>
  shared?.isShared(keyPath) ? shared.read(keyPath) : read(keyPath);

/**
 * Get the subfields of an Object field, or of a variable type of it or of a List field.
 * @param {ConditionContext} context Context.
 * @param {any} fieldConfig Field configuration.
 * @param {FieldKeyPath} keyPath Key path of the object or list item.
 * @returns {Field[] | undefined} Subfields, or `undefined` if the value has no known type.
 */
const getSubFields = (context, fieldConfig, keyPath) => {
  const { types, typeKey = 'type' } = fieldConfig;
  // Only read the values when they’re needed, so a reactive caller doesn’t depend on them otherwise
  const valueMap = types ? readValues(context, `${keyPath}.${typeKey}`) : {};

  return getFlatSubFields(fieldConfig, valueMap, keyPath);
};

/**
 * Get the fields along a key path, stopping where it can’t be followed any further, e.g. at an item
 * of a multi-value field.
 * @param {ConditionContext} context Context.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {FieldNode[]} Fields, from the top-level one.
 */
export const getFieldNodes = (context, keyPath) => {
  const segments = keyPath.split('.');
  /** @type {Scope[]} */
  let scopes = [{ fields: context.fields, prefix: '' }];
  /** @type {any} */
  let field = context.fields.find(({ name }) => name === segments[0]);
  let path = segments[0];
  let index = 0;
  /** @type {FieldNode[]} */
  const nodes = [];

  while (field) {
    nodes.push({ field, keyPath: path, scopes });

    if (index >= segments.length - 1) {
      break;
    }

    if (field.widget === 'object') {
      const subFields = getSubFields(context, field, path);
      const name = segments[index + 1];

      field = subFields?.find((subField) => subField.name === name);
      scopes = [...scopes, { fields: subFields ?? [], prefix: path }];
      path = `${path}.${name}`;
      index += 1;
    } else if (field.widget === 'list' && /^\d+$/.test(segments[index + 1])) {
      index += 1;

      const itemKeyPath = `${path}.${segments[index]}`;

      if (field.field) {
        scopes = [...scopes, { fields: [field.field], prefix: itemKeyPath, single: true }];
        field = field.field;
        path = itemKeyPath;
      } else {
        const subFields = getSubFields(context, field, itemKeyPath);
        const name = segments[index + 1];

        field = subFields?.find((subField) => subField.name === name);
        scopes = [...scopes, { fields: subFields ?? [], prefix: itemKeyPath }];
        path = `${itemKeyPath}.${name}`;
        index += 1;
      }
    } else {
      break;
    }
  }

  return nodes;
};

/**
 * Check whether a field’s own condition is met. It doesn’t tell whether the field is shown, as a
 * field holding it may be hidden. See {@link isKeyPathHidden}.
 * @param {ConditionContext} context Context.
 * @param {FieldNode} node Field.
 * @returns {boolean} Result.
 */
const isConditionMet = (context, node) => {
  const { condition } = /** @type {any} */ (node.field);

  if (condition === undefined || getConditionShapeError(condition)) {
    return true;
  }

  const cached = context.cache?.get(node.keyPath);

  if (cached !== undefined) {
    return cached;
  }

  const checking = context.checking ?? { keyPaths: new Set(), cycle: false };

  // A cycle, which the configuration check reports
  if (checking.keyPaths.has(node.keyPath)) {
    checking.cycle = true;

    return true;
  }

  checking.keyPaths.add(node.keyPath);

  const { rules, any } = getConditionRules(condition);
  // eslint-disable-next-line no-use-before-define
  const results = rules.map((rule) => evaluateRule({ ...context, checking }, node, rule));

  checking.keyPaths.delete(node.keyPath);

  const met =
    checking.cycle ||
    results.includes(undefined) ||
    (any ? results.some(Boolean) : results.every(Boolean));

  context.cache?.set(node.keyPath, met);

  return met;
};

/**
 * Check whether the field at the given key path, or any field holding it, is hidden. A key path
 * without a field of its own, such as a KeyValue pair, goes with the field holding it.
 * @param {ConditionContext} context Context.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
export const isKeyPathHidden = (context, keyPath) =>
  getFieldNodes(context, keyPath).some((node) => !isConditionMet(context, node));

/**
 * Find the field a rule refers to.
 * @param {ConditionContext} context Context.
 * @param {FieldNode} node Field with the condition.
 * @param {string} name Dot-separated name the rule refers to.
 * @returns {{ field: any, keyPath: FieldKeyPath } | 'absent' | undefined} Target, `'absent'` if the
 * entry can’t hold a value for it, e.g. a subfield of a variable type it isn’t of, or `undefined`
 * if it can’t be resolved.
 */
const resolveTarget = (context, { scopes }, name) => {
  const [first, ...rest] = name.split('.');
  const scope = scopes.findLast(({ fields }) => fields.some((field) => field.name === first));

  if (!scope) {
    return undefined;
  }

  /** @type {any} */
  let field = scope.fields.find((item) => item.name === first);
  let keyPath = getScopedKeyPath(scope, first);
  let absent = false;

  const resolved = rest.every((segment) => {
    if (field.widget !== 'object') {
      return false;
    }

    const subFields = getSubFields(context, field, keyPath);
    const subField = subFields?.find((item) => item.name === segment);

    if (!subField) {
      // Another variable type has the field, or the object has no type, e.g. it isn’t added
      absent = !!field.types?.some((/** @type {any} */ type) =>
        type.fields?.some((/** @type {Field} */ item) => item.name === segment),
      );

      return false;
    }

    field = subField;
    keyPath = `${keyPath}.${segment}`;

    return true;
  });

  if (!resolved) {
    return absent ? 'absent' : undefined;
  }

  // A rule naming a DateTime field with the `fields` option compares the date
  if (isExpandedDateTimeField(field)) {
    field = getDateTimeSubFields(field).dateTimeField;
    keyPath = `${keyPath}.${field.name}`;
  }

  return { field, keyPath };
};

/**
 * Get the value of a target field: the value itself, or the values held below it for a field with
 * several of them, like a List, Object or multi-value field, without those of hidden subfields.
 * @param {ConditionContext} context Context.
 * @param {{ field: any, keyPath: FieldKeyPath }} target Target.
 * @returns {any} Value, a list of values, or `undefined` if there’s none.
 */
const getTargetValue = (context, { field, keyPath }) => {
  const values = readValues(context, keyPath);
  const value = values[keyPath];

  if (value !== undefined && !Array.isArray(value) && !isPlainObject(value)) {
    return value;
  }

  const prefix = `${keyPath}.`;
  const hasSubConditions = hasAnyCondition([field]);

  const keys = Object.keys(values).filter(
    (key) => key.startsWith(prefix) && !key.split('.').some(isInternalPropKey),
  );

  // Placeholders of an empty object or list aren’t values of their own
  const leaves = keys
    .filter((key) => !Array.isArray(values[key]) && !isPlainObject(values[key]))
    .filter((key) => !hasSubConditions || !isKeyPathHidden(context, key))
    .map((key) => values[key]);

  return leaves.length || value !== undefined || keys.length ? leaves : undefined;
};

/**
 * Check whether a target is a Boolean field that has no value but is shown as off, such as one
 * added to the configuration after the entry was written. A field left unset with the
 * `output.unset_optional_fields` option has no value, and neither has one in an object that isn’t
 * there.
 * @param {ConditionContext} context Context.
 * @param {{ field: any, keyPath: FieldKeyPath }} target Target without a value.
 * @returns {boolean} Result.
 */
const isShownAsOff = (context, { field, keyPath }) => {
  const { locale } = /** @type {{ locale: InternalLocaleCode }} */ (context);

  if (
    field.widget !== 'boolean' ||
    // What `isFieldUnsettable()` comes down to for a Boolean field. Importing it would make a cycle
    (cmsConfig.current?.output?.unset_optional_fields &&
      !isFieldRequired({ fieldConfig: field, locale }))
  ) {
    return false;
  }

  const parentKeyPath = getParentKeyPath(keyPath);

  if (!parentKeyPath) {
    return true;
  }

  const values = readValues(context, parentKeyPath);

  return Object.keys(values).some(
    (key) => (key === parentKeyPath && values[key] !== null) || key.startsWith(`${parentKeyPath}.`),
  );
};

/**
 * Prepare a rule to be tested, with its `value` alias.
 * @param {FieldConditionRule} rule Rule.
 * @param {DateTimeField | undefined} dateFieldConfig DateTime field configuration, if the target is
 * a DateTime field.
 * @param {InternalLocaleCode | undefined} locale Locale.
 * @param {ConditionContext['flags']} flags See {@link ConditionContext}.
 * @returns {ReturnType<typeof prepareConditions>[]} Prepared conditions, all of which have to
 * match.
 */
const prepareRule = (rule, dateFieldConfig, locale, flags) => {
  const cached = preparedRuleCache.get(rule);

  if (cached && cached.locale === locale && cached.dateFieldConfig === dateFieldConfig) {
    return cached.prepared;
  }

  const { value, ...conditions } = /** @type {any} */ (rule);

  const alias =
    value === undefined ? [] : [{ [Array.isArray(value) ? 'in' : 'eq']: value, field: rule.field }];

  const list = [conditions, ...alias];
  const options = { dateFieldConfig, locale };
  const prepared = list.map((item) => prepareConditions(item, options));

  if (!list.some(usesCurrentTime)) {
    preparedRuleCache.set(rule, { locale, dateFieldConfig, prepared });
  } else if (flags) {
    flags.usesCurrentTime = true;
  }

  return prepared;
};

/**
 * Evaluate a rule of a field’s condition.
 * @param {ConditionContext} context Context.
 * @param {FieldNode} node Field with the condition.
 * @param {FieldConditionRule} rule Rule.
 * @returns {boolean | undefined} Whether the rule is met, or `undefined` if the target can’t be
 * resolved.
 */
const evaluateRule = (context, node, rule) => {
  const target = resolveTarget(context, node, rule.field);

  if (!target) {
    return undefined;
  }

  /** @type {any} */
  let rawValue;

  if (target !== 'absent' && !isKeyPathHidden(context, target.keyPath)) {
    rawValue =
      getTargetValue(context, target) ?? (isShownAsOff(context, target) ? false : undefined);
  }

  let dateFieldConfig =
    target !== 'absent' && target.field.widget === 'datetime' ? target.field : undefined;

  if (dateFieldConfig?._timeZoneName !== undefined) {
    const { keyPath } = /** @type {{ keyPath: FieldKeyPath }} */ (target);

    const timeZoneKeyPath = /** @type {FieldKeyPath} */ (
      getTimeZoneKeyPath(dateFieldConfig, keyPath)
    );

    dateFieldConfig = resolveDateTimeFieldConfig({
      fieldConfig: dateFieldConfig,
      keyPath,
      valueMap: readValues(context, timeZoneKeyPath),
    });
  }

  return prepareRule(rule, dateFieldConfig, context.locale, context.flags).every((conditions) =>
    matchesConditions({ rawValue, conditions }),
  );
};

/**
 * Get the value a hidden field leaves in place of the values removed from a List field item, so the
 * item isn’t lost.
 * @param {FlattenedEntryContent} content Content before the removal.
 * @param {FieldKeyPath} keyPath Key path of the item.
 * @returns {any} Placeholder.
 */
const getItemPlaceholder = (content, keyPath) => {
  if (Array.isArray(content[keyPath])) {
    return [];
  }

  const childKey = Object.keys(content).find((key) => key.startsWith(`${keyPath}.`));

  if (childKey) {
    return /^\d+$/.test(childKey.slice(keyPath.length + 1).split('.')[0]) ? [] : {};
  }

  return isPlainObject(content[keyPath]) ? {} : null;
};

/**
 * Get the content of a locale without the values of hidden fields, for saving. An object or list
 * item left with nothing is kept as an empty one, so the other items of its list don’t move.
 * @param {Omit<ConditionContext, 'read' | 'cache' | 'checking'> & { content:
 * FlattenedEntryContent, read?: ValueReader }} args Arguments. `read` defaults to the content
 * itself, which is left as it is.
 * @returns {FlattenedEntryContent} Content without the hidden values, or the given content if no
 * field is hidden.
 */
export const removeHiddenValues = ({ content, ...args }) => {
  if (!hasAnyCondition(args.fields)) {
    return content;
  }

  /** @type {ConditionContext} */
  const context = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    read: () => content,
    ...args,
    cache: new Map(),
  };

  /**
   * Hidden fields found, keyed by key path.
   * @type {Map<FieldKeyPath, FieldNode>}
   */
  const hiddenNodes = new Map();

  const hiddenKeys = new Set(
    Object.keys(content).filter((key) => {
      const node = getFieldNodes(context, key).find((item) => !isConditionMet(context, item));

      if (node) {
        hiddenNodes.set(node.keyPath, node);
      }

      return !!node;
    }),
  );

  if (!hiddenKeys.size) {
    return content;
  }

  const result = Object.fromEntries(
    Object.entries(content).filter(([key]) => !hiddenKeys.has(key)),
  );

  hiddenNodes.forEach(({ keyPath, scopes }) => {
    const { prefix, single } = /** @type {Scope} */ (scopes.at(-1));
    const containerKeyPath = single ? keyPath : prefix;

    if (
      containerKeyPath &&
      !Object.keys(result).some(
        (key) => key === containerKeyPath || key.startsWith(`${containerKeyPath}.`),
      )
    ) {
      result[containerKeyPath] = single ? getItemPlaceholder(content, containerKeyPath) : {};
    }
  });

  return result;
};
