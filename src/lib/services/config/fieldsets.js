import { locale as appLocale } from '@sveltia/i18n';
import { isObject } from '@sveltia/utils/object';

import { flattenFieldGroups, getIncludeGroupProps } from '$lib/services/config/field-groups';
import { forEachFieldHolder } from '$lib/services/config/field-holders';
import {
  fitIncludedItem,
  isFieldsetInclude,
  MAX_FIELDSET_DEPTH,
  MIN_FIELDSET_DEPTH,
} from '$lib/services/config/fieldset-include';
import { createStatus, settleItem } from '$lib/services/config/fieldset-limits';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { setFirstKeyPath } from '$lib/services/config/repeated-key-paths';
import { FIELD_HOLDER_TYPES, PARENT_FIELD_TYPES } from '$lib/services/contents/fields';
import { hasCondition } from '$lib/services/contents/fields/condition-shape';

/**
 * @import { ExpansionState, ListStatus } from '$lib/services/config/fieldset-limits';
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 * @import { CmsConfig, FieldsetInclude } from '$lib/types/public';
 */

/**
 * Most fields and variable types that the fieldsets including themselves, directly or through other
 * ones, can generate across the whole configuration, which keeps a deep fieldset that includes
 * itself several times from freezing the app. Items outside of them aren’t counted, so a
 * configuration without such a fieldset is never rejected.
 */
export const MAX_REPEATED_FIELDSET_ITEMS = 20000;

/**
 * @typedef {object} PathEntry
 * @property {string} name Name of an included fieldset.
 * @property {number | undefined} maxDepth The `max_depth` option of the include, as written.
 * @property {number} level Number of fields and variable types entered before the include, which
 * tells whether there’s one between two includes of the same fieldset.
 * @property {string | undefined} listKeyPath Typed key path of the list with the include.
 * @property {boolean} isTypeList Whether that list holds variable types.
 */

/**
 * @typedef {object} ExpansionArgs
 * @property {Record<string, any>} fieldsets Fieldsets, keyed by name.
 * @property {ExpansionState} state Shared state.
 * @property {ListStatus} status Status of the list being expanded.
 * @property {PathEntry[]} [path] Fieldsets being included, from the outermost one, which tells a
 * fieldset that includes itself.
 * @property {number} [level] Number of fields and variable types the list is in.
 * @property {boolean} [isFieldset] Whether the list is the last fieldset of the path itself, as
 * opposed to a list of subfields or variable types written in one of its fields.
 * @property {Record<string, any>} [holder] Field the list is an option of. `undefined` for the list
 * of a collection or file.
 * @property {boolean} [isTypeList] Whether the list holds variable types rather than fields.
 * @property {ConfigParserContext} context Context of the list, for the error messages.
 * @property {ConfigParserCollectors} [collectors] Collectors, or `undefined` to leave the errors
 * out.
 * @property {Record<string, any>} [groupProps] Properties of the field group the include being
 * replaced is in, which the items get. See {@link getIncludeGroupProps}.
 */

/**
 * Check whether a value can be used as the `max_depth` option of an include.
 * @param {any} value Value.
 * @returns {value is number} Result.
 */
const isValidDepth = (value) =>
  Number.isInteger(value) && value >= MIN_FIELDSET_DEPTH && value <= MAX_FIELDSET_DEPTH;

/**
 * Check whether a fieldset is in the path more than once.
 * @param {PathEntry[]} path Path.
 * @returns {boolean} Result.
 */
const isRepeated = (path) => new Set(path.map(({ name }) => name)).size < path.length;

/**
 * Get the names of the fieldsets included in a list of fields or variable types, at any depth.
 * @param {any} items Fields or variable types.
 * @returns {string[]} Names.
 */
const getIncludedNames = (items) =>
  (Array.isArray(items) ? items : []).filter(isObject).flatMap((item) => {
    const {
      include,
      fields,
      types,
      field,
      field_groups: groups,
    } = /** @type {Record<string, any>} */ (item);

    const groupLists = Array.isArray(groups) ? groups.map((group) => group?.fields) : [];

    return isFieldsetInclude(item)
      ? [include]
      : [fields, types, [field], ...groupLists].flatMap((list) => getIncludedNames(list));
  });

/**
 * Get the names of the fieldsets that include themselves, directly or through other ones.
 * @param {Record<string, any>} fieldsets Fieldsets.
 * @returns {Set<string>} Names.
 */
const getRecursiveNames = (fieldsets) => {
  const includes = new Map(
    Object.entries(fieldsets).map(([name, items]) => [name, getIncludedNames(items)]),
  );

  return new Set(
    [...includes.keys()].filter((name) => {
      // The set grows while it’s iterated, until every fieldset reached has been looked into
      const reached = new Set(includes.get(name));

      reached.forEach((other) => {
        includes.get(other)?.forEach((include) => reached.add(include));
      });

      return reached.has(name);
    }),
  );
};

/**
 * Get the names of the fields a fieldset gives, including those of the fieldsets listed in it.
 * @param {Record<string, any>} fieldsets Fieldsets.
 * @param {string} name Fieldset name.
 * @param {Set<string>} [visited] Fieldsets already looked into, as they can include each other.
 * @returns {string[]} Names.
 */
const getFieldsetNames = (fieldsets, name, visited = new Set()) => {
  visited.add(name);

  const items = Object.hasOwn(fieldsets, name) ? fieldsets[name] : [];

  return (Array.isArray(items) ? items : []).flatMap((item) => {
    if (isFieldsetInclude(item)) {
      return visited.has(item.include) ? [] : getFieldsetNames(fieldsets, item.include, visited);
    }

    return isObject(item) && typeof item.name === 'string' ? [item.name] : [];
  });
};

/**
 * Report an error found while replacing the includes. A problem in a repeated fieldset is met again
 * at every depth, so it’s only reported the first time there.
 * @param {string} strKey I18n string key of the message.
 * @param {Record<string, string>} values Values for the message.
 * @param {ExpansionArgs} args Arguments.
 */
const addError = (strKey, values, args) => {
  const { path = [], state, context, collectors } = args;

  if (!collectors) {
    return;
  }

  // The path differs at every depth, so only the fieldset it ends with is compared
  const id = JSON.stringify([strKey, { ...values, path: values.path?.split(' → ').at(-1) }]);

  if (isRepeated(path) && state.reported.has(id)) {
    return;
  }

  state.reported.add(id);
  addMessage({ strKey, values, context, collectors });
};

/**
 * Find the items of a fieldset to include, and report what’s wrong with the include.
 * @param {FieldsetInclude} include Include.
 * @param {ExpansionArgs} args Arguments.
 * @returns {any[]} Items, or an empty list if there’s nothing to include.
 */
const getFieldset = ({ include: name, max_depth: maxDepth }, args) => {
  const { fieldsets, state, status, path = [], level = 0 } = args;

  // A name like `constructor` mustn’t pick up the `Object.prototype` member of the same name
  if (!Object.hasOwn(fieldsets, name)) {
    addError('fieldset_not_found', { name }, args);
    status.isFailed = true;

    return [];
  }

  if (maxDepth !== undefined && !isValidDepth(maxDepth)) {
    addError(
      'invalid_fieldset_max_depth',
      { name, min: String(MIN_FIELDSET_DEPTH), max: String(MAX_FIELDSET_DEPTH) },
      args,
    );
  }

  // Fieldsets including each other can be entered in too many orders even before one is repeated
  if (state.isTooLarge && state.recursiveNames.has(name)) {
    status.isLimited = true;
    getFieldsetNames(fieldsets, name).forEach((itemName) => status.removed.add(itemName));

    return [];
  }

  const previous = path.filter((entry) => entry.name === name);
  const latest = previous.at(-1);

  if (latest) {
    const fullPath = [...path.map((entry) => entry.name), name].join(' → ');

    // Without a field in between, the fieldset would be put into its own list
    if (latest.level === level) {
      addError('fieldset_in_own_list', { name, path: fullPath }, args);
      status.isFailed = true;

      return [];
    }

    // The `max_depth` options of the includes making up the loop, any of which ends it
    const loopDepths = [
      ...path.slice(path.lastIndexOf(latest) + 1).map((entry) => entry.maxDepth),
      maxDepth,
    ];

    if (loopDepths.every((depth) => depth === undefined)) {
      addError('circular_fieldset', { path: fullPath }, args);
      status.isFailed = true;

      return [];
    }

    // An invalid value has been reported already
    if ((maxDepth !== undefined && !isValidDepth(maxDepth)) || !loopDepths.some(isValidDepth)) {
      status.isFailed = true;

      return [];
    }

    if (isValidDepth(maxDepth) && previous.length >= maxDepth) {
      status.isLimited = true;
      getFieldsetNames(fieldsets, name).forEach((itemName) => status.removed.add(itemName));

      return [];
    }
  }

  const items = fieldsets[name];

  // Anything but a list has been reported against the JSON schema
  return Array.isArray(items) ? items : [];
};

/**
 * Count an item generated in a fieldset that includes itself, and report the size limit once it’s
 * exceeded.
 * @param {ExpansionArgs} args Arguments.
 */
const countItem = (args) => {
  const { path = [], state } = args;

  if (!path.some(({ name }) => state.recursiveNames.has(name))) {
    return;
  }

  state.count += 1;

  if (state.count > MAX_REPEATED_FIELDSET_ITEMS && !state.isTooLarge) {
    state.isTooLarge = true;

    addError(
      'fieldset_too_large',
      {
        name: path[path.length - 1].name,
        max: MAX_REPEATED_FIELDSET_ITEMS.toLocaleString(appLocale.current || undefined),
      },
      args,
    );
  }
};

/**
 * Check whether an item can be used as a variable type. The JSON schema has checked the types
 * written in the `types` option, but not those that come from a fieldset, whose items are fields:
 * only an Object field with subfields has what a type needs.
 * @param {any} item Item.
 * @param {ExpansionArgs} args Arguments.
 * @returns {boolean} Result. `false` is reported.
 */
const checkIncludedType = (item, args) => {
  const { path = [], isFieldset = false, isTypeList = false } = args;

  if (
    !isFieldset ||
    !isTypeList ||
    !isObject(item) ||
    (item.widget === 'object' && Array.isArray(item.fields))
  ) {
    return true;
  }

  const [{ name: fieldset }] = path.slice(-1);

  addError('fieldset_invalid_type', { fieldset, name: String(item.name) }, args);
  args.status.isFailed = true;

  return false;
};

/**
 * Get the key path the configuration parser gives a field or variable type.
 * @param {string} name Name.
 * @param {string | undefined} listKeyPath Typed key path of the list it’s in.
 * @param {boolean} isTypeList Whether the list holds variable types.
 * @returns {string} Typed key path.
 */
const getItemKeyPath = (name, listKeyPath, isTypeList) => {
  if (isTypeList) {
    return `${listKeyPath}<${name}>`;
  }

  return listKeyPath ? `${listKeyPath}.${name}` : name;
};

/**
 * Get the context of the subfields or variable types of an item.
 * @param {Record<string, any>} item Field or variable type.
 * @param {ExpansionArgs} args Arguments.
 * @returns {ConfigParserContext} Context, with the key path the configuration parser gives them.
 */
const getChildContext = ({ name, widget }, { context, isTypeList = false }) => {
  const ownKeyPath = getItemKeyPath(name, context.typedKeyPath, isTypeList);

  return {
    ...context,
    typedKeyPath: !isTypeList && widget === 'list' ? `${ownKeyPath}.*` : ownKeyPath,
  };
};

/**
 * Replace the includes in the lists of subfields and variable types of a field or variable type.
 * @param {Record<string, any>} item Item, whose lists are replaced in place.
 * @param {ExpansionArgs} args Arguments of the list the item is in.
 * @returns {Set<string> | undefined} See {@link settleItem}.
 */
const expandChildren = (item, args) => {
  const { state, isTypeList = false, level = 0 } = args;

  const childArgs = {
    ...args,
    holder: item,
    level: level + 1,
    isFieldset: false,
    isTypeList: false,
    context: getChildContext(item, args),
    groupProps: undefined,
  };

  /** @type {Record<string, any>} */
  const lists = {};
  /** @type {Record<string, ListStatus>} */
  const statuses = {};

  ['fields', 'types']
    .filter((key) => key in item && !(isTypeList && key === 'types'))
    .forEach((key) => {
      const status = createStatus();
      // eslint-disable-next-line no-use-before-define
      const list = expandItems(item[key], { ...childArgs, status, isTypeList: key === 'types' });

      // A name can still be there, from another include or written in the list
      [list].flat().forEach((child) => status.removed.delete(child?.name));

      lists[key] = list;
      statuses[key] = status;
    });

  // The single subfield of a List field can’t be an include, as it’s not in a list
  if (isObject(item.field) && !isFieldsetInclude(item.field)) {
    statuses.field = createStatus();
    // eslint-disable-next-line no-use-before-define
    [lists.field] = expandItems([item.field], { ...childArgs, status: statuses.field });
  }

  return settleItem(item, { lists, statuses, state, isTypeList });
};

/**
 * Remember where an item of a repeated fieldset first appears, to report a problem in it there.
 * @param {any} item Item, straight from the last fieldset of the path.
 * @param {ExpansionArgs} args Arguments of the list the item is in.
 */
const locateItem = (item, { path = [], context, isTypeList = false }) => {
  const { name } = path[path.length - 1];
  const first = /** @type {PathEntry} */ (path.find((entry) => entry.name === name));

  if (path.lastIndexOf(first) < path.length - 1 && isObject(item)) {
    const { name: itemName } = /** @type {Record<string, any>} */ (item);

    setFirstKeyPath(
      context,
      getItemKeyPath(itemName, context.typedKeyPath, isTypeList),
      getItemKeyPath(itemName, first.listKeyPath, first.isTypeList),
    );
  }
};

/**
 * Replace the includes in a list of fields or variable types, at any depth, with the items of the
 * fieldsets. The items get copies, as the rest of the configuration is prepared in place, e.g. the
 * Image fields expanded.
 * @param {any} items Fields or variable types, whose own lists are replaced in place.
 * @param {ExpansionArgs} args Arguments.
 * @returns {any} List without includes, or the value as is if it’s not a list, which has been
 * reported against the JSON schema.
 */
const expandItems = (items, args) => {
  if (!Array.isArray(items)) {
    return items;
  }

  const { path = [], level = 0, holder, isFieldset = false, isTypeList = false } = args;
  const { state, status, collectors, groupProps } = args;

  return items.flatMap((rawItem) => {
    let item = isFieldset ? fitIncludedItem(rawItem, holder) : rawItem;

    if (isFieldsetInclude(item)) {
      return expandItems(structuredClone(getFieldset(item, args)), {
        ...args,
        path: [
          ...path,
          {
            name: item.include,
            maxDepth: item.max_depth,
            level,
            listKeyPath: args.context.typedKeyPath,
            isTypeList,
          },
        ],
        isFieldset: true,
        groupProps: getIncludeGroupProps(item) ?? groupProps,
      });
    }

    // Marked before the item is tracked by identity below
    if (groupProps && isObject(item)) {
      item = { ...item, ...groupProps };
    }

    countItem(args);

    if (isFieldset) {
      locateItem(item, args);
    }

    // The groups of a field or variable type are turned into its `fields` before anything looks
    // into them. An SEO or Image field’s `fields` option is a list of properties
    if (isObject(item) && (isTypeList || PARENT_FIELD_TYPES.includes(item.widget))) {
      flattenFieldGroups(item, getChildContext(item, args), collectors);
    }

    if (isObject(item)) {
      state.hasConditions ||= hasCondition(/** @type {any} */ (item));

      if (isRepeated(path)) {
        state.repeated.add(item);
      }
    }

    if (!checkIncludedType(item, args)) {
      return [];
    }

    // A variable type has subfields whether or not it has the `widget` option. The `fields` option
    // of any other field type isn’t a list of subfields: an Image field’s one lists the properties
    // of the image, and a custom type can use it for anything
    if (isObject(item) && (isTypeList || FIELD_HOLDER_TYPES.includes(item.widget))) {
      const removedFields = expandChildren(item, args);

      if (!removedFields) {
        status.isLimited = true;
        status.removed.add(item.name);

        return [];
      }

      if (isTypeList) {
        status.removedFields.set(item.name, removedFields);
      }
    }

    return [item];
  });
};

/**
 * Replace the includes in the fields of the collections, collection files and singletons with the
 * items of the fieldsets, then remove the `fieldsets` option, in place, so everything that reads
 * the configuration from there only finds fields.
 * @param {CmsConfig} cmsConfig Configuration, cleared of its empty values. It must be a copy of the
 * one given by the user.
 * @param {ConfigParserCollectors} [collectors] Collectors. If omitted, errors aren’t reported, as
 * for the public part of a configuration, whose fieldsets may be in the private configuration file.
 */
export const expandConfigFieldsets = (cmsConfig, collectors) => {
  const config = /** @type {Record<string, any>} */ (cmsConfig);
  // Anything but a map has been reported against the JSON schema
  const fieldsets = isObject(config.fieldsets) ? config.fieldsets : {};

  /** @type {ExpansionState} */
  const state = {
    recursiveNames: getRecursiveNames(fieldsets),
    count: 0,
    isTooLarge: false,
    reported: new Set(),
    repeated: new WeakSet(),
    hasConditions: false,
  };

  forEachFieldHolder(config, (holder, context) => {
    if ('fields' in holder) {
      holder.fields = expandItems(holder.fields, {
        fieldsets,
        state,
        status: createStatus(),
        context,
        collectors,
      });
    }
  });

  delete config.fieldsets;
};
