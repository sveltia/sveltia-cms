/**
 * The fields the `condition` option of a field can refer to. The configuration checks in
 * `parser/fields/condition.js` decide how the field name in a rule is looked up, which this
 * follows.
 */

import { isObject } from '@sveltia/utils/object';

import { getTopFields } from '$lib/services/config/editor/field-tree';
import { resolveIncludes } from '$lib/services/config/editor/fieldsets';
import { fitIncludedItem, isFieldsetInclude } from '$lib/services/config/fieldsets';
import { expandSeoField, isOrdinaryField } from '$lib/services/config/seo-fields';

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

  if (widget !== 'object' && widget !== 'list') {
    return [];
  }

  if (widget === 'list' && isObject(field.field)) {
    return [getFields(config, [field.field])];
  }

  if (Array.isArray(fields)) {
    return [getFields(config, fields)];
  }

  return resolveIncludes(config, types)
    .filter((type) => isObject(type) && Array.isArray(type.fields))
    .map((type) => getFields(config, type.fields));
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
 * @param {Record<string, any>[]} [path] Fields being looked in, which aren’t entered again, as a
 * fieldset can include itself by mistake.
 * @returns {Level[] | undefined} Levels, or `undefined` if the field isn’t found.
 */
const findLevels = (config, fields, target, path = []) => {
  /** @type {Level[] | undefined} */
  let levels;

  fields.some((field) => {
    if (field === target) {
      levels = [{ fields, through: field }];
    } else if (!path.includes(field)) {
      getSubFieldLists(config, field).some((list) => {
        const found = findLevels(config, list, target, [...path, field]);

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
 * @param {Record<string, any>[]} [path] Fields the name goes through, whose subfields aren’t added
 * again, as a fieldset can include itself by mistake.
 */
const addNames = (config, names, name, targets, path = []) => {
  names.set(name, targets);

  // A name can’t go through a List field
  if (targets.some(({ widget }) => widget === 'list')) {
    return;
  }

  const subfields = targets
    .filter((target) => ['object', 'seo'].includes(target.widget) && !path.includes(target))
    .flatMap((target) => getSubFieldLists(config, target).flat());

  Map.groupBy(subfields, (field) => field.name).forEach((group, segment) => {
    addNames(config, names, `${name}.${segment}`, group, [...path, ...targets]);
  });
};

/**
 * Get the names a field can refer to in its condition: its siblings first, then the fields of each
 * enclosing level, out to the top-level ones. The field itself and those holding it are left out,
 * as referring to them is circular, along with the outer fields hidden by an inner one of the same
 * name.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} holder Collection, file, singleton or fieldset holding the field.
 * @param {Record<string, any>} field Field.
 * @returns {Map<string, Record<string, any>[]>} Names, with the fields each of them refers to,
 * which are more than one for a subfield of several variable types.
 */
export const getConditionTargets = (config, holder, field) => {
  /** @type {Map<string, Record<string, any>[]>} */
  const names = new Map();
  /** @type {Set<string>} */
  const taken = new Set();
  const levels = findLevels(config, getFields(config, getTopFields(holder)), field) ?? [];

  levels.toReversed().forEach(({ fields, through }) => {
    Map.groupBy(fields, (item) => item.name).forEach((group, name) => {
      if (!taken.has(name) && !group.includes(through)) {
        addNames(config, names, name, group);
      }

      taken.add(name);
    });
  });

  return names;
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
