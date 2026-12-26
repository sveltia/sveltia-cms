import { isObject } from '@sveltia/utils/object';

import { forEachFieldHolder } from '$lib/services/config/field-holders';
import { forEachNamedItem } from '$lib/services/config/parser/utils/named-items';
import { addMessage } from '$lib/services/config/parser/utils/validator';

/**
 * @import {
 * ConfigParserCollectors,
 * ConfigParserContext,
 * FieldGroupInfo,
 * FieldGroupMemberProps,
 * } from '$lib/types/private';
 * @import { CmsConfig, Field, FieldGroup } from '$lib/types/public';
 */

/**
 * Get the properties a field gets from its field group. A field can’t opt out of the group’s
 * `readonly` option.
 * @param {FieldGroup} group Field group.
 * @returns {FieldGroupMemberProps & { readonly?: true }} Properties.
 */
const getMemberProps = ({ name, hidden, readonly }) => ({
  ...(readonly ? { readonly: true } : {}),
  _fieldGroup: name,
  ...(hidden ? { _fieldGroupHidden: true } : {}),
});

/**
 * Get the properties an include in a field group has been marked with, which the items it’s
 * replaced with get in its place.
 * @param {Record<string, any>} include Include.
 * @returns {Record<string, any> | undefined} Properties, or `undefined` if the include isn’t in a
 * group.
 */
export const getIncludeGroupProps = (include) =>
  '_fieldGroup' in include
    ? Object.fromEntries(
        ['_fieldGroup', '_fieldGroupHidden', 'readonly']
          .filter((key) => key in include)
          .map((key) => [key, include[key]]),
      )
    : undefined;

/**
 * Add the fields of a field group to a list of fields, marked with the group’s properties, and the
 * group itself, without its fields, to a list of groups.
 * @param {FieldGroup} group Field group with a valid name.
 * @param {object} lists Lists to add to.
 * @param {(Field & FieldGroupMemberProps)[]} lists.fields Fields.
 * @param {FieldGroupInfo[]} lists.fieldGroups Field groups.
 */
export const mergeFieldGroup = (group, { fields, fieldGroups }) => {
  const { name, label, fields: groupFields, hidden = false, readonly = false } = group;

  fieldGroups.push({ name, label: label || name, hidden, readonly });

  // Anything but a list has been reported against the JSON schema
  if (!Array.isArray(groupFields)) {
    return;
  }

  // A field is copied before it’s marked, as a YAML alias can share it with another list
  groupFields.forEach((field) => {
    fields.push(isObject(field) ? { ...field, ...getMemberProps(group) } : field);
  });
};

/**
 * Move the fields of a holder’s field groups to its `fields` option, in place, and keep the groups
 * themselves, without their fields, as `_fieldGroups`. Each field is marked with the name of its
 * group, and gets the group’s `readonly` option. A group with an invalid or duplicate name is
 * reported and left out along with its fields. A holder that has both options keeps its `fields`,
 * and the groups are reported and dropped. Groups that aren’t a list are dropped too, as the JSON
 * schema has reported them.
 * @param {Record<string, any>} holder Collection, collection file, singleton, index file, List or
 * Object field, or variable type.
 * @param {ConfigParserContext} context Context of the holder, for the error messages.
 * @param {ConfigParserCollectors} [collectors] Collectors. If omitted, errors aren’t reported.
 */
export const flattenFieldGroups = (holder, context, collectors) => {
  if (!('field_groups' in holder)) {
    return;
  }

  const { field_groups: groups } = holder;

  delete holder.field_groups;

  // Anything but a list has been reported against the JSON schema
  if (!Array.isArray(groups)) {
    return;
  }

  const reporter =
    collectors ??
    /** @type {ConfigParserCollectors} */ ({ errors: new Set(), warnings: new Set() });

  if ('fields' in holder) {
    addMessage({ strKey: 'field_groups_with_fields', context, collectors: reporter });

    return;
  }

  /** @type {(Field & FieldGroupMemberProps)[]} */
  const fields = [];
  /** @type {FieldGroupInfo[]} */
  const fieldGroups = [];

  // A group that isn’t an object or has no list of fields has been reported against the JSON schema
  forEachNamedItem(
    { items: groups, strKeyBase: 'field_group_name', collectors: reporter },
    () => context,
    (/** @type {FieldGroup} */ group) => {
      mergeFieldGroup(group, { fields, fieldGroups });
    },
  );

  holder.fields = fields;
  holder._fieldGroups = fieldGroups;
};

/**
 * Move the fields of the top-level field groups in a configuration to the `fields` option of their
 * holders, in place, so everything that reads the configuration finds fields there. The groups of
 * List and Object fields and variable types are moved as the fieldsets are expanded. The
 * fieldsets, SEO fields and Image fields have to be expanded by then, within the groups, as an
 * include in a group becomes fields of that group.
 * @param {CmsConfig} cmsConfig Configuration. It must be a copy of the one given by the user.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const flattenConfigFieldGroups = (cmsConfig, collectors) => {
  // The groups of a holder are removed before they would be visited, so a group that has groups of
  // its own, which the JSON schema has reported, isn’t flattened
  forEachFieldHolder(cmsConfig, (holder, context) => {
    flattenFieldGroups(holder, context, collectors);
  });
};
