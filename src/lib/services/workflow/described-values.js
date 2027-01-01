/*
 * Whether the editor shows a value, going by the configuration, shape and type included. Unlike the
 * check made when a revision is restored, which keeps whatever it can’t judge, this one takes a
 * value that doesn’t have the shape its field holds as one the editor can’t show, and one of a
 * control the CMS knows nothing about as one it may not show.
 */

import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { isFieldMultiple } from '$lib/services/contents/entry/fields';
import { getTopLevelKey } from '$lib/services/contents/entry/key-paths';
import { BUILTIN_FIELD_TYPES } from '$lib/services/contents/fields';
import { getCodeKeys } from '$lib/services/contents/fields/code/helpers';
import { getMapKeyField } from '$lib/services/contents/fields/list/map';
import { getTypeSubFields } from '$lib/services/contents/fields/list/subfields';
import { isPlainObject } from '$lib/services/utils/object';
import { isShownValue } from '$lib/services/workflow/shown-values';

/**
 * @import { FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * How the editor shows a value: as it is, not at all or as something else, or possibly not in full,
 * which is the case with a control the CMS knows nothing about.
 * @typedef {'shown' | 'unshown' | 'partial'} Visibility
 */

/**
 * A value to be checked.
 * @typedef {object} Target
 * @property {string[]} segments Segments of the key path.
 * @property {any} value Value.
 * @property {FlattenedEntryContent} content Content, which tells the variable types.
 * @property {InternalLocaleCode} locale Locale of the content.
 */

/**
 * Check whether a value is an empty list or object, which stands for one without items or
 * properties. `isPlaceholder()` isn’t used, as it takes a `Map`, `Set` or `Date` for one too.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
export const isEmptyContainer = (value) =>
  (Array.isArray(value) || isPlainObject(value)) && !Object.keys(value).length;

/**
 * Get the visibility of a value the editor either shows or doesn’t.
 * @param {boolean} shown Whether it’s shown.
 * @returns {Visibility} Visibility.
 */
const shownIf = (shown) => (shown ? 'shown' : 'unshown');

/**
 * Check whether a value is a single one, not an empty list or object placeholder.
 * @param {Target} target Target.
 * @param {number} length Number of segments the value’s key path has to have.
 * @returns {boolean} Result.
 */
const isScalarAt = ({ segments, value }, length) =>
  segments.length === length && !isEmptyContainer(value);

/**
 * Check whether the CMS knows nothing about the control of a field: one of a custom or unknown
 * type, which can take the place of a built-in one.
 * @param {any} field Field configuration.
 * @returns {boolean} Result.
 */
const isOpaque = ({ widget = 'string' }) =>
  customFieldTypeRegistry.has(widget) ||
  !(/** @type {string[]} */ (BUILTIN_FIELD_TYPES).includes(widget));

/**
 * Check whether an object, which is the value of an Object field or a List field item, is described
 * from the given segment on.
 * @param {any} field Field configuration having `fields` or `types`.
 * @param {Target} target Target.
 * @param {number} index Index of the property name in the segments.
 * @returns {Visibility} Result.
 */
const isDescribedProperty = (field, target, index) => {
  const { segments, content } = target;
  const { types, typeKey = 'type' } = field;
  const name = segments[index];
  let { fields } = field;

  if (types) {
    const typeKeyPath = [...segments.slice(0, index), typeKey].join('.');
    const typeName = Object.hasOwn(content, typeKeyPath) ? content[typeKeyPath] : undefined;

    // Neither the editor nor the board shows the properties of an item of an unknown type
    fields = getTypeSubFields(types, typeName);

    if (!fields) {
      return 'unshown';
    }

    if (name === typeKey) {
      return shownIf(isScalarAt(target, index + 1));
    }
  }

  // The configuration doesn’t tell what an Object field without subfields holds
  if (!fields) {
    return 'partial';
  }

  const subField = fields.find((/** @type {Field} */ item) => item.name === name);

  // eslint-disable-next-line no-use-before-define
  return subField ? isDescribedField(subField, target, index + 1) : 'unshown';
};

/**
 * Check whether a value in a List field is described.
 * @param {any} field List field configuration.
 * @param {Target} target Target.
 * @param {number} index Index of the item index in the segments.
 * @returns {Visibility} Result.
 */
const isDescribedItem = (field, target, index) => {
  const { segments, value } = target;
  const { field: singleField, fields, types } = field;

  if (!/^\d+$/.test(segments[index])) {
    return 'unshown';
  }

  if (singleField) {
    // eslint-disable-next-line no-use-before-define
    return isDescribedField(singleField, target, index + 1);
  }

  if (!fields && !types) {
    return shownIf(isScalarAt(target, index + 1));
  }

  if (segments.length === index + 1) {
    return shownIf(isEmptyContainer(value));
  }

  // The property holding the key of a map stored as a list is the CMS’s own
  if (segments[index + 1] === getMapKeyField(field)) {
    return shownIf(isScalarAt(target, index + 2));
  }

  return isDescribedProperty(field, target, index + 1);
};

/**
 * Check whether the value at or under a field’s key path is described.
 * @param {any} field Field configuration.
 * @param {Target} target Target.
 * @param {number} index Number of segments leading to the field.
 * @returns {Visibility} Result.
 */
const isDescribedField = (field, target, index) => {
  const { segments, value, content, locale } = target;
  const { widget = 'string' } = field;

  if (isOpaque(field)) {
    return 'partial';
  }

  const isOwnValue = segments.length === index;

  if (['object', 'list', 'keyvalue'].includes(widget)) {
    if (isOwnValue) {
      // `null` is an object not added yet
      return shownIf(value === null || isEmptyContainer(value));
    }

    if (widget === 'object') {
      return isDescribedProperty(field, target, index);
    }

    if (widget === 'list') {
      return isDescribedItem(field, target, index);
    }

    // A list in place of the pairs. A map with a key like that of a list item has a placeholder
    const isList =
      /^\d+$/.test(segments[index]) && !Object.hasOwn(content, segments.slice(0, index).join('.'));

    // Written out in the input, whatever the type
    return shownIf(!isList && isScalarAt(target, index + 1));
  }

  const multiple = isFieldMultiple(field);

  if (isOwnValue) {
    if (multiple) {
      // Anything but a list is left out
      return shownIf(
        isEmptyContainer(value) ? Array.isArray(value) : value === null || value === '',
      );
    }

    return shownIf(!isEmptyContainer(value) && isShownValue(field, value, locale));
  }

  if (widget === 'code') {
    const keys = getCodeKeys(field);

    return shownIf(
      !!keys &&
        [keys.code, keys.lang].includes(segments[index]) &&
        isScalarAt(target, index + 1) &&
        isShownValue(field, value, locale),
    );
  }

  return shownIf(
    multiple &&
      /^\d+$/.test(segments[index]) &&
      isScalarAt(target, index + 1) &&
      isShownValue(field, value, locale),
  );
};

/**
 * Check how the editor shows the value at a key path, going by the configuration. Whether a field
 * is hidden altogether, as with a Hidden field or a condition, isn’t considered.
 * @param {object} args Arguments.
 * @param {Field[]} args.fields Field list of the entry.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @param {any} args.value Value.
 * @param {FlattenedEntryContent} args.content Content, which tells the variable types.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @returns {Visibility} Result.
 */
export const getValueVisibility = ({ fields, keyPath, value, content, locale }) => {
  const field = fields.find(({ name }) => name === getTopLevelKey(keyPath));

  return field
    ? isDescribedField(field, { segments: keyPath.split('.'), value, content, locale }, 1)
    : 'unshown';
};
