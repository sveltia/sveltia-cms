/**
 * Move an item of a list up or down by one.
 * @param {any[] | undefined} list List.
 * @param {number} index Index of the item.
 * @param {-1 | 1} offset Where to move the item: `-1` up, `1` down.
 * @returns {number} New index of the item, which is the same if it can’t be moved further.
 */
export const moveListItemBy = (list, index, offset) => {
  const newIndex = index + offset;

  if (!list || newIndex < 0 || newIndex >= list.length) {
    return index;
  }

  [list[index], list[newIndex]] = [list[newIndex], list[index]];

  return newIndex;
};

/**
 * Move an item of a list to another position, in place, so a list held in a state updates.
 * @param {any[]} list List.
 * @param {number} from Index of the item.
 * @param {number} to Index to move it to.
 */
export const moveListItemTo = (list, from, to) => {
  list.splice(to, 0, ...list.splice(from, 1));
};

/**
 * Get the new index of an item, e.g. the selected one, once an item of its list, the same or
 * another, has been moved with {@link moveListItemTo}.
 * @param {number} index Index of the item before the move, or `-1` for none.
 * @param {number} from Index the moved item had.
 * @param {number} to Index it has now.
 * @returns {number} New index.
 */
export const getIndexAfterMove = (index, from, to) => {
  if (index === from) {
    return to;
  }

  if (from < index && index <= to) {
    return index - 1;
  }

  return to <= index && index < from ? index + 1 : index;
};
