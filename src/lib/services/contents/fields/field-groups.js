import { createFieldTreeCheck } from '$lib/services/contents/fields/field-tree-check';

/**
 * @import { FieldGroupInfo, FieldGroupMemberProps } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Check whether a field belongs to a hidden field group, which leaves it out of the editor, the
 * preview and validation.
 * @param {Field | undefined} fieldConfig Field configuration. A field nested in a List or Object
 * field, a variable type or an editor component can belong to a group of its own.
 * @returns {boolean} Result.
 */
export const isInHiddenFieldGroup = (fieldConfig) =>
  /** @type {FieldGroupMemberProps | undefined} */ (fieldConfig)?._fieldGroupHidden === true;

/**
 * Leave out the fields of the hidden field groups from a list of fields, for the editor and the
 * preview.
 * @param {Field[]} fields Fields.
 * @returns {Field[]} Fields that are shown.
 */
export const getShownFields = (fields) => fields.filter((field) => !isInHiddenFieldGroup(field));

/**
 * Get the field groups that are shown in the editor: those that aren’t hidden and have a field.
 * @param {Field[]} fields Fields the groups hold.
 * @param {FieldGroupInfo[] | undefined} groups Groups of the entry, object, list item or component.
 * @returns {FieldGroupInfo[]} Groups, or an empty list if the fields aren’t grouped.
 */
export const getShownFieldGroups = (fields, groups = []) => {
  const groupNames = getShownFields(fields).map(
    (field) => /** @type {FieldGroupMemberProps} */ (field)._fieldGroup,
  );

  return groups.filter(({ hidden, name }) => !hidden && groupNames.includes(name));
};

/**
 * Get the fields of a field group, or all of them if the fields aren’t grouped. The fields of a
 * hidden group are never included.
 * @param {Field[]} fields Fields.
 * @param {string} [name] Group name, or nothing if the fields aren’t grouped.
 * @returns {Field[]} Fields.
 */
export const getFieldsInGroup = (fields, name) => {
  const shownFields = getShownFields(fields);

  return name
    ? shownFields.filter(
        (field) => /** @type {FieldGroupMemberProps} */ (field)._fieldGroup === name,
      )
    : shownFields;
};

/**
 * Check whether the given fields are shown in tabs, or any object, list item or variable type
 * nested in them is.
 * @param {Field[]} fields Fields.
 * @param {FieldGroupInfo[]} [groups] Groups of the fields.
 * @returns {boolean} Result.
 */
export const hasFieldGroupTabs = (fields, groups) =>
  getShownFieldGroups(fields, groups).length > 1 ||
  getShownFields(fields).some((fieldConfig) => {
    const {
      field,
      fields: subFields,
      _fieldGroups: subGroups,
      types = [],
    } = /** @type {any} */ (fieldConfig);

    return (
      (field ? hasFieldGroupTabs([field]) : false) ||
      (subFields ? hasFieldGroupTabs(subFields, subGroups) : false) ||
      types.some((/** @type {any} */ type) =>
        hasFieldGroupTabs(type.fields ?? [], type._fieldGroups),
      )
    );
  });

/**
 * Check whether any of the given fields, or any field nested in them, is in a hidden field group,
 * so the callers don’t have to follow key paths for the sites that don’t use one.
 */
export const hasAnyHiddenGroup = createFieldTreeCheck(isInHiddenFieldGroup);
