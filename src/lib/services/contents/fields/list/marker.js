import { getListItemKeyPaths, hasChildKeyPaths } from '$lib/services/contents/entry/key-paths';
import { INTERNAL_PROP_PREFIX } from '$lib/services/contents/fields/internal-props';

/**
 * @import { FlattenedEntryContent } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Mark on the list item a field belongs to.
 * @typedef {object} ListItemMarker
 * @property {() => FieldKeyPath | undefined} locate Get the current key path of the field, or
 * `undefined` if the item has been removed.
 * @property {() => void} remove Remove the mark once the field no longer has to be found.
 */

/**
 * Mark the list item the given field belongs to, so the field can still be found after a while,
 * e.g. once a file has been processed, as its key path changes when the items are added, removed or
 * reordered in the meantime. The mark is an internal property, which goes along with the item and
 * is never saved. A field that doesn’t belong to any list keeps its key path.
 * @param {() => FlattenedEntryContent} getValueMap Function to get the live values of the locale.
 * @param {FieldKeyPath} keyPath Key path of the field, e.g. `gallery.0.src`.
 * @returns {ListItemMarker} Marker.
 */
export const markListItem = (getValueMap, keyPath) => {
  const { itemKeyPath } = getListItemKeyPaths(keyPath).at(-1) ?? {};

  // Only an object can be marked, unlike a file path in a list
  if (!itemKeyPath || !hasChildKeyPaths(getValueMap(), itemKeyPath)) {
    return {
      // eslint-disable-next-line jsdoc/require-jsdoc
      locate: () => keyPath,
      // eslint-disable-next-line jsdoc/require-jsdoc
      remove: () => undefined,
    };
  }

  const suffix = `.${INTERNAL_PROP_PREFIX}marker_${crypto.randomUUID()}`;
  /**
   * Get the key paths of the mark. There are several if the item has been duplicated, with the
   * original one first.
   * @returns {FieldKeyPath[]} Key paths.
   */
  const getMarks = () => Object.keys(getValueMap()).filter((key) => key.endsWith(suffix));

  getValueMap()[`${itemKeyPath}${suffix}`] = true;

  return {
    // eslint-disable-next-line jsdoc/require-jsdoc
    locate: () => {
      const [mark] = getMarks();

      return mark && `${mark.slice(0, -suffix.length)}${keyPath.slice(itemKeyPath.length)}`;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    remove: () => {
      const valueMap = getValueMap();

      getMarks().forEach((key) => {
        delete valueMap[key];
      });
    },
  };
};
