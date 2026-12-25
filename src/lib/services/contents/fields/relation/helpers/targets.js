/**
 * @import { RelationFieldTarget } from '$lib/types/private';
 * @import { RelationField, RelationFieldCollection } from '$lib/types/public';
 */

/**
 * Options of a Relation field that each item of the `collections` option can have its own value
 * for, and that fall back to the field’s own.
 * @type {('value_field' | 'display_fields' | 'search_fields' | 'filters' | 'sort_by')[]}
 */
export const TARGET_OPTIONS = [
  'value_field',
  'display_fields',
  'search_fields',
  'filters',
  'sort_by',
];

/**
 * Default value of the `value_field` option of a field with the `collections` option, which tells
 * apart the entries of the collections sharing a slug.
 */
export const DEFAULT_MULTI_VALUE_FIELD = '{{collection}}/{{slug}}';

/**
 * Marks a configuration as a target of a field with the `collections` option, so that the
 * `{{collection}}` template tag stands for the referenced collection’s name in it. In a field with
 * the `collection` option, the tag refers to the field of that name. A symbol is kept when the
 * configuration is spread, and can’t be given by the user.
 */
const TARGET_MARKER = Symbol('relationTarget');
/**
 * Targets of the field configurations, so that the same objects are returned each time: the option
 * and lookup caches are keyed by the identity of a configuration.
 * @type {WeakMap<RelationField, RelationFieldTarget[]>}
 */
const targetCache = new WeakMap();

/**
 * Check whether the given Relation field has the `collections` option.
 * @param {RelationField} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const isMultiCollectionField = ({ collections }) => Array.isArray(collections);

/**
 * Check whether the given configuration is a target of a field with the `collections` option.
 * @param {RelationField} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const isRelationTarget = (fieldConfig) => TARGET_MARKER in fieldConfig;

/**
 * Expand a Relation field into ordinary single-collection field configurations, one for each item
 * of its `collections` option, in the order listed. A field with the `collection` option is its own
 * only target. A target has the field’s other options, such as `multiple` and `label`, and its own
 * `collection`, `file` and {@link TARGET_OPTIONS}, each replacing that of the field entirely.
 * @param {RelationField} fieldConfig Field configuration.
 * @returns {RelationFieldTarget[]} Targets. An item without a collection name, which is reported as
 * a configuration error, is left out.
 */
export const getRelationTargets = (fieldConfig) => {
  let targets = targetCache.get(fieldConfig);

  if (targets) {
    return targets;
  }

  const { collections, collection: _collection, file: _file, ...commonOptions } = fieldConfig;

  if (!Array.isArray(collections)) {
    targets = [/** @type {RelationFieldTarget} */ (fieldConfig)];
  } else {
    targets = collections.flatMap((item) => {
      const options = /** @type {RelationFieldCollection} */ (
        typeof item === 'string' ? { collection: item } : item
      );

      if (!options?.collection) {
        return [];
      }

      const { collection, file, ...targetOptions } = options;

      return [
        /** @type {RelationFieldTarget} */ ({
          value_field: DEFAULT_MULTI_VALUE_FIELD,
          ...commonOptions,
          ...targetOptions,
          collection,
          ...(file ? { file } : {}),
          [TARGET_MARKER]: true,
        }),
      ];
    });
  }

  targetCache.set(fieldConfig, targets);

  return targets;
};

/**
 * Get the targets of a Relation field that refer to the given collection and, if given, file.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] File name, for a file/singleton collection. A target without the
 * `file` option matches any file.
 * @returns {{ target: RelationFieldTarget, index: number }[]} Matching targets with their position.
 */
export const findRelationTargets = ({ fieldConfig, collectionName, fileName }) =>
  getRelationTargets(fieldConfig).flatMap((target, index) =>
    target.collection === collectionName && !(fileName && target.file && target.file !== fileName)
      ? [{ target, index }]
      : [],
  );
