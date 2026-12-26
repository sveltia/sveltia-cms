import { compare } from '@sveltia/utils/string';

import { getImmutable } from '$lib/services/api/immutable';
import { toPlainContent } from '$lib/services/api/plain-content';
import { warnDeprecation } from '$lib/services/config/deprecations';
import { getCollection } from '$lib/services/contents/collection';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getCollectionFileEntry } from '$lib/services/contents/collection/files';
import { getField, isFieldMultiple } from '$lib/services/contents/entry/fields';
import { getListItemKeys, ITEM_INDEX_SUFFIX_REGEX } from '$lib/services/contents/entry/key-paths';
import { getFallbackContent } from '$lib/services/contents/entry/locales';
import { withPendingEntries } from '$lib/services/contents/fields/relation/helpers';
import { getReferencedItem } from '$lib/services/contents/fields/relation/helpers/lookup';
import {
  getRelationTargets,
  isMultiCollectionField,
} from '$lib/services/contents/fields/relation/helpers/targets';
import { addSharedValues } from '$lib/services/contents/i18n/shared-values';
import { getOrCreate } from '$lib/services/utils/cache';
import { isNumeric } from '$lib/services/utils/number';
import { unflattenMap } from '$lib/services/utils/object';

/**
 * @import { MapOf } from 'immutable';
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalCollection,
 * InternalLocaleCode,
 * RelationFieldTarget,
 * UnlistedEntry,
 * } from '$lib/types/private';
 * @import {
 * OwnedReferencedItem,
 * } from '$lib/services/contents/fields/relation/helpers/lookup';
 * @import { FieldKeyPath, ListFieldWithSubField, RelationField } from '$lib/types/public';
 */

/**
 * Get the path of a field’s metadata in `fieldsMetaData`, the way Netlify/Decap CMS nests it: each
 * Object or List field passes the metadata of its subfields up under its own name, merging the
 * metadata of all the List items. A List item index is therefore dropped, along with the index of a
 * multi-value field like a Relation field with the `multiple` option, except that a List field with
 * a single `field` passes the subfield’s metadata up under the subfield’s name. A numeric segment
 * is only an index if it doesn’t name a subfield of an Object field, e.g. `years.2024`.
 * @param {object} args Arguments.
 * @param {Omit<GetFieldArgs, 'keyPath'>} args.getFieldArgs Arguments for getField function.
 * @param {FieldKeyPath} args.keyPath Field key path, e.g. `books.0.author` or `tags.0`.
 * @returns {string[]} Metadata path, e.g. `['books', 'author']` or `['tags', 'tag']`.
 */
export const getMetaDataPath = ({ getFieldArgs, keyPath }) => {
  const segments = keyPath.split('.');

  return segments.flatMap((segment, index) => {
    // A top-level segment is always a field name
    if (!index || !isNumeric(segment)) {
      return [segment];
    }

    const parentField = getField({
      ...getFieldArgs,
      keyPath: /** @type {FieldKeyPath} */ (segments.slice(0, index).join('.')),
    });

    if (parentField?.widget === 'object') {
      return [segment];
    }

    const { field: subField } = /** @type {ListFieldWithSubField} */ (parentField ?? {});

    return parentField?.widget === 'list' && subField ? [subField.name] : [];
  });
};

/**
 * Warn when one of the given keys of an Immutable Map is read. `getIn()` goes through `get()`, so
 * replacing that method on the instance covers both. A copy made with `set()` and the like loses
 * the warning, which is fine for a Map that’s only meant to be read. Comparing the Map with
 * `Immutable.is()` reads every key, so that can warn as well.
 * @param {MapOf<any>} map Immutable Map.
 * @param {Set<string>} keys Deprecated keys.
 */
const warnOnRead = (map, keys) => {
  const { get } = map;

  /**
   * Read a key of the Map, warning if it’s a deprecated one.
   * @param {string} key Key.
   * @param {any} [notSetValue] Value to return if the key is not found.
   * @returns {any} Value.
   */
  const getWithWarning = (key, notSetValue) => {
    if (keys.has(key)) {
      warnDeprecation('flat_metadata_keys');
    }

    return get.call(map, key, notSetValue);
  };

  /** @type {any} */ (map).get = getWithWarning;
};

/**
 * @typedef {object} ReferenceLookupResult
 * @property {string | undefined} refCollection Collection of the field, or the one owning the value
 * with the `collections` option, in which case it’s `undefined` if no entry is found.
 * @property {OwnedReferencedItem | undefined} item Referenced item, or `undefined` if not found.
 * @property {InternalLocaleCode | undefined} defaultLocale Default locale of the collection.
 * @property {FlattenedEntryContent | undefined} content Flattened content of the referenced entry,
 * or `undefined` if there is no such entry.
 */

/**
 * Create a function that looks up the entry a Relation field value refers to. The entry lists are
 * kept for the subsequent calls of the function.
 * @param {InternalLocaleCode} locale Current locale.
 * @param {UnlistedEntry[]} [pendingEntries] Entries not yet among the saved ones.
 * @returns {(fieldConfig: RelationField, value: any) => ReferenceLookupResult} Lookup function.
 */
const createReferenceLookup = (locale, pendingEntries = undefined) => {
  /** @type {Map<string, Entry[]>} */
  const refEntriesCache = new Map();

  /**
   * Get the entries a target can refer to.
   * @param {RelationFieldTarget} target Target.
   * @returns {Entry[]} Entries.
   */
  const getTargetEntries = ({ collection: collectionName, file: fileName }) =>
    // The collection’s entry list is used as is, rather than copied, so that it keeps the same
    // identity across calls and its lookup table in `getReferencedItem()` can be reused
    getOrCreate(refEntriesCache, `${collectionName}:${fileName ?? ''}`, () =>
      withPendingEntries(
        fileName
          ? [getCollectionFileEntry(collectionName, fileName)].filter((entry) => !!entry)
          : getEntriesByCollection(collectionName),
        collectionName,
        pendingEntries,
      ),
    );

  return (fieldConfig, value) => {
    const item = getReferencedItem({ fieldConfig, value, locale, getTargetEntries });

    // A field with the `collection` option has the collection even if nothing is found
    const refCollection =
      item?.target.collection ??
      (isMultiCollectionField(fieldConfig)
        ? undefined
        : getRelationTargets(fieldConfig)[0].collection);

    const defaultLocale = refCollection
      ? getCollection(refCollection)?._i18n.defaultLocale
      : undefined;

    return {
      refCollection,
      item,
      defaultLocale,
      content: item && getFallbackContent({ entry: item.refEntry, locale, defaultLocale }),
    };
  };
};

/**
 * Create the `getReference` function of a custom preview template, which returns the content of the
 * entry a Relation field refers to.
 * @param {object} args Arguments.
 * @param {InternalLocaleCode} args.locale Current locale.
 * @param {Omit<GetFieldArgs, 'keyPath'>} args.getFieldArgs Arguments for getField function.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones, such as an
 * entry created from a Relation field, which the field can refer to already.
 * @returns {(keyPath: FieldKeyPath) => any} Function returning the referenced entry content of the
 * field at the key path: a plain object, or `undefined` if there is no value or no matching entry.
 * For a field with the `multiple` option, an array of objects, leaving out the values with no
 * matching entry. It returns `undefined` if the key path doesn’t point to a Relation field.
 */
export const createReferenceGetter = ({ locale, getFieldArgs, pendingEntries }) => {
  const { valueMap = {} } = getFieldArgs;
  const lookUp = createReferenceLookup(locale, pendingEntries);

  /**
   * Get the content of the entry referred to by a value.
   * @param {RelationField} fieldConfig Field configuration.
   * @param {any} value Stored value.
   * @returns {Record<string, any> | undefined} Content.
   */
  const getContent = (fieldConfig, value) => {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }

    const { item, defaultLocale, content } = lookUp(fieldConfig, value);

    if (!item || !defaultLocale || !content) {
      return undefined;
    }

    const { refEntry, target } = item;
    const collection = /** @type {InternalCollection} */ (getCollection(target.collection));

    return toPlainContent(
      // The fields that aren’t localized are only stored in the default locale
      addSharedValues({
        getFieldArgs: {
          collectionName: target.collection,
          fileName: target.file,
          isIndexFile: isCollectionIndexFile(collection, refEntry),
        },
        locale,
        defaultLocale,
        content,
        defaultContent: refEntry.locales[defaultLocale]?.content,
      }),
    );
  };

  return (keyPath) => {
    // The argument comes from a custom template, so don’t assume it’s a string
    if (typeof keyPath !== 'string') {
      return undefined;
    }

    const field = getField({ ...getFieldArgs, keyPath });

    if (field?.widget !== 'relation') {
      return undefined;
    }

    const fieldConfig = /** @type {RelationField} */ (field);
    const segments = keyPath.split('.');

    // An index after a field with the `multiple` option points to one of its values. The single
    // subfield of a List field, e.g. `tags.0`, can have multiple values of its own instead
    const isSingleValue =
      !isFieldMultiple(field) ||
      (segments.length > 1 &&
        isNumeric(segments[segments.length - 1]) &&
        getField({
          ...getFieldArgs,
          keyPath: /** @type {FieldKeyPath} */ (segments.slice(0, -1).join('.')),
        })?.widget === 'relation');

    if (isSingleValue) {
      return getContent(fieldConfig, valueMap[keyPath]);
    }

    return getListItemKeys(valueMap, keyPath)
      .toSorted(compare)
      .map((key) => getContent(fieldConfig, valueMap[key]))
      .filter((content) => content !== undefined);
  };
};

/**
 * Get metadata for fields. For relation fields, looks up and stores the referenced entry content
 * keyed by collection name and value, matching the `fieldsMetaData` structure of Netlify/Decap CMS
 * preview templates and custom field types: the metadata of a field nested in an Object or List
 * field is found under the parent field’s name, as {@link getMetaDataPath} describes, e.g.
 * `fieldsMetaData.getIn(['books', 'author', 'authors', 'jane'])`. For backward compatibility, it’s
 * also stored under the flattened key path of a nested field, e.g. `books.0.author`, with any
 * trailing List item index removed.
 * @param {object} args Arguments.
 * @param {InternalLocaleCode} args.locale Current locale.
 * @param {Omit<GetFieldArgs, 'keyPath'>} args.getFieldArgs Arguments for getField function.
 * @returns {import('immutable').MapOf<any>} Immutable Map of entry metadata.
 * @see https://decapcms.org/docs/customization/#accessing-metadata
 */
export const getMetaData = ({ locale, getFieldArgs }) => {
  const { valueMap = {} } = getFieldArgs;
  // Use null-prototype objects, so a name or value like `constructor` or `__proto__` is an own key
  /** @type {Record<string, any>} */
  const metaData = Object.create(null);
  const lookUp = createReferenceLookup(locale);
  /**
   * Flat key paths at the top level.
   * @type {Set<string>}
   */
  const legacyKeys = new Set();
  /**
   * Collection names right under a List field’s name, for a List field with a single `field`.
   * @type {Map<string, Set<string>>}
   */
  const legacyListKeys = new Map();

  Object.entries(valueMap).forEach(([key, value]) => {
    const keyPath = /** @type {FieldKeyPath} */ (key);
    const field = getField({ ...getFieldArgs, keyPath });

    // Populate metadata for relation fields by looking up referenced entries
    if (field?.widget === 'relation') {
      // With the `collections` option, the metadata is nested under the collection of the target
      // owning the value
      const { refCollection, content: flatContent } = lookUp(
        /** @type {RelationField} */ (field),
        value,
      );

      if (!refCollection) {
        return;
      }

      // The referenced entry’s data is nested like that of the entry itself, as in Netlify/Decap
      // CMS, so a subfield is read with `getIn(['author', 'authors', 'jane', 'name', 'first'])`
      const content = flatContent ? unflattenMap(flatContent) : undefined;
      const metaDataPath = getMetaDataPath({ getFieldArgs, keyPath });

      // The legacy key drops a trailing index, but not a numeric subfield name, which the metadata
      // path keeps
      const legacyKey =
        metaDataPath.at(-1) === key.split('.').at(-1)
          ? key
          : key.replace(ITEM_INDEX_SUFFIX_REGEX, '');

      // Keep the legacy key unless it’s the same as the metadata path, as for a top-level field. It
      // differs for a nested field, e.g. `books.0.author`, and for the single subfield of a List
      // field, e.g. `tags`, whose metadata path is `['tags', 'tag']`
      const paths =
        metaDataPath.length === 1 && metaDataPath[0] === legacyKey
          ? [metaDataPath]
          : [metaDataPath, [legacyKey]];

      if (paths.length > 1) {
        // A field name can’t contain a dot, so a key with one is always a flat key path. Otherwise
        // it’s the List field’s own name, under which the single subfield’s name is the current
        // path, even if the subfield is named after the collection
        if (legacyKey.includes('.')) {
          legacyKeys.add(legacyKey);
        } else if (metaDataPath[1] !== refCollection) {
          getOrCreate(legacyListKeys, legacyKey, () => new Set()).add(refCollection);
        }
      }

      paths.forEach((path) => {
        const fieldMetaData = [...path, refCollection].reduce((parent, name) => {
          parent[name] ??= Object.create(null);

          return parent[name];
        }, metaData);

        fieldMetaData[value] = content;
      });
    }
  });

  const metaDataMap = /** @type {MapOf<any>} */ (getImmutable().fromJS(metaData));

  // Without any key to watch, leave the Map alone: an empty one is Immutable.js’s shared instance
  if (legacyKeys.size) {
    warnOnRead(metaDataMap, legacyKeys);
  }

  legacyListKeys.forEach((keys, name) => {
    warnOnRead(/** @type {any} */ (metaDataMap).get(name), keys);
  });

  return metaDataMap;
};
