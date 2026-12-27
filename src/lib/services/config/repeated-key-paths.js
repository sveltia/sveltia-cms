/**
 * Where the fields of a repeated fieldset first appear. A fieldset that includes itself is expanded
 * at every depth before the configuration is checked, so a mistake in one of its fields is found
 * once per depth. Locating the messages at the first occurrence makes them the same, and the
 * collectors, which are sets, keep one.
 */

import { isObject } from '@sveltia/utils/object';

/**
 * @import { ConfigParserContext } from '$lib/types/private';
 */

/**
 * Key paths of the first occurrences, keyed by the key path of the repeated field, for each
 * collection, index file, collection file or singleton. A configuration is copied before it’s
 * checked, so nothing is left from an earlier check.
 * @type {WeakMap<object, Map<string, string>>}
 */
const firstKeyPaths = new WeakMap();
/**
 * Regular expression matching the last segment of a typed key path: a field name, the `*` standing
 * for a list item, or the name of a variable type, e.g. `<box>`.
 */
const LAST_SEGMENT_REGEX = /(?:\.[^.<]*|<[^>]*>)$/;

/**
 * Get what holds the fields the context is about. An index file without fields of its own uses the
 * collection’s ones.
 * @param {ConfigParserContext} context Context.
 * @returns {any} Collection, index file, collection file, singleton or companion file, if any.
 */
const getHolder = ({ collection, collectionFile, companionFile, isIndexFile }) => {
  const { index_file: indexFile } = /** @type {any} */ (collection ?? {});

  return (
    collectionFile ??
    companionFile ??
    // The field groups are moved to the `fields` option later
    (isIndexFile && (indexFile?.fields || indexFile?.field_groups) ? indexFile : collection)
  );
};

/**
 * Remember where a repeated field or variable type first appears.
 * @param {ConfigParserContext} context Context.
 * @param {string} keyPath Typed key path of the repeated field.
 * @param {string} firstKeyPath Typed key path of its first occurrence, which is shorter.
 */
export const setFirstKeyPath = (context, keyPath, firstKeyPath) => {
  const holder = getHolder(context);
  const keyPaths = firstKeyPaths.get(holder) ?? new Map();

  keyPaths.set(keyPath, firstKeyPath);
  firstKeyPaths.set(holder, keyPaths);
};

/**
 * Get the key path to report a problem in a field with.
 * @param {ConfigParserContext} context Context.
 * @returns {string | undefined} Typed key path in the context, with that of the first occurrence in
 * place of a repeated field, or of the field it’s in.
 */
export const getFirstKeyPath = (context) => {
  const { typedKeyPath } = context;
  const holder = getHolder(context);
  const keyPaths = isObject(holder) ? firstKeyPaths.get(holder) : undefined;

  if (!typedKeyPath || !keyPaths) {
    return typedKeyPath;
  }

  /** @type {string} */
  let result = typedKeyPath;
  let prefix = result;

  // Look for the innermost repeated field, then start over, as the one found can be in another
  while (prefix) {
    const firstKeyPath = keyPaths.get(prefix);

    if (firstKeyPath === undefined) {
      const shorter = prefix.replace(LAST_SEGMENT_REGEX, '');

      prefix = shorter === prefix ? '' : shorter;
    } else {
      result = `${firstKeyPath}${result.slice(prefix.length)}`;
      prefix = result;
    }
  }

  return result;
};
