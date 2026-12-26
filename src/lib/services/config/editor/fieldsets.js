import { isObject } from '@sveltia/utils/object';

import { checkNewName, getTakenNames } from '$lib/services/config/editor/names';
import { cloneConfig } from '$lib/services/config/editor/session';
import { forEachFieldHolder } from '$lib/services/config/field-holders';
import { fitIncludedItem, isFieldsetInclude } from '$lib/services/config/fieldset-include';
import { isValidName } from '$lib/services/config/parser/utils/validator';
import { FIELD_HOLDER_TYPES } from '$lib/services/contents/fields';

/**
 * Get the names of the fieldsets of a configuration.
 * @param {Record<string, any>} config Configuration.
 * @returns {string[]} Names.
 */
export const getFieldsetNames = (config) =>
  isObject(config.fieldsets) ? Object.keys(config.fieldsets) : [];

/**
 * Check the name of a new or renamed fieldset.
 * @param {string} name Name.
 * @param {Record<string, any>} config Configuration.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, or `undefined` if the name can be
 * used.
 */
export const checkNewFieldsetName = (name, config) =>
  checkNewName(name, {
    takenNames: new Set(getFieldsetNames(config)),
    isValid: isValidName,
  });

/**
 * Get an object holding the fields of a fieldset in its `fields` property, like a collection does,
 * so the field tree can edit a fieldset, which is a list itself.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Fieldset name.
 * @returns {Record<string, any>} Object.
 */
export const getFieldsetHolder = (config, name) => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  get fields() {
    return config.fieldsets?.[name];
  },
  // eslint-disable-next-line jsdoc/require-jsdoc
  set fields(fields) {
    config.fieldsets[name] = fields;
  },
});

/**
 * Add a fieldset to a configuration.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Name.
 * @param {Record<string, any>[]} [fields] Fields.
 */
export const addFieldset = (config, name, fields = []) => {
  if (!isObject(config.fieldsets)) {
    config.fieldsets = {};
  }

  config.fieldsets[name] = fields;
};

/**
 * Call a function for each list of fields or variable types held by an object, at any depth, the
 * deepest first, so the function can change the list. The fields of field groups are included.
 * @param {any} holder Collection, file, field, variable type or field group.
 * @param {(list: any[], holder: Record<string, any>) => void} callback Function called with the
 * list and the object holding it.
 */
const forEachNestedList = (holder, callback) => {
  // The `fields` option of another type of field isn’t a list of subfields
  if (!isObject(holder) || ('widget' in holder && !FIELD_HOLDER_TYPES.includes(holder.widget))) {
    return;
  }

  [holder.fields, holder.types].forEach((list) => {
    if (Array.isArray(list)) {
      list.forEach((item) => forEachNestedList(item, callback));
      callback(list, holder);
    }
  });

  forEachNestedList(holder.field, callback);

  if (Array.isArray(holder.field_groups)) {
    holder.field_groups.forEach((group) => forEachNestedList(group, callback));
  }
};

/**
 * Call a function for each list of fields or variable types in a configuration, at any depth.
 * @param {Record<string, any>} config Configuration.
 * @param {(list: any[], holder: Record<string, any>) => void} callback Function called with the
 * list and the object holding it.
 * @param {string} [skippedName] Name of a fieldset whose own lists are left out.
 */
const forEachList = (config, callback, skippedName) => {
  forEachFieldHolder(config, (holder, { isFieldGroup }) => {
    // The groups are walked along with their holder
    if (!isFieldGroup) {
      forEachNestedList(holder, callback);
    }
  });

  getFieldsetNames(config)
    .filter((name) => name !== skippedName)
    .forEach((name) => {
      forEachNestedList({ fields: config.fieldsets[name] }, callback);
    });
};

/**
 * Check whether an item of a list of fields or variable types includes a given fieldset.
 * @param {any} item Item.
 * @param {string} name Fieldset name.
 * @returns {boolean} Result.
 */
const isIncludeOf = (item, name) => isFieldsetInclude(item) && item.include === name;

/**
 * Get the names of the fieldsets included in a list of fields or variable types.
 * @param {any} list List. Anything else is taken as an empty one.
 * @returns {string[]} Names.
 */
const getIncludedNames = (list) =>
  Array.isArray(list) ? list.filter(isFieldsetInclude).map(({ include }) => include) : [];

/**
 * Check whether a fieldset is included anywhere in a configuration, other than in its own fields,
 * as those go away along with it.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Fieldset name.
 * @returns {boolean} Result.
 */
export const isFieldsetUsed = (config, name) => {
  let used = false;

  forEachList(
    config,
    (list) => {
      used ||= list.some((item) => isIncludeOf(item, name));
    },
    name,
  );

  return used;
};

/**
 * Rename a fieldset, keeping its position, along with everything including it.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Current name.
 * @param {string} newName New name.
 */
export const renameFieldset = (config, name, newName) => {
  config.fieldsets = Object.fromEntries(
    Object.entries(config.fieldsets).map(([key, fields]) => [key === name ? newName : key, fields]),
  );

  forEachList(config, (list) => {
    list.forEach((item) => {
      if (isIncludeOf(item, name)) {
        item.include = newName;
      }
    });
  });
};

/**
 * Remove a fieldset. Wherever it’s included, a copy of its fields takes the place of the include,
 * so no collection loses a field.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Name.
 */
export const removeFieldset = (config, name) => {
  const fields = Array.isArray(config.fieldsets[name]) ? cloneConfig(config.fieldsets[name]) : [];

  delete config.fieldsets[name];

  if (!getFieldsetNames(config).length) {
    delete config.fieldsets;
  }

  forEachList(config, (list, holder) => {
    // From the end, as the list gets longer
    for (let index = list.length - 1; index >= 0; index -= 1) {
      if (isIncludeOf(list[index], name)) {
        list.splice(
          index,
          1,
          ...cloneConfig(fields).map((/** @type {any} */ item) => fitIncludedItem(item, holder)),
        );
      }
    }
  });
};

/**
 * Get the names of the fieldsets included in the fields of a fieldset.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Fieldset name.
 * @param {boolean} [topLevelOnly] Whether to leave out the lists nested in the fields.
 * @returns {string[]} Names.
 */
const getOwnIncludedNames = (config, name, topLevelOnly = false) => {
  const fields = config.fieldsets?.[name];

  if (topLevelOnly) {
    return getIncludedNames(fields);
  }

  /** @type {string[]} */
  const names = [];

  forEachNestedList({ fields }, (list) => {
    names.push(...getIncludedNames(list));
  });

  return names;
};

/**
 * Get the names of the fieldsets a fieldset includes, directly or through another one, along with
 * its own.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Fieldset name.
 * @param {boolean} [topLevelOnly] Whether to follow the top-level lists of the fieldsets only,
 * whose items all end up in the same list of fields.
 * @returns {Set<string>} Names.
 */
const getReachedFieldsetNames = (config, name, topLevelOnly = false) => {
  // The set grows while it’s iterated, until every fieldset reached has been looked into
  const names = new Set([name]);

  names.forEach((reached) => {
    getOwnIncludedNames(config, reached, topLevelOnly).forEach((include) => names.add(include));
  });

  return names;
};

/**
 * Check whether an include of a fieldset, placed anywhere in the fields of the fieldset being
 * edited, would make a loop: the included one is, or leads at any depth to, the edited one.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Name of the included fieldset.
 * @param {string} [currentName] Name of the fieldset being edited, if any.
 * @returns {boolean} Result. Always `false` outside a fieldset.
 */
export const closesFieldsetLoop = (config, name, currentName) =>
  currentName !== undefined && getReachedFieldsetNames(config, name).has(currentName);

/**
 * Check whether a fieldset can be removed with {@link removeFieldset}. One that includes itself,
 * directly or through other fieldsets, can’t while it’s included elsewhere, as the copies of its
 * fields taking the place of those includes would still include it.
 * @param {Record<string, any>} config Configuration.
 * @param {string} name Fieldset name.
 * @returns {boolean} Result.
 */
export const isFieldsetDeletable = (config, name) => {
  const recursive = getOwnIncludedNames(config, name).some((include) =>
    closesFieldsetLoop(config, include, name),
  );

  return !recursive || !isFieldsetUsed(config, name);
};

/**
 * Get the items of a list of fields or variable types with the includes replaced by the items of
 * the fieldsets, which tells the names taken in the list.
 * @param {Record<string, any>} config Configuration.
 * @param {any} list List. Anything else is taken as an empty one.
 * @param {string[]} [path] Names of the fieldsets being looked in.
 * @returns {any[]} Items. A fieldset that doesn’t exist or includes itself is left out.
 */
export const resolveIncludes = (config, list, path = []) =>
  (Array.isArray(list) ? list : []).flatMap((item) => {
    if (!isFieldsetInclude(item)) {
      return [item];
    }

    const { include } = item;

    return path.includes(include)
      ? []
      : resolveIncludes(config, config.fieldsets?.[include], [...path, include]);
  });

/**
 * Check whether an item has subfields, listed or in field groups.
 * @param {Record<string, any>} item Field or variable type.
 * @returns {boolean} Result.
 */
const hasSubfields = (item) => Array.isArray(item.fields) || Array.isArray(item.field_groups);

/**
 * Check whether an item can be a variable type once it’s in a fieldset, whose items are fields: an
 * Object field with subfields or field groups, or an include of a fieldset holding such fields.
 * @param {Record<string, any>} config Configuration.
 * @param {any} item Item.
 * @param {string[]} [path] Names of the fieldsets being looked in.
 * @returns {boolean} Result.
 */
const isTypeItem = (config, item, path = []) => {
  if (!isFieldsetInclude(item)) {
    return item?.widget === 'object' && hasSubfields(item);
  }

  const { include } = item;
  const items = path.includes(include) ? undefined : config.fieldsets?.[include];

  return (
    Array.isArray(items) &&
    !!items.length &&
    items.every((child) => isTypeItem(config, child, [...path, include]))
  );
};

/**
 * Get the fieldsets that can be included in a list of fields or variable types: those that aren’t
 * included in it yet, don’t have a field with a name taken in it, and for a list of variable types,
 * only hold Object fields. A fieldset can include itself, directly or through other ones, within a
 * List or Object field, but not in its own top-level list.
 * @param {Record<string, any>} config Configuration.
 * @param {object} args Arguments.
 * @param {any} args.list List the include would go in. Anything else is taken as an empty one.
 * @param {boolean} args.isType Whether the list holds variable types.
 * @param {string} [args.currentName] Name of the fieldset being edited, if any.
 * @param {boolean} [args.isTopLevel] Whether the list is the top-level one of the fieldset being
 * edited.
 * @returns {string[]} Names.
 */
export const getAvailableFieldsets = (
  config,
  { list, isType, currentName, isTopLevel = false },
) => {
  const includedNames = getIncludedNames(list);
  const takenNames = getTakenNames([resolveIncludes(config, list)]);

  return getFieldsetNames(config).filter(
    (name) =>
      !includedNames.includes(name) &&
      takenNames.isDisjointFrom(getTakenNames([resolveIncludes(config, [{ include: name }])])) &&
      !(isTopLevel && getReachedFieldsetNames(config, name, true).has(currentName ?? '')) &&
      (!isType || isTypeItem(config, { include: name })),
  );
};

/**
 * Get the items of a list of fields or variable types that can be moved to a fieldset. A variable
 * type has to have subfields or field groups, and no `description`, which a field can’t have.
 * @param {any} list List. Anything else is taken as an empty one.
 * @param {boolean} isType Whether the list holds variable types.
 * @returns {Record<string, any>[]} Items.
 */
export const getExtractableItems = (list, isType) =>
  (Array.isArray(list) ? list : []).filter(
    (item) =>
      isObject(item) &&
      (!isType || isFieldsetInclude(item) || (hasSubfields(item) && !('description' in item))),
  );

/**
 * Move some items of a list of fields or variable types to a new fieldset, and include it in place
 * of the first one.
 * @param {Record<string, any>} config Configuration.
 * @param {object} args Arguments.
 * @param {string} args.name Name of the new fieldset.
 * @param {any[]} args.list List.
 * @param {any[]} args.items Items of the list to move. At least one.
 * @param {boolean} args.isType Whether the list holds variable types.
 * @returns {Record<string, any>} Include, as in the list.
 */
export const extractFieldset = (config, { name, list, items, isType }) => {
  const extracted = list.filter((item) => items.includes(item));
  const index = list.indexOf(extracted[0]);
  const others = list.filter((item) => !items.includes(item));

  addFieldset(
    config,
    name,
    // A variable type can go without the `widget` option, but an Object field can’t
    extracted.map((item) =>
      isType && !isFieldsetInclude(item) ? { ...item, widget: 'object' } : item,
    ),
  );
  list.splice(0, list.length, ...others.toSpliced(index, 0, { include: name }));

  return list[index];
};
