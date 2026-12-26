/**
 * The fields the `condition` option of a field can refer to. The configuration checks in
 * `parser/fields/condition.js` decide how the field name in a rule is looked up, which this
 * follows.
 */

import { isObject } from '@sveltia/utils/object';

import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import { getTopFields, hasFieldGroups } from '$lib/services/config/editor/field-tree';
import { resolveIncludes } from '$lib/services/config/editor/fieldsets';
import { fitIncludedItem, isFieldsetInclude } from '$lib/services/config/fieldset-include';
import { expandSeoField, isOrdinaryField } from '$lib/services/config/seo-fields';

/**
 * Most names listed for a field. The Object fields of a fieldset that includes itself can hold each
 * other in any order, which makes far more names than anyone could choose from.
 */
export const MAX_NAMES = 1000;

/**
 * Check whether an item is a field a name can refer to.
 * @param {any} item Item.
 * @returns {boolean} Result.
 */
const isNamedField = (item) => isObject(item) && typeof item.name === 'string';
/**
 * Get the fields of a list, with the fieldsets in place of their includes.
 * @param {Record<string, any>} config Configuration.
 * @param {any} list List.
 * @returns {Record<string, any>[]} Fields.
 */
const getFields = (config, list) => resolveIncludes(config, list).filter(isNamedField);

/**
 * Get the fields of an SEO field as the CMS sees them: a subfield for each property, along with the
 * ordinary fields.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} field SEO field.
 * @returns {Record<string, any>[]} Fields.
 */
const getSeoFields = (config, { fields }) => {
  /**
   * Expand an SEO field with the given `fields` option, which always gives it a list of subfields.
   * @param {unknown[]} [list] Option value.
   * @returns {Record<string, any>[]} Subfields.
   */
  const expand = (list) =>
    /** @type {any} */ (expandSeoField({ widget: 'seo', fields: list }).fields);

  if (!Array.isArray(fields) || !fields.length) {
    return expand();
  }

  // Only the items of a fieldset are always fields; an object without a type is a property here
  const items = fields.flatMap((item) =>
    isFieldsetInclude(item)
      ? resolveIncludes(config, [item]).map((resolved) =>
          fitIncludedItem(resolved, { widget: 'seo' }),
        )
      : [item],
  );

  return items
    .flatMap((item) => {
      if (isOrdinaryField(item)) {
        return [item];
      }

      return typeof item === 'string' || isObject(item) ? expand([item]) : [];
    })
    .filter(isNamedField);
};

/**
 * Get the lists of fields a field holds, each of which is a level names are looked up in: its
 * subfields, those of each variable type, or its single subfield.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} field Field.
 * @returns {Record<string, any>[][]} Lists.
 */
const getSubFieldLists = (config, field) => {
  const { widget, fields, types } = field;

  if (widget === 'seo') {
    return [getSeoFields(config, field)];
  }

  // With the `fields` option, the CMS sees an Object field
  if (widget === 'datetime' && Array.isArray(fields)) {
    return [/** @type {any} */ (expandDateTimeField(field).fields)];
  }

  if (widget !== 'object' && widget !== 'list') {
    return [];
  }

  if (widget === 'list' && isObject(field.field)) {
    return [getFields(config, [field.field])];
  }

  // The fields of field groups are a single level
  if (Array.isArray(fields) || (hasFieldGroups(field) && !Array.isArray(types))) {
    return [getFields(config, getTopFields(field))];
  }

  return resolveIncludes(config, types)
    .filter((type) => isObject(type) && (Array.isArray(type.fields) || hasFieldGroups(type)))
    .map((type) => getFields(config, getTopFields(type)));
};

/**
 * A level of a field, from the outermost one to its own.
 * @typedef {object} Level
 * @property {Record<string, any>[]} fields Fields of the level.
 * @property {Record<string, any>} through The field itself, or the one holding it.
 */

/**
 * Find the levels a field looks names up in.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>[]} fields Fields of a level.
 * @param {Record<string, any>} target Field to find.
 * @param {Set<Record<string, any>>} [visited] Fields already looked in, which aren’t entered again,
 * as a fieldset can include itself. Following every path through fieldsets including each other
 * would take forever.
 * @returns {Level[] | undefined} Levels, or `undefined` if the field isn’t found.
 */
const findLevels = (config, fields, target, visited = new Set()) => {
  /** @type {Level[] | undefined} */
  let levels;

  fields.some((field) => {
    if (field === target) {
      levels = [{ fields, through: field }];
    } else if (!visited.has(field)) {
      visited.add(field);
      getSubFieldLists(config, field).some((list) => {
        const found = findLevels(config, list, target, visited);

        if (found) {
          levels = [{ fields, through: field }, ...found];
        }

        return !!found;
      });
    }

    return !!levels;
  });

  return levels;
};

/**
 * Add the names referring to some fields, and to the subfields of the Object fields among them.
 * @param {Record<string, any>} config Configuration.
 * @param {Map<string, Record<string, any>[]>} names Names found so far, with their targets.
 * @param {string} name Dot-separated name.
 * @param {Record<string, any>[]} targets Fields the name refers to.
 * @param {number} depth Number of levels of subfields to add.
 * @param {Record<string, any>[]} [path] Fields the name goes through, whose subfields aren’t added
 * again, as a fieldset can include itself.
 */
const addNames = (config, names, name, targets, depth, path = []) => {
  names.set(name, targets);

  // A name can’t go through a List field
  if (!depth || targets.some(({ widget }) => widget === 'list')) {
    return;
  }

  const subfields = targets
    .filter(
      (target) => ['datetime', 'object', 'seo'].includes(target.widget) && !path.includes(target),
    )
    .flatMap((target) => getSubFieldLists(config, target).flat());

  Map.groupBy(subfields, (field) => field.name).forEach((group, segment) => {
    addNames(config, names, `${name}.${segment}`, group, depth - 1, [...path, ...targets]);
  });
};

/**
 * Get the names a field can refer to in its condition: its siblings first, then the fields of each
 * enclosing level, out to the top-level ones. The field itself and those holding it are left out,
 * as referring to them is circular, along with the outer fields hidden by an inner one of the same
 * name. The deepest levels of subfields are left out if there are more than {@link MAX_NAMES}.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} holder Collection, file, singleton or fieldset holding the field.
 * @param {Record<string, any>} field Field.
 * @returns {Map<string, Record<string, any>[]>} Names, with the fields each of them refers to,
 * which are more than one for a subfield of several variable types.
 */
export const getConditionTargets = (config, holder, field) => {
  const levels = findLevels(config, getFields(config, getTopFields(holder)), field) ?? [];

  /**
   * Get the names down to a level of subfields.
   * @param {number} depth Number of levels.
   * @returns {Map<string, Record<string, any>[]>} Names.
   */
  const getNames = (depth) => {
    /** @type {Map<string, Record<string, any>[]>} */
    const names = new Map();
    /** @type {Set<string>} */
    const taken = new Set();

    levels.toReversed().forEach(({ fields, through }) => {
      Map.groupBy(fields, (item) => item.name).forEach((group, name) => {
        if (!taken.has(name) && !group.includes(through)) {
          addNames(config, names, name, group, depth);
        }

        taken.add(name);
      });
    });

    return names;
  };

  let names = getNames(0);

  for (let depth = 1; ; depth += 1) {
    const moreNames = getNames(depth);

    if (moreNames.size === names.size || moreNames.size > MAX_NAMES) {
      return names;
    }

    names = moreNames;
  }
};

/**
 * Get the field a name refers to, to choose the input of a value with.
 * @param {Map<string, Record<string, any>[]>} names Names, see {@link getConditionTargets}.
 * @param {string} name Name.
 * @returns {Record<string, any> | undefined} Field, or `undefined` if the name is unknown, or
 * refers to fields of different types.
 */
export const getTargetField = (names, name) => {
  const [first, ...others] = names.get(name) ?? [];

  return others.every(({ widget }) => widget === first.widget) ? first : undefined;
};
