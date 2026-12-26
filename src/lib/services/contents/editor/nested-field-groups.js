/**
 * Field groups of Object fields, List items and rich text editor components, shown as tabs within
 * them. The selected group is kept in the draft, keyed by the key path of the object or item, or
 * the key path prefix of the component. See `field-groups.svelte.js` for the top-level ones.
 */

import { customComponentRegistry } from '$lib/services/api/registries';
import { getContentByPrefix } from '$lib/services/contents/entry/key-paths';
import { getFieldNodes } from '$lib/services/contents/fields/condition';
import { getShownFieldGroups } from '$lib/services/contents/fields/field-groups';
import { getCustomComponentName } from '$lib/services/contents/fields/rich-text/components/definitions';

/**
 * @import {
 * EntryDraft,
 * FieldGroupInfo,
 * FieldGroupMemberProps,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * An object, list item or component along a key path whose fields are grouped, with the group the
 * next field on the path belongs to.
 * @typedef {object} FieldGroupLevel
 * @property {string} key Key path of the object or item, or key path prefix of the component.
 * @property {string} [type] Variable type name of the object or item.
 * @property {FieldGroupInfo[]} groups Shown groups.
 * @property {string} name Group of the next field.
 */

/**
 * Get the group selected in an object, list item or component: the one the user last selected, or
 * the first one.
 * @param {Pick<EntryDraft, 'fieldGroupSelections'> | null | undefined} draft Entry draft.
 * @param {string} key Key path of the object or item, or key path prefix of the component.
 * @param {FieldGroupInfo[]} groups Shown groups.
 * @param {string} [type] Variable type name of the object or item.
 * @returns {FieldGroupInfo | undefined} Group, or `undefined` if the fields aren’t grouped.
 */
export const getSelectedNestedGroup = (draft, key, groups, type) => {
  const selectedName = draft?.fieldGroupSelections?.[key]?.[type ?? ''];

  return groups.find(({ name }) => name === selectedName) ?? groups[0];
};

/**
 * Select a group in an object, list item or component.
 * @param {Pick<EntryDraft, 'fieldGroupSelections'> | null | undefined} draft Entry draft.
 * @param {string} key Key path of the object or item, or key path prefix of the component.
 * @param {string} name Group name.
 * @param {string} [type] Variable type name of the object or item.
 */
export const selectNestedGroup = (draft, key, name, type) => {
  const selections = draft?.fieldGroupSelections;

  // Writing the same value again would update everything that reads it
  if (selections && selections[key]?.[type ?? ''] !== name) {
    // The other types keep theirs, as the item can have another type in another locale
    selections[key] = { ...selections[key], [type ?? '']: name };
  }
};

/**
 * Get the groups of an object, list item or component that have an invalid field at or below them,
 * including the fields of the rich text editor components nested in them.
 * @param {Pick<EntryDraft, 'validities'> | null | undefined} draft Entry draft.
 * @param {object} args Arguments.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {string} args.key Key path of the object or item, or key path prefix of the component.
 * @param {Field[]} args.fields Fields of the object, item or component.
 * @returns {string[]} Group names, each listed once.
 */
export const getNestedInvalidGroupNames = (draft, { locale, key, fields }) => {
  const validityMap = draft?.validities[locale] ?? {};
  const prefix = key.endsWith(':') ? key : `${key}.`;

  // Only read the validity of the fields below, so another field doesn’t update the result
  const names = Object.keys(validityMap)
    .filter((keyPath) => keyPath.startsWith(prefix) && validityMap[keyPath]?.valid === false)
    .map((keyPath) => {
      const [name] = keyPath.slice(prefix.length).split(/[.:]/);
      const field = fields.find((item) => item.name === name);

      return /** @type {FieldGroupMemberProps | undefined} */ (field)?._fieldGroup;
    });

  return [...new Set(/** @type {string[]} */ (names.filter(Boolean)))];
};

/**
 * Get the grouped holders along a key path within the given fields.
 * @param {Field[]} fields Fields the key path starts from.
 * @param {Record<string, any>} valueMap Values of those fields, to resolve variable types.
 * @param {FieldKeyPath} keyPath Key path.
 * @param {string} keyPrefix Prefix of the keys of the holders, for a component.
 * @returns {FieldGroupLevel[]} Holders.
 */
const getLevelsWithin = (fields, valueMap, keyPath, keyPrefix) => {
  const nodes = getFieldNodes(
    {
      fields,
      // eslint-disable-next-line jsdoc/require-jsdoc
      read: () => valueMap,
    },
    keyPath,
  );

  return nodes.slice(1).flatMap(({ field, scopes }, index) => {
    const parent = /** @type {any} */ (nodes[index].field);
    const scope = /** @type {typeof scopes[number]} */ (scopes.at(-1));
    const type = parent.types?.find((/** @type {any} */ item) => item.fields === scope.fields);
    const groups = getShownFieldGroups(scope.fields, (type ?? parent)._fieldGroups);
    const name = /** @type {FieldGroupMemberProps} */ (field)._fieldGroup;

    // The single `field` of a List field isn’t in a group
    return !scope.single && name && groups.some((group) => group.name === name)
      ? [{ key: `${keyPrefix}${scope.prefix}`, type: type?.name, groups, name }]
      : [];
  });
};

/**
 * Get the objects, list items and components along a key path whose fields are grouped, from the
 * outermost one, leaving out the entry itself.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path, which can lead into rich text editor components, e.g.
 * `body:c12:image`.
 * @returns {FieldGroupLevel[]} Holders.
 */
export const getFieldGroupLevels = (draft, locale, keyPath) => {
  // After the field holding the component come pairs of an instance ID and a key path in it
  const segments = keyPath.split(':');

  const levels = getLevelsWithin(
    draft.fields ?? [],
    draft.currentValues?.[locale] ?? {},
    segments[0],
    '',
  );

  const extraValues = draft.extraValues?.[locale] ?? {};

  for (let index = 2; index < segments.length; index += 2) {
    const prefix = `${segments.slice(0, index).join(':')}:`;
    const componentName = getCustomComponentName(extraValues[`${prefix}__sc_component_name`]);

    const { fields = [], _fieldGroups: fieldGroups } = /** @type {any} */ (
      (componentName ? customComponentRegistry.get(componentName) : undefined) ?? {}
    );

    const path = segments[index];
    const [name] = path.split('.');
    const groups = getShownFieldGroups(fields, fieldGroups);

    const group = /** @type {FieldGroupMemberProps | undefined} */ (
      fields.find((/** @type {Field} */ field) => field.name === name)
    )?._fieldGroup;

    if (group && groups.some((item) => item.name === group)) {
      levels.push({ key: prefix, type: undefined, groups, name: group });
    }

    levels.push(...getLevelsWithin(fields, getContentByPrefix(extraValues, prefix), path, prefix));
  }

  return levels;
};

/**
 * Select the groups holding a field at every level, so it can be shown in the editor.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 */
export const revealNestedFieldGroups = ({ draft, locale, keyPath }) => {
  getFieldGroupLevels(draft, locale, keyPath).forEach(({ key, name, type }) => {
    selectNestedGroup(draft, key, name, type);
  });
};

/**
 * Select, in every object, list item and component with an invalid field, the first group with one,
 * unless the selected group has one, so the errors are shown.
 * @param {EntryDraft} draft Entry draft, just validated.
 * @param {object} [options] Options.
 * @param {InternalLocaleCode} [options.locale] Locale. All of them if omitted.
 * @param {string} [options.prefix] Only look at the fields with key paths starting with this, e.g.
 * those of a component.
 */
export const revealInvalidNestedFieldGroups = (draft, { locale, prefix = '' } = {}) => {
  /** @type {Map<string, FieldGroupLevel & { names: Set<string> }>} */
  const holders = new Map();

  Object.entries(draft.validities ?? {})
    .filter(([_locale]) => !locale || _locale === locale)
    .forEach(([_locale, validityMap]) => {
      Object.entries(validityMap)
        .filter(([keyPath, { valid }]) => !valid && keyPath.startsWith(prefix))
        .forEach(([keyPath]) => {
          getFieldGroupLevels(draft, _locale, keyPath).forEach((level) => {
            // The type can differ between the locales
            const id = JSON.stringify([level.key, level.type]);
            const holder = holders.get(id) ?? { ...level, names: new Set() };

            holder.names.add(level.name);
            holders.set(id, holder);
          });
        });
    });

  holders.forEach(({ key, type, groups, names }) => {
    const selected = getSelectedNestedGroup(draft, key, groups, type);

    if (!names.has(/** @type {FieldGroupInfo} */ (selected).name)) {
      selectNestedGroup(
        draft,
        key,
        /** @type {FieldGroupInfo} */ (groups.find((group) => names.has(group.name))).name,
        type,
      );
    }
  });
};
