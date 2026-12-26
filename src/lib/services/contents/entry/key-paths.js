import { isObject } from '@sveltia/utils/object';
import { escapeRegExp } from '@sveltia/utils/string';

import { isNumeric } from '$lib/services/utils/number';

/**
 * @import { FlattenedEntryContent } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Our internal representation of an entry is a flat map from key path to value, so anything that
 * needs the values *under* a key path — a list’s items, an object’s subfields, a multi-value
 * field’s entries — has to look them up by key path shape.
 *
 * Doing that with a scan is O(keys) per field, and the editor renders one component per field, so a
 * large entry ends up O(fields × keys) on every keystroke. The helpers here index each value map
 * once instead, keyed by the map object itself: the draft hands out a fresh snapshot per update, so
 * an index is built at most once per keystroke and shared by every field reading from it, then
 * garbage-collected with the snapshot.
 *
 * An index is therefore only valid while the map it was built from is left alone. A caller reading
 * a map it also mutates — a draft’s live content rather than a snapshot of it — has to pass the
 * `live` option, or it would keep getting the key paths the map had the first time it was read.
 */

/**
 * Turn a key path that may contain `*` wildcards into a regular expression source matching its
 * concrete key paths, where each wildcard stands for a list item index, e.g. `list\.\d+\.title`
 * for `list.*.title`. The source carries no anchors, so callers can add their own.
 * @param {FieldKeyPath} keyPath Key path that may contain wildcards.
 * @returns {string} Regular expression source.
 */
export const getWildcardKeyPathPattern = (keyPath) =>
  escapeRegExp(keyPath).replaceAll('\\*', '\\d+');

/**
 * Check whether a key path is the given root key path or sits under it. A plain `startsWith()`
 * check isn’t enough, as it would also match a sibling whose name merely begins with the root’s,
 * e.g. `tags` or `tagline` for `tag`.
 * @param {FieldKeyPath} keyPath Key path to check, e.g. `authors.0.name`.
 * @param {FieldKeyPath} root Root key path, e.g. `authors`.
 * @returns {boolean} Whether `keyPath` is `root` or one of its descendants.
 */
export const isKeyPathWithin = (keyPath, root) =>
  keyPath === root || keyPath.startsWith(`${root}.`);

/**
 * Get the name of the top-level field a key path belongs to, e.g. `blocks` for `blocks.0.title`.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {string} Field name.
 */
export const getTopLevelKey = (keyPath) => keyPath.split('.')[0];

/**
 * Get the key path of the object or list holding the value at the given key path.
 * @param {FieldKeyPath} keyPath Key path, e.g. `events.0.start`.
 * @returns {FieldKeyPath} Key path, e.g. `events.0`, or an empty string for a top-level key.
 */
export const getParentKeyPath = (keyPath) =>
  keyPath.slice(0, Math.max(keyPath.lastIndexOf('.'), 0));

/**
 * Get the key path of every object and list item the given key path belongs to, from the outermost
 * one, e.g. `blocks`, `blocks.0` and `blocks.0.meta` for `blocks.0.meta.id`.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {FieldKeyPath[]} Key paths, without the given one. Empty for a top-level key path.
 */
export const getAncestorKeyPaths = (keyPath) => {
  const segments = keyPath.split('.');

  return segments.slice(1).map((_segment, index) => segments.slice(0, index + 1).join('.'));
};

/**
 * Check whether any optional object the given key path is in has been removed, which is stored as
 * `null`, so the content has no place for the field.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
export const isInRemovedObject = (valueMap, keyPath) =>
  getAncestorKeyPaths(keyPath).some((ancestor) => valueMap[ancestor] === null);

/**
 * Get the list items the given key path belongs to, from the outermost one: each numeric segment
 * after the first is taken as the index of an item, e.g. `blocks.1` of the `blocks` list and
 * `blocks.1.images.0` of the `blocks.1.images` list for `blocks.1.images.0.alt`. The key path
 * itself is one if it ends with an index. A numeric segment may also be a key of an Object or
 * KeyValue field, or an index of a multi-value field, so a caller checks the field of the list if
 * it matters.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {{ listKeyPath: FieldKeyPath, itemKeyPath: FieldKeyPath }[]} Key paths of each list and
 * its item.
 */
export const getListItemKeyPaths = (keyPath) => {
  const segments = keyPath.split('.');

  return segments.flatMap((segment, index) => {
    if (!index || !isNumeric(segment)) {
      return [];
    }

    const listKeyPath = segments.slice(0, index).join('.');

    return [{ listKeyPath, itemKeyPath: `${listKeyPath}.${segment}` }];
  });
};

/**
 * Check whether the given value map holds any key path below the given one, e.g. `tags.0` for
 * `tags`, which tells whether an Object or List field has a value when there is none at its own key
 * path. Unlike {@link getKeysByPrefix}, it only tells whether there is a match, stopping at the
 * first one, and never builds or reads the index, so the map can change between calls.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
export const hasChildKeyPaths = (valueMap, keyPath) => {
  const prefix = `${keyPath}.`;

  return Object.keys(valueMap).some((key) => key.startsWith(prefix));
};

/**
 * Check whether the value map has the given key path, or any key path below it. A list or object
 * loaded from a file is only stored under its child key paths.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 * @see {@link hasChildKeyPaths}
 */
export const hasKeyPath = (valueMap, keyPath) =>
  keyPath in valueMap || hasChildKeyPaths(valueMap, keyPath);

/**
 * Check whether there’s an object or list item at a key path, even one that has nothing set and is
 * held as an empty object. A `null` value, held by an optional object that isn’t added, is not one.
 * @param {Record<string, any>} valueMap Flattened entry content.
 * @param {string} keyPath Key path.
 * @returns {boolean} Result.
 */
export const hasObject = (valueMap, keyPath) =>
  isObject(valueMap[keyPath]) || hasChildKeyPaths(valueMap, keyPath);

/**
 * Cache of key path indexes, keyed by the value map object. Each entry is the map’s key paths
 * sorted lexicographically and paired with their original position, so {@link getKeysByPrefix} can
 * binary-search a prefix range and still hand the matches back in insertion order.
 * @type {WeakMap<FlattenedEntryContent, [FieldKeyPath, number][]>}
 */
const sortedKeyCacheMap = new WeakMap();

/**
 * Get the value map’s key paths sorted lexicographically, each paired with its original position.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @returns {[FieldKeyPath, number][]} Sorted key path/position pairs.
 */
const getSortedKeys = (valueMap) => {
  let sorted = sortedKeyCacheMap.get(valueMap);

  if (!sorted) {
    sorted = Object.keys(valueMap)
      .map((key, index) => /** @type {[FieldKeyPath, number]} */ ([key, index]))
      // Object keys are unique, so the two arguments are never equal
      .sort(([a], [b]) => (a < b ? -1 : 1));

    sortedKeyCacheMap.set(valueMap, sorted);
  }

  return sorted;
};

/**
 * Get the key paths starting with the given prefix, in the value map’s own (insertion) order.
 *
 * Lexicographic order puts every matching key in one contiguous run, so the first one can be found
 * by binary search; the matches are then restored to insertion order, which is what callers mean by
 * the “first” field under a key path.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {string} prefix Key path prefix, e.g. `authors.0.`.
 * @param {object} [options] Options.
 * @param {boolean} [options.live] Whether the value map may be mutated after this call, in which
 * case the key paths are scanned instead of being read from — and memoized in — the index.
 * @returns {FieldKeyPath[]} Matching key paths.
 */
export const getKeysByPrefix = (valueMap, prefix, { live = false } = {}) => {
  if (live) {
    return Object.keys(valueMap).filter((key) => key.startsWith(prefix));
  }

  const sorted = getSortedKeys(valueMap);
  let low = 0;
  let high = sorted.length;

  // Find the leftmost key that isn’t ordered before the prefix
  while (low < high) {
    const mid = Math.floor((low + high) / 2);

    if (sorted[mid][0] < prefix) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  /** @type {[FieldKeyPath, number][]} */
  const matches = [];

  for (let i = low; i < sorted.length && sorted[i][0].startsWith(prefix); i += 1) {
    matches.push(sorted[i]);
  }

  return matches.sort(([, a], [, b]) => a - b).map(([key]) => key);
};

/**
 * Get the values whose key path starts with the given prefix, without the prefix, e.g. those of a
 * rich text editor component in the `extraValues` of an entry draft.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {string} prefix Key path prefix, e.g. `body:c12:`.
 * @param {object} [options] Options. See {@link getKeysByPrefix}.
 * @param {boolean} [options.live] Whether the value map may be mutated after this call.
 * @returns {FlattenedEntryContent} Values, e.g. that of `body:c12:heading` as `heading`.
 */
export const getContentByPrefix = (valueMap, prefix, options) =>
  Object.fromEntries(
    getKeysByPrefix(valueMap, prefix, options).map((key) => [
      key.slice(prefix.length),
      valueMap[key],
    ]),
  );

/**
 * Regular expression to match the index suffix of a list item key path, e.g. `.1` in `tags.1` or
 * `blocks.0.images.1`, but not in `blocks.0.title`.
 */
export const ITEM_INDEX_SUFFIX_REGEX = /\.\d+$/;

/**
 * Regular expression to split a list item key path into its parent key path and item index, e.g.
 * `authors.0` into `authors` and `0`. The parent is matched greedily, so `authors.0.tags.2` yields
 * `authors.0.tags`.
 */
const LIST_ITEM_KEY_REGEX = /^(?<parent>.+)\.\d+$/;
/**
 * Cache of list item key paths grouped by parent key path, keyed by the value map object.
 * @type {WeakMap<FlattenedEntryContent, Map<FieldKeyPath, FieldKeyPath[]>>}
 */
const listItemKeyCacheMap = new WeakMap();

/**
 * Get the key paths of the direct list items under the given key path, in value map order.
 *
 * This is the shape every multi-value field stores its values in — a List field’s items, but also a
 * multiple Relation or Select field — so the same index serves all of them.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {FieldKeyPath} keyPath Key path of the list field.
 * @param {object} [options] Options.
 * @param {boolean} [options.live] Whether the value map may be mutated after this call, in which
 * case the key paths are scanned instead of being read from — and memoized in — the index.
 * @returns {FieldKeyPath[]} Item key paths, e.g. `['authors.0', 'authors.1']`.
 */
export const getListItemKeys = (valueMap, keyPath, { live = false } = {}) => {
  if (live) {
    return Object.keys(valueMap).filter(
      (key) => key.match(LIST_ITEM_KEY_REGEX)?.groups?.parent === keyPath,
    );
  }

  let index = listItemKeyCacheMap.get(valueMap);

  if (!index) {
    index = new Map();

    Object.keys(valueMap).forEach((key) => {
      const { parent } = key.match(LIST_ITEM_KEY_REGEX)?.groups ?? {};

      if (parent === undefined) {
        return;
      }

      const keys = /** @type {Map<FieldKeyPath, FieldKeyPath[]>} */ (index).get(parent);

      if (keys) {
        keys.push(key);
      } else {
        /** @type {Map<FieldKeyPath, FieldKeyPath[]>} */ (index).set(parent, [key]);
      }
    });

    listItemKeyCacheMap.set(valueMap, index);
  }

  return index.get(keyPath) ?? [];
};

/**
 * Get the key paths of the items of a list, whether an item holds a value itself, like `tags.0`, or
 * only has values below it, like `batches.0.0` of a List field whose single subfield takes multiple
 * values.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {FieldKeyPath} keyPath Key path of the list field.
 * @returns {FieldKeyPath[]} Item key paths, e.g. `['batches.0', 'batches.1']`.
 */
export const getListIndexKeys = (valueMap, keyPath) => {
  const prefix = `${keyPath}.`;

  const keys = getKeysByPrefix(valueMap, prefix).flatMap((key) => {
    const [index] = key.slice(prefix.length).split('.');

    return /^\d+$/.test(index) ? [`${prefix}${index}`] : [];
  });

  return [...new Set(keys)];
};

/**
 * Get the key paths of the values held by the items of a list: that of an item itself, like
 * `tags.0`, or those below it, like `batches.0.0`, if it holds multiple values of its own. An item
 * holding an empty list of them has none.
 * @param {FlattenedEntryContent} valueMap Flattened entry content.
 * @param {FieldKeyPath} keyPath Key path of the list field.
 * @returns {FieldKeyPath[]} Value key paths.
 */
export const getListValueKeys = (valueMap, keyPath) =>
  getListIndexKeys(valueMap, keyPath).flatMap((key) => {
    const nestedKeys = getListItemKeys(valueMap, key);

    return nestedKeys.length || Array.isArray(valueMap[key]) ? nestedKeys : [key];
  });

/**
 * Count the items of a List field whose items are objects, which are only stored under the key
 * paths of their values.
 * @param {FlattenedEntryContent} valueMap Flattened entry content, which may be live.
 * @param {FieldKeyPath} keyPath Key path of the list field.
 * @returns {number} Number of items.
 */
export const countObjectListItems = (valueMap, keyPath) => {
  const prefix = `${keyPath}.`;

  return new Set(
    Object.keys(valueMap).flatMap((key) =>
      key.startsWith(prefix) ? (key.slice(prefix.length).match(/^\d+(?=\.)/) ?? []) : [],
    ),
  ).size;
};

/**
 * Check if the given key path points to a List field item or a property of one, e.g. `tags.0` or
 * `tags.0.name`.
 * @param {string} keyPath Key path.
 * @returns {boolean} Result.
 */
export const isArrayItemKeyPath = (keyPath) => /\.\d+(?:\.|$)/.test(keyPath);
