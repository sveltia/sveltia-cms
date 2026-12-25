/**
 * Comparison of a List or Object value given by a custom preview with the one the entry draft
 * holds, to tell which List items are the same. The preview only gives the items back, without
 * their internal properties, which it never gets.
 */

import { isObject } from '@sveltia/utils/object';
import equal from 'fast-deep-equal';

import { isInternalPropKey } from '$lib/services/contents/fields/internal-props';
import { tagListItems } from '$lib/services/contents/fields/list/helpers';

/**
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Find the current item each new item comes from: one with the same content, preferably at the same
 * position. The rest are taken as items edited in place, in order, as long as the number of items
 * is the same. Otherwise there’s no telling them from added items.
 * @param {any[]} items New items.
 * @param {any[]} seenItems Current items, as given to the preview.
 * @returns {{ indexes: (number | undefined)[], moved: boolean }} Index of the current item for each
 * new item, if any, and whether any item has been added, removed or moved.
 */
export const matchItems = (items, seenItems) => {
  /** @type {Set<number>} */
  const used = new Set();
  /** @type {(number | undefined)[]} */
  const indexes = items.map(() => undefined);

  /**
   * Match a new item with a current one, if the latter has the same content and is still free.
   * @param {number} index Index of the new item.
   * @param {number} seenIndex Index of the current item.
   * @returns {boolean} Whether they match.
   */
  const match = (index, seenIndex) => {
    if (used.has(seenIndex) || !equal(items[index], seenItems[seenIndex])) {
      return false;
    }

    used.add(seenIndex);
    indexes[index] = seenIndex;

    return true;
  };

  const unmoved = items.map((_item, index) => index < seenItems.length && match(index, index));

  unmoved.forEach((matched, index) => {
    if (!matched) {
      seenItems.some((_item, seenIndex) => match(index, seenIndex));
    }
  });

  if (items.length === seenItems.length) {
    const rest = seenItems.map((_item, index) => index).filter((index) => !used.has(index));

    indexes.forEach((seenIndex, index) => {
      if (seenIndex === undefined) {
        indexes[index] = rest.shift();
      }
    });
  }

  return {
    indexes,
    moved:
      items.length !== seenItems.length || indexes.some((seenIndex, index) => seenIndex !== index),
  };
};

/**
 * Get the key paths of the lists, at any depth, whose items a new value adds, removes or moves.
 * @param {any} value New value.
 * @param {any} seen Current value, as given to the preview.
 * @param {FieldKeyPath} keyPath Key path of the value.
 * @returns {FieldKeyPath[]} Current key paths.
 */
export const getChangedListKeyPaths = (value, seen, keyPath) => {
  if (Array.isArray(value) || Array.isArray(seen)) {
    const items = Array.isArray(value) ? value : [];
    const seenItems = Array.isArray(seen) ? seen : [];
    const { indexes, moved } = matchItems(items, seenItems);

    return [
      ...(moved ? [keyPath] : []),
      ...indexes.flatMap((seenIndex, index) =>
        seenIndex === undefined
          ? []
          : getChangedListKeyPaths(items[index], seenItems[seenIndex], `${keyPath}.${seenIndex}`),
      ),
    ];
  }

  if (!isObject(value)) {
    return [];
  }

  const seenObject = isObject(seen) ? seen : {};

  return [...new Set([...Object.keys(value), ...Object.keys(seenObject)])].flatMap((key) =>
    getChangedListKeyPaths(value[key], seenObject[key], `${keyPath}.${key}`),
  );
};

/**
 * Give the List items in a new value the internal properties of the current items they come from,
 * so that a change can still be reverted to the right item once the items have been reordered. The
 * items are tagged first if they haven’t been, just like when they’re reordered in the Edit Pane.
 * @param {object} args Arguments.
 * @param {any} args.value New value.
 * @param {any} args.current Current value, including the internal properties.
 * @param {any} args.seen Current value, as given to the preview.
 * @param {FieldKeyPath} args.keyPath Key path of the value.
 * @param {(keyPath: FieldKeyPath) => boolean} args.isList Function to check whether there’s a List
 * field at a key path. The items of another field, such as a custom one, aren’t tagged.
 * @returns {any} New value with the internal properties.
 */
export const keepItemProps = ({ value, current, seen, keyPath, isList }) => {
  if (Array.isArray(value) && Array.isArray(current)) {
    const seenItems = Array.isArray(seen) ? seen : [];
    const { indexes, moved } = matchItems(value, seenItems);
    const items = current.map((item) => (isObject(item) ? { ...item } : item));

    if (moved && isList(keyPath)) {
      tagListItems(items, keyPath, { assignIds: true });
    }

    return value.map((item, index) => {
      const seenIndex = indexes[index];

      return seenIndex === undefined
        ? item
        : keepItemProps({
            value: item,
            current: items[seenIndex],
            seen: seenItems[seenIndex],
            keyPath: `${keyPath}.${seenIndex}`,
            isList,
          });
    });
  }

  if (isObject(value) && isObject(current)) {
    return {
      ...Object.fromEntries(Object.entries(current).filter(([key]) => isInternalPropKey(key))),
      ...Object.fromEntries(
        Object.entries(value).map(([key, child]) => [
          key,
          keepItemProps({
            value: child,
            current: current[key],
            seen: isObject(seen) ? seen[key] : undefined,
            keyPath: `${keyPath}.${key}`,
            isList,
          }),
        ]),
      ),
    };
  }

  return value;
};
