import { isObject } from '@sveltia/utils/object';

/**
 * Get the object in the configuration that a nested form edits.
 * @param {Record<string, any>} root Object the outermost form edits.
 * @param {string[]} path Option names leading from it to the object.
 * @returns {Record<string, any> | undefined} Object, or `undefined` if it’s not there yet, or isn’t
 * an object.
 */
export const getNestedObject = (root, path) =>
  path.reduce(
    (/** @type {Record<string, any> | undefined} */ object, key) =>
      isObject(object?.[key]) ? object?.[key] : undefined,
    root,
  );

/**
 * Set an option of an object a nested form edits, creating the objects leading to it if needed.
 * An empty value removes the option, along with the objects it leaves empty, so their defaults
 * apply.
 * @param {Record<string, any>} root Object the outermost form edits.
 * @param {string[]} path Option names leading from it to the object holding the option.
 * @param {string} key Option name.
 * @param {string | number | boolean | string[] | Record<string, any> | undefined | null} value
 * Value.
 * @param {number} [keepDepth] How many of the objects on the path are kept even when left empty,
 * as an empty object can mean something, e.g. `i18n: {}` on a collection turns i18n on.
 */
export const setNestedOptionValue = (root, path, key, value, keepDepth = 0) => {
  if (value === undefined || value === null || value === '' || Number.isNaN(value)) {
    const objects = [root];

    const found = path.every((name) => {
      const next = objects[objects.length - 1][name];

      if (!isObject(next)) {
        return false;
      }

      objects.push(next);

      return true;
    });

    // Nothing to remove. Deleting a missing property of a state would still notify its readers,
    // which can make an input report its value again, and so on
    if (!found || !Object.hasOwn(objects[objects.length - 1], key)) {
      return;
    }

    delete objects[objects.length - 1][key];

    // Remove the objects left empty, innermost first
    path.toReversed().every((name, index) => {
      const depth = path.length - index;
      const object = objects[depth];

      if (depth <= keepDepth || Object.keys(object).length) {
        return false;
      }

      delete objects[path.length - index - 1][name];

      return true;
    });

    return;
  }

  const object = path.reduce((parent, name) => {
    if (!isObject(parent[name])) {
      parent[name] = {};
    }

    return parent[name];
  }, root);

  if (object[key] !== value) {
    object[key] = value;
  }
};
