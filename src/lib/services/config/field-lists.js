import { isObject } from '@sveltia/utils/object';

import { PARENT_FIELD_TYPES } from '$lib/services/contents/fields';

/**
 * Replace the fields in the given list, at any depth, in place. The subfields of a replaced field
 * are looked at as well, so an SEO or Image field can be expanded into an Object field holding
 * others. The configuration can be as the user wrote it: anything but an object is skipped.
 * @param {any} fields Field list. Ignored if it’s not an array.
 * @param {(field: Record<string, any>) => Record<string, any>} replace Function to get the field
 * to put in place of each one, which is the same field if there’s nothing to replace.
 * @param {(field: Record<string, any>) => void} [onParent] Function called with each List and
 * Object field once its subfields have been replaced.
 */
export const replaceFields = (fields, replace, onParent) => {
  if (!Array.isArray(fields)) {
    return;
  }

  fields.forEach((originalField, index) => {
    if (!isObject(originalField)) {
      return;
    }

    const field = replace(originalField);

    fields[index] = field;

    if (!PARENT_FIELD_TYPES.includes(field.widget)) {
      return;
    }

    // A single subfield is replaced in the field itself
    if (isObject(field.field)) {
      const subfields = [field.field];

      replaceFields(subfields, replace, onParent);
      [field.field] = subfields;
    }

    replaceFields(field.fields, replace, onParent);

    if (Array.isArray(field.types)) {
      field.types.forEach((type) => replaceFields(type?.fields, replace, onParent));
    }

    onParent?.(field);
  });
};
