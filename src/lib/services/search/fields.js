import { escapeRegExp } from '@sveltia/utils/string';

import { stripFieldTagPrefix } from '$lib/services/common/template/utils';
import { findFields } from '$lib/services/config/parser/utils/fields';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { SUMMARY_COLUMN_KEY } from '$lib/services/contents/collection/view/table-keys';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { Entry, InternalCollection } from '$lib/types/private';
 * @import {
 * EntryCollection,
 * Field,
 * FieldKeyPath,
 * ListFieldWithSubField,
 * } from '$lib/types/public';
 */

/**
 * What a collection’s `search_fields` option limits a search to.
 * @typedef {object} SearchFields
 * @property {boolean} summary Whether the entry summary is searched.
 * @property {boolean} slug Whether the entry slug is searched.
 * @property {(keyPath: FieldKeyPath) => boolean} matchesKeyPath Whether the value at the given key
 * path of an entry’s content is searched.
 */

/**
 * Cache of the parsed `search_fields` options, keyed by the collection object, so the regular
 * expression is compiled once per collection rather than once per entry.
 * @type {WeakMap<InternalCollection, SearchFields | undefined>}
 */
const searchFieldsCache = new WeakMap();

/**
 * Turn a field name in the `search_fields` option into a regular expression source matching the
 * key paths of an entry’s content. A `*` stands for a list item index. It can also be left out of
 * the option, so `authors.name` finds the names of a List field’s items too.
 * @param {string} name Field name, e.g. `authors.*.name`.
 * @param {Field[]} fields Collection fields.
 * @returns {string} Source, without anchors.
 */
const getFieldPattern = (name, fields) => {
  // Drop an explicit variable type, e.g. `blocks<image>`, which key paths don’t have
  const segments = stripFieldTagPrefix(name)
    .replace(/<[^>]*>/g, '')
    .split('.');

  return (
    segments
      // The item value of a List field with a single subfield is stored under the item index,
      // without the subfield name, e.g. `images.0` for `images.*.src`
      .filter(
        (segment, index) =>
          !findFields(fields, segments.slice(0, index).join('.')).some(
            (field) => /** @type {ListFieldWithSubField} */ (field).field?.name === segment,
          ),
      )
      .map((segment) => (segment === '*' ? '\\d+' : escapeRegExp(segment)))
      .join('(?:\\.\\d+)*\\.')
  );
};

/**
 * Parse a collection’s `search_fields` option.
 * @param {InternalCollection} collection Collection.
 * @returns {SearchFields | undefined} What to search. `undefined` if the search isn’t limited.
 */
const parseSearchFields = (collection) => {
  if (collection._type !== 'entry') {
    return undefined;
  }

  const { search_fields: option, fields = [] } = /** @type {EntryCollection} */ (collection);

  // Anything but a list of strings has been reported against the JSON schema
  const names = Array.isArray(option)
    ? option.filter((name) => typeof name === 'string' && !!name)
    : [];

  if (!names.length) {
    return undefined;
  }

  // A key path below a listed one is searched too, like the items of a List field
  const patterns = names.map((name) => getFieldPattern(name, /** @type {Field[]} */ (fields)));
  const regex = new RegExp(`^(?:${patterns.join('|')})(?:\\.|$)`);

  return {
    summary: names.includes(SUMMARY_COLUMN_KEY),
    slug: names.includes('slug'),
    /**
     * Check if a value is searched.
     * @param {FieldKeyPath} keyPath Key path.
     * @returns {boolean} Result.
     */
    matchesKeyPath: (keyPath) => regex.test(keyPath),
  };
};

/**
 * Get what the search of the given entry is limited to in the given collection, with the
 * collection’s `search_fields` option. Hugo’s special index file is searched in full if it has
 * fields of its own, which the option doesn’t refer to.
 * @param {InternalCollection} collection Collection the entry is listed in.
 * @param {Entry} entry Entry.
 * @returns {SearchFields | undefined} What to search. `undefined` if the search isn’t limited.
 */
export const getSearchFields = (collection, entry) => {
  const searchFields = getOrCreate(searchFieldsCache, collection, () =>
    parseSearchFields(collection),
  );

  if (!searchFields) {
    return undefined;
  }

  const { index_file: indexFile } = /** @type {EntryCollection} */ (collection);

  // The option can be `true`, or empty, which is `null`
  if (/** @type {any} */ (indexFile)?.fields && isCollectionIndexFile(collection, entry)) {
    return undefined;
  }

  return searchFields;
};
