/**
 * Names of the internal collections that stand for the companion files of an entry collection, as
 * given with the `companion_files` option. An internal name must never reach a URL, a branch name,
 * a commit message, a public API or the UI: use the parent’s name and the companion’s label there.
 */

/**
 * Character separating the parent collection name from the companion file name in an internal
 * collection name. A collection name and a companion file name can’t contain it.
 */
export const COMPANION_SEPARATOR = '>';

/**
 * Get the internal collection name of a companion file.
 * @param {string} parentName Parent collection name.
 * @param {string} companionName Companion file name.
 * @returns {string} Internal collection name.
 */
export const getCompanionCollectionName = (parentName, companionName) =>
  `${parentName}${COMPANION_SEPARATOR}${companionName}`;

/**
 * Get the names an internal companion collection name is made of.
 * @param {string | undefined} collectionName Collection name.
 * @returns {{ parentName: string, companionName: string } | undefined} Names, or `undefined` if
 * the name isn’t that of a companion collection.
 */
export const parseCompanionCollectionName = (collectionName) => {
  const index = collectionName?.indexOf(COMPANION_SEPARATOR) ?? -1;

  if (!collectionName || index < 0) {
    return undefined;
  }

  return {
    parentName: collectionName.slice(0, index),
    companionName: collectionName.slice(index + 1),
  };
};

/**
 * Check whether a collection name is that of a companion collection.
 * @param {string | undefined} collectionName Collection name.
 * @returns {boolean} Result.
 */
export const isCompanionCollectionName = (collectionName) =>
  !!parseCompanionCollectionName(collectionName);

/**
 * Get the name of the collection listed to the user that a collection name stands for, which is the
 * parent’s for a companion collection.
 * @template {string | undefined} T
 * @param {T} collectionName Collection name.
 * @returns {T} Collection name.
 */
export const getBaseCollectionName = (collectionName) =>
  /** @type {T} */ (parseCompanionCollectionName(collectionName)?.parentName ?? collectionName);
