/**
 * What’s left of a field once the `max_depth` option of an include, or the size limit, has removed
 * some of its subfields: the emptied lists, and the options that refer to a removed field.
 */

import { isObject } from '@sveltia/utils/object';

import { stripFieldTagPrefix } from '$lib/services/common/template/utils';
import { getSubFields } from '$lib/services/config/parser/utils/fields';
import { FIELD_HOLDER_TYPES, PARENT_FIELD_TYPES } from '$lib/services/contents/fields';
import {
  getConditionRules,
  getConditionShapeError,
  hasCondition,
} from '$lib/services/contents/fields/condition-shape';
import { isNumeric } from '$lib/services/utils/number';

/**
 * @typedef {object} ExpansionState State shared by the whole configuration.
 * @property {Set<string>} recursiveNames Names of the fieldsets that include themselves, directly
 * or through other ones.
 * @property {number} count Number of items generated in those fieldsets.
 * @property {boolean} isTooLarge Whether the limit of items has been exceeded.
 * @property {Set<string>} reported Problems already reported within repeated fieldsets.
 * @property {WeakSet<object>} repeated Fields and variable types in a repeated fieldset. One can be
 * left out, as what’s wrong with it to begin with is reported where it first appears.
 * @property {boolean} hasConditions Whether a field with the `condition` option has been found.
 */

/**
 * @typedef {object} ListStatus Why items have been dropped from a list, which tells whether an
 * emptied list is to be removed, and what a `default` option can no longer refer to.
 * @property {Set<string>} removed Names of the fields or variable types the `max_depth` option or
 * the size limit has removed.
 * @property {Map<string, Set<string>>} removedFields Names of the fields removed that way from each
 * variable type of the list.
 * @property {boolean} [isLimited] An include reached its `max_depth`, or the size limit.
 * @property {boolean} [isFailed] Something was wrong, so the list is left for the parser.
 */

/**
 * Get the status of a list that is yet to be expanded.
 * @returns {ListStatus} Status.
 */
export const createStatus = () => ({ removed: new Set(), removedFields: new Map() });

/**
 * Check whether an item can be left out: one in a repeated fieldset, or any item once the size
 * limit has been exceeded, as the configuration is rejected anyway.
 * @param {any} item Field or variable type.
 * @param {ExpansionState} state Shared state.
 * @returns {boolean} Result.
 */
const canOmit = (item, state) => state.repeated.has(item) || state.isTooLarge;

/**
 * Check whether a key path leads nowhere. One entering anything but a List or Object field, like an
 * SEO field that is yet to be expanded, is given the benefit of the doubt.
 * @param {any[]} fields Fields the key path starts from.
 * @param {string[]} keyPath Names of the fields in the key path.
 * @returns {boolean} Result.
 */
const isMissing = (fields, [name, ...rest]) => {
  const targets = fields.filter((field) => field?.name === name);

  return (
    !targets.length ||
    (!!rest.length &&
      targets.every(
        (field) =>
          PARENT_FIELD_TYPES.includes(field.widget) && isMissing(getSubFields(field), rest),
      ))
  );
};

/**
 * Check whether the items of a repeated List field have the subfield named by the `map_key_field`
 * option, which the limit can remove from `fields` or from a variable type. The list can’t be saved
 * without it. A name that is wrong to begin with is reported where the list first appears.
 * @param {Record<string, any>} field Field.
 * @param {Record<string, any>} lists Its expanded `fields` or `types` option.
 * @returns {boolean} Result. `true` if there’s nothing to check.
 */
const hasMapKeyField = ({ widget, map_key_field: name }, { fields, types }) => {
  if (widget !== 'list' || typeof name !== 'string' || !name) {
    return true;
  }

  const fieldLists = [fields, ...(Array.isArray(types) ? types.map((type) => type?.fields) : [])];

  return fieldLists
    .filter((list) => Array.isArray(list))
    .every((list) => list.some((/** @type {any} */ item) => item?.name === name));
};

/**
 * Check whether an option of a repeated List or Object field names a subfield that is missing.
 * @param {Record<string, any>} field Field.
 * @param {any} name Key path the option has. A value of another type is reported against the JSON
 * schema.
 * @returns {boolean} Result.
 */
const namesMissingSubField = (field, name) => {
  if (!PARENT_FIELD_TYPES.includes(field.widget) || typeof name !== 'string' || !name) {
    return false;
  }

  // Only the field names count, e.g. `image` and `src` in `*.image<photo>.src`
  const keyPath = stripFieldTagPrefix(name)
    .split('.')
    .filter((segment) => segment !== '*' && !isNumeric(segment))
    .map((segment) => segment.replace(/<[^>]+>$/, ''));

  return isMissing(getSubFields(/** @type {any} */ (field)), keyPath);
};

/**
 * Remove the `thumbnail` and `sort_by` options of a repeated List or Object field if the subfield
 * they name is missing. A name that is wrong to begin with is reported where the field first
 * appears.
 * @param {Record<string, any>} field Field.
 */
const pruneOptions = (field) => {
  if (namesMissingSubField(field, field.thumbnail)) {
    delete field.thumbnail;
  }

  if (field.widget === 'list' && namesMissingSubField(field, field.sort_by?.field)) {
    delete field.sort_by;
  }
};

/**
 * Remove the given properties from an object.
 * @param {Record<string, any>} object Object.
 * @param {Set<string>} keys Keys.
 * @returns {Record<string, any>} A copy without them, or the object itself if it has none.
 */
const omitKeys = (object, keys) =>
  Object.keys(object).some((key) => keys.has(key))
    ? Object.fromEntries(Object.entries(object).filter(([key]) => !keys.has(key)))
    : object;

/**
 * Remove what the `max_depth` option or the size limit has removed from the `default` option of a
 * List or Object field, which would be reported as unknown otherwise. Anything else, like a typo,
 * is left to be reported. The value is replaced rather than changed, as it may be shared.
 * @param {Record<string, any>} field Field.
 * @param {Record<string, ListStatus>} statuses Status of its `fields` or `types` option.
 */
const pruneDefault = (field, { fields: fieldsStatus, types: typesStatus }) => {
  const { widget, typeKey = 'type', default: value } = field;
  const isList = widget === 'list';

  if (isList ? !Array.isArray(value) : widget !== 'object' || !isObject(value)) {
    return;
  }

  /**
   * Prune an object holding the values of the subfields.
   * @param {any} object Default object, or an item of a default list.
   * @returns {any} Object, or `undefined` if its variable type has been removed.
   */
  const prune = (object) => {
    if (!isObject(object)) {
      return object;
    }

    // The `fields` option takes precedence, as in the parser
    if (fieldsStatus) {
      return omitKeys(object, fieldsStatus.removed);
    }

    const type = /** @type {Record<string, any>} */ (object)[typeKey];

    if (typesStatus?.removed.has(type)) {
      return undefined;
    }

    const keys = new Set(typesStatus?.removedFields.get(type));

    keys.delete(typeKey);

    return omitKeys(object, keys);
  };

  const items = /** @type {any[]} */ (isList ? value : [value]);
  const pruned = items.map(prune);

  if (pruned.every((item, index) => item === items[index])) {
    return;
  }

  const kept = pruned.filter((item) => item !== undefined);
  const isEmpty = isList ? !kept.length : !Object.keys(kept[0] ?? {}).length;

  if (isEmpty) {
    delete field.default;
  } else {
    field.default = isList ? kept : kept[0];
  }
};

/**
 * Put the lists of subfields and variable types of a field or variable type in place, once items
 * have been removed from them, and adjust the options that refer to those items.
 * @param {Record<string, any>} item Field or variable type.
 * @param {object} args Arguments.
 * @param {Record<string, any>} args.lists New `fields`, `types` and `field` options.
 * @param {Record<string, ListStatus>} args.statuses Status of each of them.
 * @param {ExpansionState} args.state Shared state.
 * @param {boolean} args.isTypeList Whether the item is a variable type.
 * @returns {Set<string> | undefined} Names of the subfields removed by the `max_depth` option or
 * the size limit, or `undefined` if the item is to be removed, as a list of it has been emptied
 * that way in a repeated fieldset. It’s left as it is then.
 */
export const settleItem = (item, { lists, statuses, state, isTypeList }) => {
  if (state.hasConditions && Array.isArray(lists.fields)) {
    // eslint-disable-next-line no-use-before-define
    lists.fields = omitDependentFields(lists.fields, statuses.fields, state);
  }

  // A List field without its single subfield would be a list of strings
  const isEmptied = Object.entries(statuses).some(
    ([key, { isLimited, isFailed }]) =>
      isLimited && !isFailed && !(key === 'field' ? lists.field : lists[key].length),
  );

  const isPrunable = canOmit(item, state);

  // Outside a repeated fieldset, an emptied list means there’s nothing to repeat, which the parser
  // is to report rather than the field silently disappearing
  if (isPrunable && (isEmptied || !hasMapKeyField(item, lists))) {
    return undefined;
  }

  Object.assign(item, lists);

  if (!isTypeList) {
    pruneDefault(item, statuses);

    if (isPrunable) {
      pruneOptions(item);
    }
  }

  return new Set(statuses.fields?.removed);
};

/**
 * Leave out the fields, at any depth, whose `condition` option names a field the `max_depth` option
 * or the size limit has removed, as there’s nothing to compare. The name would be looked up in the
 * outer levels otherwise, where the fieldset has a field of the same name. A dotted name can also
 * lead nowhere because it’s wrong, so a field with one is only left out if it’s a repeated one.
 * @param {any[]} fields List of fields the names are looked up in. A name found in a list in
 * between has been dealt with along with that list.
 * @param {ListStatus} status Status of the list, updated with the fields left out.
 * @param {ExpansionState} state Shared state.
 * @returns {any[]} Fields.
 */
const omitDependentFields = (fields, status, state) => {
  let omittedCount = 0;

  /**
   * Check whether a field depends on a removed one.
   * @param {any} field Field.
   * @param {Set<string>} innerNames Names found before the list is reached.
   * @returns {boolean} Result.
   */
  const isBroken = (field, innerNames) =>
    hasCondition(field) &&
    !getConditionShapeError(field.condition) &&
    getConditionRules(field.condition).rules.some((rule) => {
      const keyPath = rule.field.split('.');
      const [name] = keyPath;

      return (
        !innerNames.has(name) &&
        (status.removed.has(name) ||
          (canOmit(field, state) && !isMissing(fields, [name]) && isMissing(fields, keyPath)))
      );
    });

  /**
   * Go through a list of fields.
   * @param {any[]} list List.
   * @param {Set<string>} innerNames Names found before the outermost list is reached.
   * @param {ListStatus} listStatus Status of the list, updated.
   * @returns {any[]} Fields to keep.
   */
  const visitList = (list, innerNames, listStatus) =>
    list.filter((field) => {
      // eslint-disable-next-line no-use-before-define
      if (!isObject(field) || (!isBroken(field, innerNames) && visitItem(field, innerNames))) {
        return true;
      }

      omittedCount += 1;
      listStatus.isLimited = true;
      listStatus.removed.add(/** @type {any} */ (field).name);

      return false;
    });

  /**
   * Go through the lists of a field or variable type.
   * @param {any} item Field or variable type.
   * @param {Set<string>} outerNames Names found before the outermost list is reached, short of
   * those in the item.
   * @param {boolean} [isTypeList] Whether the item is a variable type.
   * @returns {Set<string> | undefined} See {@link settleItem}.
   */
  const visitItem = (item, outerNames, isTypeList = false) => {
    if (!isTypeList && !FIELD_HOLDER_TYPES.includes(item.widget)) {
      return new Set();
    }

    const initialCount = omittedCount;
    /** @type {Record<string, any>} */
    const lists = {};
    /** @type {Record<string, ListStatus>} */
    const statuses = {};

    /**
     * Go through a list of subfields.
     * @param {string} key Key of the option.
     * @param {any[]} list List.
     * @returns {any[]} Fields to keep.
     */
    const visitSubFields = (key, list) => {
      statuses[key] = createStatus();

      return visitList(
        list,
        new Set([...outerNames, ...list.map((field) => field?.name)]),
        statuses[key],
      );
    };

    if (Array.isArray(item.fields)) {
      lists.fields = visitSubFields('fields', item.fields);
    }

    if (isObject(item.field)) {
      [lists.field] = visitSubFields('field', [item.field]);
    }

    if (!isTypeList && Array.isArray(item.types)) {
      const typesStatus = createStatus();

      lists.types = item.types.filter((/** @type {any} */ type) => {
        const removed = isObject(type) ? visitItem(type, outerNames, true) : new Set();

        if (removed) {
          typesStatus.removedFields.set(type?.name, removed);
        } else {
          typesStatus.isLimited = true;
          typesStatus.removed.add(type.name);
        }

        return !!removed;
      });
      statuses.types = typesStatus;
    }

    return omittedCount === initialCount
      ? new Set()
      : settleItem(item, { lists, statuses, state, isTypeList });
  };

  const kept = visitList(fields, new Set(), status);

  // Another field can depend on one of those left out
  return omittedCount ? omitDependentFields(kept, status, state) : kept;
};
