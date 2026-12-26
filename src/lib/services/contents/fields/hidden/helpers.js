import { getField } from '$lib/services/contents/entry/fields';
import { getAncestorKeyPaths } from '$lib/services/contents/entry/key-paths';

/**
 * @import { GetFieldArgs } from '$lib/types/private';
 * @import { FieldKeyPath, HiddenField } from '$lib/types/public';
 */

/**
 * Find the Hidden field the given key path belongs to. A Hidden field takes a value of any shape,
 * and an object or array value is flattened into key paths below the field’s own, like `tags.0`,
 * which no field configuration describes, so look for the field along the key path from the top.
 * @param {GetFieldArgs} args Arguments.
 * @returns {{ fieldConfig: HiddenField, keyPath: FieldKeyPath } | undefined} The field and its key
 * path, or `undefined` if the key path doesn’t belong to a Hidden field.
 */
export const findHiddenField = ({ keyPath, ...getFieldArgs }) => {
  const result = [...getAncestorKeyPaths(keyPath), keyPath]
    .map((_keyPath) => ({
      fieldConfig: getField({ ...getFieldArgs, keyPath: _keyPath }),
      keyPath: _keyPath,
    }))
    .find(({ fieldConfig }) => fieldConfig?.widget === 'hidden');

  return /** @type {{ fieldConfig: HiddenField, keyPath: FieldKeyPath } | undefined} */ (result);
};
