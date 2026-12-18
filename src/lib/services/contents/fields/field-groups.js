/**
 * @import { FieldGroupMemberProps } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Check whether a field belongs to a hidden field group, which leaves it out of the editor, the
 * preview and validation.
 * @param {Field | undefined} fieldConfig Field configuration. Only a top-level field can belong to
 * a group.
 * @returns {boolean} Result.
 */
export const isInHiddenFieldGroup = (fieldConfig) =>
  /** @type {FieldGroupMemberProps | undefined} */ (fieldConfig)?._fieldGroupHidden === true;

/**
 * Leave out the fields of the hidden field groups from a list of top-level fields, for the editor
 * and the preview.
 * @param {Field[]} fields Fields.
 * @returns {Field[]} Fields that are shown.
 */
export const getShownFields = (fields) => fields.filter((field) => !isInHiddenFieldGroup(field));
