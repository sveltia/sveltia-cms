/**
 * Helpers for a list of items that each stand for a pull request, in the order they were added:
 * the unpublished entries, the asset pull requests and the change set pull requests.
 */

/**
 * Replace the item of the same branch in the given list, in place, or append it if there is none.
 * Replacing in place keeps the order, so a status change doesn’t make a card jump to the end.
 * @template T
 * @param {T[]} items List.
 * @param {T} item Item to store.
 * @param {(item: T) => string} getBranch Function to get the workflow branch of an item.
 * @returns {T[]} New list.
 */
export const upsertByBranch = (items, item, getBranch) => {
  const branch = getBranch(item);
  const index = items.findIndex((other) => getBranch(other) === branch);

  return index === -1 ? [...items, item] : items.with(index, item);
};

/**
 * Leave the items of the given branch out of the given list.
 * @template T
 * @param {T[]} items List.
 * @param {string} branch Workflow branch name.
 * @param {(item: T) => string} getBranch Function to get the workflow branch of an item.
 * @returns {T[]} New list.
 */
export const removeByBranch = (items, branch, getBranch) =>
  items.filter((item) => getBranch(item) !== branch);
