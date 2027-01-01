/**
 * Prefix of the names of the internal properties the CMS adds to list items and rich text editor
 * component values, like `__sc_item_id`, which are excluded from the output.
 */
export const INTERNAL_PROP_PREFIX = '__sc_';

/**
 * Check whether the given property name is an internal property.
 * @param {string} name Property name, not a key path.
 * @returns {boolean} Result.
 */
export const isInternalPropKey = (name) => name.startsWith(INTERNAL_PROP_PREFIX);

/**
 * Check whether the given content has a property named like an internal one nested in it, at any
 * depth, including in lists. The properties of the content itself don’t count.
 * @param {any} content Content.
 * @returns {boolean} Result.
 */
export const hasNestedInternalProp = (content) => {
  // Each object is only searched once, as YAML aliases can repeat one or make it refer to itself
  const searched = new Set();

  /**
   * Search a value and everything in it.
   * @param {any} value Value.
   * @returns {boolean} Whether an internal property is found.
   */
  const search = (value) => {
    if (value === null || typeof value !== 'object' || searched.has(value)) {
      return false;
    }

    searched.add(value);

    return Object.entries(value).some(([key, child]) => isInternalPropKey(key) || search(child));
  };

  return Object.values(content ?? {}).some(search);
};
