/**
 * Get the names of the items of lists, skipping those without one. An item can be a name itself,
 * like a property of an SEO field.
 * @param {any[][]} lists Lists.
 * @returns {Set<string>} Names.
 */
export const getTakenNames = (lists) =>
  new Set(
    lists
      .flat()
      .map((item) => (typeof item === 'string' ? item : item?.name))
      .filter((name) => typeof name === 'string'),
  );

/**
 * Check the name of a new collection, collection file, field or variable type.
 * @param {string} name Name.
 * @param {object} rules Rules.
 * @param {Set<string>} rules.takenNames Names the new item can’t use.
 * @param {(name: string) => boolean} rules.isValid Function telling whether the name has a form
 * the item can use.
 * @returns {'empty' | 'invalid' | 'taken' | undefined} Problem, or `undefined` if the name can be
 * used.
 */
export const checkNewName = (name, { takenNames, isValid }) => {
  if (!name) {
    return 'empty';
  }

  if (!isValid(name)) {
    return 'invalid';
  }

  return takenNames.has(name) ? 'taken' : undefined;
};
