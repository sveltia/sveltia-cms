import { getSchemaDefinitions } from '$lib/services/config/editor/schema';
import { getOptionInput } from '$lib/services/config/editor/schema-input';

/**
 * @import { SchemaFormOption } from '$lib/services/config/editor/schema-input';
 */

/**
 * Options listed first, as they identify the object, e.g. a collection, while the schema lists them
 * after the others.
 */
const LEADING_OPTIONS = ['name', 'label'];

/**
 * Get the position of an option among the {@link LEADING_OPTIONS}.
 * @param {string} key Option name.
 * @returns {number} Position, or the number of leading options if it’s not one of them, so the
 * others keep their order after them.
 */
const getLeadingIndex = (key) => {
  const index = LEADING_OPTIONS.indexOf(key);

  return index === -1 ? LEADING_OPTIONS.length : index;
};

/**
 * Options of each definition, and whether each would have anything to show, keyed by the
 * definitions of the JSON schema they were found in, which don’t change once loaded, then by
 * definition name, see {@link getSchemaFormOptions} and {@link hasSchemaFormOptions}.
 * @type {WeakMap<Record<string, any>, { options: Map<string, SchemaFormOption[]>, nestable:
 * Map<string, boolean> }>}
 */
const cache = new WeakMap();

/**
 * Get the cache for the given definitions of the JSON schema.
 * @param {Record<string, any>} definitions Definitions.
 * @returns {{ options: Map<string, SchemaFormOption[]>, nestable: Map<string, boolean> }} Cache.
 */
const getCache = (definitions) => {
  let entry = cache.get(definitions);

  if (!entry) {
    entry = { options: new Map(), nestable: new Map() };
    cache.set(definitions, entry);
  }

  return entry;
};

/**
 * Get all the options of an object that the configuration editor offers a simple input for.
 * @param {string} definitionName Name of the definition in the JSON schema.
 * @param {Record<string, any>} definitions Definitions of the JSON schema.
 * @returns {SchemaFormOption[]} Options, shared between the calls, so they mustn’t be changed.
 */
const getAllSchemaFormOptions = (definitionName, definitions) => {
  const { options: cachedOptions } = getCache(definitions);
  const cached = cachedOptions.get(definitionName);

  if (cached) {
    return cached;
  }

  /** @type {Record<string, Record<string, any>>} */
  const properties = definitions[definitionName]?.properties ?? {};
  /** @type {string[]} */
  const required = definitions[definitionName]?.required ?? [];

  const entries = Object.entries(properties).sort(
    ([a], [b]) => getLeadingIndex(a) - getLeadingIndex(b),
  );

  const options = entries.flatMap(([key, schema]) => {
    const input = getOptionInput(definitionName, key, schema, definitions);

    return input ? [{ key, required: required.includes(key), ...input }] : [];
  });

  cachedOptions.set(definitionName, options);

  return options;
};

/**
 * Get the options of an object in the configuration that the configuration editor offers a simple
 * input for, from the JSON schema bundled with the app, in the order the schema lists them, the
 * {@link LEADING_OPTIONS} first. The bundled schema has no descriptions, which would make it much
 * larger, so the options are shown by name. They’re found once for each definition, as the schema
 * doesn’t change.
 * @param {string} definitionName Name of the definition in the JSON schema, e.g. `CmsConfig` or
 * `EntryCollection`.
 * @param {object} [options] Options.
 * @param {string[]} [options.exclude] Property names to leave out.
 * @param {string[]} [options.include] Property names to keep. Default: all of them.
 * @returns {SchemaFormOption[]} Options. Empty if the app was built without the schema. They’re
 * shared between the calls, so they mustn’t be changed.
 */
export const getSchemaFormOptions = (definitionName, { exclude = [], include } = {}) => {
  const options = getAllSchemaFormOptions(definitionName, getSchemaDefinitions());

  return exclude.length || include
    ? options.filter(({ key }) => !exclude.includes(key) && (!include || include.includes(key)))
    : options;
};

/**
 * Check if the form of an object would have anything to show. An object which is one of the forms
 * it’s shown in, or one of its own, gets no form, so a definition that refers to itself doesn’t
 * nest without end.
 * @param {string} definitionName Name of the definition describing the object in the JSON schema.
 * @param {string[]} [ancestors] Names of the definitions of the forms the object’s form is in.
 * @returns {boolean} Whether it has an option other than an object, or an object whose own form
 * would have something to show.
 */
export const hasSchemaFormOptions = (definitionName, ancestors = []) => {
  const { nestable } = getCache(getSchemaDefinitions());
  // The result depends on which definitions are excluded, not on their order
  const cacheKey = [definitionName, ...ancestors.toSorted()].join(':');
  const cached = nestable.get(cacheKey);

  if (cached !== undefined) {
    return cached;
  }

  const chain = [...ancestors, definitionName];

  const result = getSchemaFormOptions(definitionName).some(
    ({ kind, definition }) =>
      (kind !== 'object' && kind !== 'items') ||
      (!chain.includes(/** @type {string} */ (definition)) &&
        hasSchemaFormOptions(/** @type {string} */ (definition), chain)),
  );

  nestable.set(cacheKey, result);

  return result;
};
