import { isObject } from '@sveltia/utils/object';
import { stripSlashes } from '@sveltia/utils/string';

import { getCompanionCollectionName } from '$lib/services/contents/collection/companion-names';

/**
 * @import { CompanionFile, I18nOptions } from '$lib/types/public';
 */

/**
 * Options of the parent collection that are about the main file only, so a companion collection
 * doesn’t get them.
 */
const MAIN_FILE_OPTIONS = [
  'bulk_edit',
  'companion_files',
  'fields',
  '_fieldGroups',
  'filter',
  'identifier_field',
  'index_file',
  'limit',
  'link_path',
  'meta',
  'nested',
  'pagination',
  'preview_path',
  'preview_path_date_field',
  'reorder',
  'search_fields',
  'show_preview_links',
  'slug',
  'slug_field',
  'sortable_fields',
  'summary',
  'summary_fields',
  'table_columns',
  'thumbnail',
  'view_filters',
  'view_groups',
];

/**
 * Get the usable items of the `companion_files` option of a collection. Invalid ones have been
 * reported by the config parser.
 * @param {any} collection Collection definition.
 * @returns {CompanionFile[]} Companion files.
 */
export const getCompanionFiles = (collection) =>
  Array.isArray(collection?.companion_files) && typeof collection.folder === 'string'
    ? collection.companion_files.filter(
        (/** @type {any} */ file) =>
          isObject(file) &&
          typeof file.name === 'string' &&
          !!file.name &&
          typeof file.path === 'string' &&
          Array.isArray(file.fields),
      )
    : [];

/**
 * Get the `i18n` option of a companion collection, combined with that of the parent collection.
 * Like a collection file’s, a companion file’s option only takes effect on top of the collection’s,
 * and a companion without it is in no particular locale.
 * @param {any} collection Parent collection definition.
 * @param {CompanionFile} companion Companion file.
 * @returns {I18nOptions | boolean} Option.
 */
export const getCompanionI18nOption = ({ i18n: parentOption }, { i18n: option }) => {
  if (!option || !parentOption) {
    return false;
  }

  if (!isObject(option)) {
    return parentOption;
  }

  return { .../** @type {I18nOptions} */ (isObject(parentOption) ? parentOption : {}), ...option };
};

/**
 * Get the definition of the entry collection that stands for a companion file, which the parent
 * collection’s own options and the companion file’s make together.
 * @param {any} collection Parent collection definition. May be a parsed one, whose internal
 * properties are left out.
 * @param {CompanionFile} companion Companion file.
 * @returns {any} Collection definition.
 */
export const getCompanionRawCollection = (collection, companion) => {
  const { name, label, label_singular: singularLabel, folder } = collection;
  // Set by the config loader when the field groups of the companion file are flattened
  const { _fieldGroups: fieldGroups } = /** @type {any} */ (companion);

  return {
    ...Object.fromEntries(
      Object.entries(collection).filter(
        ([key]) => !MAIN_FILE_OPTIONS.includes(key) && (key === '_fieldGroups' || key[0] !== '_'),
      ),
    ),
    name: getCompanionCollectionName(name, companion.name),
    // Only the parent’s labels are shown along with the companion’s
    label: label || name,
    ...(singularLabel ? { label_singular: singularLabel } : {}),
    folder: stripSlashes(folder),
    // The parser builds this for a companion file with an invalid path as well
    path: stripSlashes(String(companion.path ?? '')),
    extension: companion.extension,
    format: companion.format,
    frontmatter_delimiter: companion.frontmatter_delimiter,
    body_field: companion.body_field,
    i18n: getCompanionI18nOption(collection, companion),
    fields: companion.fields,
    ...(fieldGroups ? { _fieldGroups: fieldGroups } : {}),
    thumbnail: false,
    _companion: {
      collectionName: name,
      name: companion.name,
      label: companion.label || companion.name,
    },
  };
};

/**
 * Check whether a collection is a companion collection.
 * @param {any} collection Collection.
 * @returns {boolean} Result.
 */
export const isCompanionCollection = (collection) => !!collection?._companion;
