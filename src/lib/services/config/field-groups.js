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
 * Move the fields of a holder’s field groups to its `fields` option, in place, and keep the groups
 * themselves, without their fields, as `_fieldGroups`. Each field is marked with the name of its
 * group, and gets the group’s `readonly` option, which it can’t opt out of. A group with an
 * invalid or duplicate name is reported and left out along with its fields. A holder that has both
 * options keeps its `fields`, and the groups are reported and dropped. Groups that aren’t a list
 * are dropped too, as the JSON schema has reported them.
 * @param {Record<string, any>} holder Collection, collection file, singleton or index file.
 * @param {ConfigParserContext} context Context of the holder, for the error messages.
 * @param {ConfigParserCollectors} collectors Collectors.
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

  if ('fields' in holder) {
    addMessage({ strKey: 'field_groups_with_fields', context, collectors });

    return;
  }

  /** @type {(Field & FieldGroupMemberProps)[]} */
  const fields = [];
  /** @type {FieldGroupInfo[]} */
  const fieldGroups = [];

  // A group that isn’t an object or has no list of fields has been reported against the JSON schema
  forEachNamedItem(
    { items: groups, strKeyBase: 'field_group_name', collectors },
    () => context,
    (/** @type {FieldGroup} */ group) => {
      const { name, label, fields: groupFields, hidden = false, readonly = false } = group;

      fieldGroups.push({ name, label: label || name, hidden, readonly });

      if (!Array.isArray(groupFields)) {
        return;
      }

      // A field is copied before it’s marked, as a YAML alias can share it with another list
      groupFields.forEach((field) => {
        fields.push(
          isObject(field)
            ? {
                ...field,
                ...(readonly ? { readonly: true } : {}),
                _fieldGroup: name,
                ...(hidden ? { _fieldGroupHidden: true } : {}),
              }
            : field,
        );
      });
    },
  );

  holder.fields = fields;
  holder._fieldGroups = fieldGroups;
};

/**
 * Move the fields of the field groups in a configuration to the `fields` option of their holders,
 * in place, so everything that reads the configuration finds fields there. The fieldsets, SEO
 * fields and Image fields have to be expanded by then, within the groups, as an include in a group
 * becomes fields of that group.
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
