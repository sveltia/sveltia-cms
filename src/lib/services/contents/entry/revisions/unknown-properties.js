import { getTopLevelKey } from '$lib/services/contents/entry/key-paths';
import { getTypeSubFields } from '$lib/services/contents/fields/list/subfields';
import { isValueEmpty } from '$lib/services/utils/object';

/**
 * @import { FlattenedEntryContent } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Check if a field describes the value at a key path in an object or list. A value whose shape the
 * configuration doesn’t tell, e.g. a pair of a KeyValue field, or an item of a variable type that
 * is gone, counts as described, as there is no telling whether it’s still in use.
 * @param {object} args Arguments.
 * @param {any} args.field Top-level field the value is in.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @param {FlattenedEntryContent} args.content Content, which tells the variable types.
 * @returns {boolean} Result.
 */
const isDescribed = ({ field, keyPath, content }) => {
  const segments = keyPath.split('.');
  // Field configuration of the value the segments so far lead to
  let current = field;

  for (let i = 1; i < segments.length; i += 1) {
    const isItem = current.widget === 'list' && /^\d+$/.test(segments[i]);

    if (current.widget !== 'object' && !isItem) {
      return true;
    }

    if (isItem && current.field) {
      current = current.field;
    } else {
      const { types, typeKey = 'type' } = current;
      let { fields } = current;

      if (types) {
        const typeKeyPath = [...segments.slice(0, isItem ? i + 1 : i), typeKey].join('.');
        const typeFields = getTypeSubFields(types, content[typeKeyPath]);

        if (!typeFields || keyPath === typeKeyPath) {
          return true;
        }

        fields = typeFields;
      }

      if (!fields) {
        return true;
      }

      if (isItem) {
        // An item of a list without a single subfield is an object made of the list’s subfields
        current = { widget: 'object', fields };
      } else {
        current = fields.find((/** @type {Field} */ { name }) => name === segments[i]);

        if (!current) {
          return false;
        }
      }
    }
  }

  return true;
};

/**
 * Get the top-level field the value at a key path is in. A value without one is listed apart from
 * the others, as one no field holds, in the Review dialog.
 * @param {Field[]} fields Field list of the entry.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {Field | undefined} Field.
 */
export const getTopLevelField = (fields, keyPath) =>
  fields.find(({ name }) => name === getTopLevelKey(keyPath));

/**
 * Get a key path without the list indexes, to tell which property of an item it’s for.
 * @param {FieldKeyPath} keyPath Key path, e.g. `authors.0.twitter`.
 * @returns {string} Property, e.g. `authors.twitter`.
 */
const getPropertyPath = (keyPath) =>
  keyPath
    .split('.')
    .filter((segment) => !/^\d+$/.test(segment))
    .join('.');

/**
 * Remove the properties of objects and list items that no subfield describes from the content of a
 * locale. A property the current entry has is kept, as it’s still in use in the file, though not in
 * the configuration, and so is one under a top-level property no field describes.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content to restore, modified in place.
 * @param {FlattenedEntryContent} args.currentContent Current content of the locale.
 * @param {Field[]} args.fields Field list of the entry.
 * @returns {string[]} Names of the removed properties that had a value, without list indexes.
 */
export const dropUnknownProperties = ({ content, currentContent, fields }) => {
  const currentProperties = new Set(Object.keys(currentContent).map(getPropertyPath));
  /** @type {Set<string>} */
  const dropped = new Set();

  Object.keys(content)
    .filter((keyPath) => {
      const field = fields.find(({ name }) => name === getTopLevelKey(keyPath));

      return (
        field &&
        !isDescribed({ field, keyPath, content }) &&
        !currentProperties.has(getPropertyPath(keyPath))
      );
    })
    .forEach((keyPath) => {
      if (!isValueEmpty(content[keyPath])) {
        dropped.add(getPropertyPath(keyPath));
      }

      delete content[keyPath];
    });

  return [...dropped];
};
