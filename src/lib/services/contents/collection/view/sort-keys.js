import { _ } from '@sveltia/i18n';
import { unique } from '@sveltia/utils/array';

import { resolveDateTimeKeyPath } from '$lib/services/config/date-time-fields';
import { allEntries } from '$lib/services/contents';
import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import { isFolderOption } from '$lib/services/contents/collection/nested/folder-options';
import { isArrayFileCollection } from '$lib/services/contents/collection/predicates';
import { listCollection } from '$lib/services/contents/collection/view/list-collection';
import { parseCustomSortableFields } from '$lib/services/contents/collection/view/options';
import { SUMMARY_COLUMN_KEY } from '$lib/services/contents/collection/view/table-keys';
import {
  getSingleTagName,
  isTemplateKey,
  METADATA_TEMPLATE_TAGS,
  normalizeViewKey,
} from '$lib/services/contents/collection/view/template-keys';
import { getField } from '$lib/services/contents/entry/fields';
import { getDateTimeProperty } from '$lib/services/contents/fields/date-time/properties';
import { storesNumber } from '$lib/services/contents/fields/number/helpers';
import { getLocalizedOption } from '$lib/services/contents/i18n/options';
import { isNumeric } from '$lib/services/utils/number';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * InternalEntryCollection,
 * ParsedSortableFields,
 * SortingConditions,
 * SortKey,
 * SortOrder,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Default sort keys for the entry collection. In addition to the `title`, `date`, `author` and
 * `description` fields supported by Netlify/Decap CMS, it also includes `name` for the entry name
 * field, which is used by Sveltia CMS to infer the entry title.
 * @see https://decapcms.org/docs/configuration-options/#sortable_fields
 * @see https://sveltiacms.app/docs/collections/entries/views#sorting
 */
export const DEFAULT_SORT_KEYS = ['title', 'name', 'date', 'author', 'description'];

/**
 * Supported sort orders.
 * @type {SortOrder[]}
 */
export const SORT_ORDERS = ['ascending', 'descending'];

/**
 * Common date field keys that require special handling in sorting.
 * @type {string[]}
 */
export const DATE_FIELDS = ['date', 'commit_date'];

/**
 * Map of special sort keys and their types.
 * @type {Record<string, StringConstructor | DateConstructor>}
 */
export const SPECIAL_SORT_KEY_TYPES = {
  slug: String,
  commit_author: String,
  commit_date: Date,
  [SUMMARY_COLUMN_KEY]: String,
  _manual: String,
};

/**
 * List of special sort keys.
 * @type {string[]}
 */
export const SPECIAL_SORT_KEYS = Object.keys(SPECIAL_SORT_KEY_TYPES);

/**
 * Get default sort keys for the entry collection.
 * @param {FieldKeyPath | undefined} customIdField Custom ID field key path.
 * @returns {ParsedSortableFields} Parsed sortable fields configuration.
 */
export const getDefaultSortKeys = (customIdField) => {
  if (customIdField) {
    // Filter out the custom ID field from DEFAULT_SORT_KEYS to avoid duplicates
    const filteredDefaultKeys = DEFAULT_SORT_KEYS.filter((key) => key !== customIdField);

    return {
      keys: [customIdField, ...filteredDefaultKeys],
      defaultKey: customIdField,
    };
  }

  return { keys: [...DEFAULT_SORT_KEYS] };
};

/**
 * Replace the templates that stand for a plain key in parsed sortable fields, e.g. `{{date}}` with
 * `date`, in the keys, labels and default key alike, so they still match one another.
 * @param {string} collectionName Collection name.
 * @param {ParsedSortableFields} parsed Parsed sortable fields. The keys can be the configured
 * `sortable_fields` array itself, so nothing is modified in place.
 * @returns {ParsedSortableFields} Normalized copy.
 */
const normalizeSortableFields = (collectionName, { keys, labels, defaultKey, defaultOrder }) => ({
  keys: keys.map((key) => normalizeViewKey(collectionName, key)),
  labels:
    labels &&
    Object.fromEntries(
      Object.entries(labels).map(([key, label]) => [normalizeViewKey(collectionName, key), label]),
    ),
  defaultKey: defaultKey && normalizeViewKey(collectionName, defaultKey),
  defaultOrder,
});

/**
 * Get sort configuration for the given collection.
 * @param {object} args Arguments.
 * @param {InternalEntryCollection} args.collection Collection.
 * @param {boolean} args.isCommitAuthorAvailable Whether the entries in the collection have a commit
 * author. Available for some Git-based backends.
 * @param {boolean} args.isCommitDateAvailable Whether the entries in the collection have a commit
 * date. Available for some Git-based backends.
 * @returns {{ keys: string[], labels?: Record<string, string>, default: SortingConditions }} A list
 * of sortable fields, custom labels given in the configuration, and default sort conditions.
 */
export const getSortConfig = ({ collection, isCommitAuthorAvailable, isCommitDateAvailable }) => {
  const {
    name: collectionName,
    identifier_field: customIdField,
    sortable_fields: customSortableFields,
    summary: summaryTemplate,
    _i18n: { i18nEnabled, canonicalSlug },
  } = collection;

  const parsed = normalizeSortableFields(
    collectionName,
    customSortableFields
      ? parseCustomSortableFields(customSortableFields)
      : getDefaultSortKeys(customIdField),
  );

  /**
   * Point a key naming a DateTime field with the `fields` option to its date. The configured keys
   * are already pointed there, unlike the default ones.
   * @param {string} key Key.
   * @returns {string} Key.
   */
  const resolveKey = (key) =>
    resolveDateTimeKeyPath(/** @type {any} */ (collection).fields ?? [], key);

  let keys = parsed.keys.map(resolveKey);
  let { defaultKey, defaultOrder } = parsed;
  const { labels } = parsed;

  defaultKey &&= resolveKey(defaultKey);

  // Special handling for summary field: if the collection has a summary template defined, we add
  // `_summary` as a special sort key, which uses the generated summary value
  if (summaryTemplate) {
    keys.unshift(SUMMARY_COLUMN_KEY);
  }

  // Make sure the keys are valid field keys or special keys. The canonical slug key,
  // `translationKey` by default, is part of the content of each localized entry without being a
  // field, so it can be used as a sort key when i18n is enabled. This has to come first: the
  // default `date` and `author` keys only stand in for the commit date and author when the
  // collection has such fields
  const specialKeys = i18nEnabled ? [...SPECIAL_SORT_KEYS, canonicalSlug.key] : SPECIAL_SORT_KEYS;

  // A template that isn’t a plain key in disguise, e.g. `{{dirname}}`, sorts by its result
  keys = unique(keys).filter(
    (key) =>
      !!key &&
      (specialKeys.includes(key) ||
        isTemplateKey(key) ||
        !!getField({ collectionName, keyPath: key })),
  );

  const hasCommitAuthorKey = keys.includes('commit_author');
  const hasCommitDateKey = keys.includes('commit_date');
  // An entry stored in a file with the other entries of the collection carries the file’s last
  // commit, which is about whichever entry was changed last, so it doesn’t tell the entries apart
  const isArrayFile = isArrayFileCollection(collection);

  if (isCommitAuthorAvailable && !isArrayFile) {
    if (!keys.includes(resolveKey('author')) && !hasCommitAuthorKey) {
      keys.push('commit_author');
    }
  } else if (hasCommitAuthorKey) {
    keys = keys.filter((key) => key !== 'commit_author');
  }

  if (isCommitDateAvailable && !isArrayFile) {
    if (!keys.includes(resolveKey('date')) && !hasCommitDateKey) {
      keys.push('commit_date');
    }
  } else if (hasCommitDateKey) {
    keys = keys.filter((key) => key !== 'commit_date');
  }

  // If the collection allows reordering, expose a single special `_manual` sort key that maps to
  // the order field. We hide the raw order field key from the dropdown — even if the user listed it
  // in `sortable_fields` — to avoid showing two equivalent options.
  const orderKey = getOrderFieldKey(collection);

  // An entry collection storing all the entries in one file keeps them in the order of the array,
  // so the manual order is always available there
  if (orderKey || isArrayFileCollection(collection)) {
    keys = keys.filter((key) => key !== orderKey);

    if (!keys.includes('_manual')) {
      keys.unshift('_manual');
    }

    // A default given for a folder takes precedence over the manual order
    const hasFolderDefault =
      isFolderOption(collection, 'sortable_fields') &&
      !!parsed.defaultKey &&
      keys.includes(parsed.defaultKey);

    if (!hasFolderDefault) {
      defaultKey = '_manual';
      defaultOrder = 'ascending';
    }
  }

  defaultKey = defaultKey && keys.includes(defaultKey) ? defaultKey : keys[0];
  defaultOrder ??= defaultKey ? 'ascending' : undefined;

  return {
    keys,
    labels,
    default: {
      key: defaultKey,
      order: defaultOrder,
    },
  };
};

/**
 * Get the type of the given key, which can be a field key path or one of the entry metadata keys.
 * @param {object} args Arguments.
 * @param {string} args.key Key.
 * @param {Field | undefined} args.fieldConfig Field configuration object.
 * @returns {StringConstructor | BooleanConstructor | NumberConstructor | DateConstructor} Type of
 * the key.
 */
export const getSortKeyType = ({ key, fieldConfig }) => {
  // A field named after an `Object.prototype` member, e.g. `constructor`, isn’t a special key
  if (Object.hasOwn(SPECIAL_SORT_KEY_TYPES, key)) {
    return SPECIAL_SORT_KEY_TYPES[key];
  }

  if (fieldConfig?.widget === 'boolean') {
    return Boolean;
  }

  // A Compute field yielding a number has the same `value_type` option, but defaults to `string`
  if (fieldConfig && storesNumber(fieldConfig)) {
    return Number;
  }

  return String;
};

/**
 * Resolve the given sort key to the key of the field it sorts by. The `_manual` key stands for the
 * order field when that is a configured field, e.g. a Number field named `weight`, so it’s labelled
 * and typed like the field.
 * @param {InternalEntryCollection} collection Collection.
 * @param {string} key Sort key.
 * @returns {string} Order field key for `_manual` backed by a configured field, otherwise `key`.
 * @see https://github.com/sveltia/sveltia-cms/issues/1169
 */
export const resolveSortFieldKey = (collection, key) => {
  const orderKey = key === '_manual' ? getOrderFieldKey(collection) : undefined;

  return orderKey && getField({ collectionName: collection.name, keyPath: orderKey })
    ? orderKey
    : key;
};

/**
 * Get a field’s label by key.
 * @param {object} args Arguments.
 * @param {InternalEntryCollection} args.collection Collection.
 * @param {FieldKeyPath | string} args.key Field key path or one of other entry metadata property
 * keys: `slug`, `commit_author` and `commit_date`. It can also be a template, e.g. `{{dirname}}`.
 * @returns {string} Label. For a nested field, it would be something like `Name – English`.
 */
export const getSortKeyLabel = ({ collection, key }) => {
  // This has to come first, so a template isn’t split at its dots
  if (isTemplateKey(key)) {
    const tagName = getSingleTagName(key);

    // A single tag is labelled like the metadata or field it shows; a longer template, such as
    // `{{dirname}}/{{filename}}`, by itself, as there is nothing to name it after
    if (!tagName) {
      return key;
    }

    return METADATA_TEMPLATE_TAGS.includes(tagName)
      ? _(`table_column_keys.${tagName}`)
      : getSortKeyLabel({ collection, key: tagName });
  }

  if ([...SPECIAL_SORT_KEYS, 'name'].includes(key)) {
    return _(`sort_keys.${key}`);
  }

  if (key.includes('.')) {
    return key
      .split('.')
      .map((_key, index, arr) => {
        if (isNumeric(_key)) {
          return undefined;
        }

        const keyPath = arr.slice(0, index + 1).join('.');
        const field = getField({ collectionName: collection.name, keyPath });

        // A date in a DateTime field with the `fields` option is labelled like the field
        if (getDateTimeProperty(field) === 'datetime') {
          return undefined;
        }

        // A segment after `.@`, which reads from a related entry or option, names no field here
        return (
          getLocalizedOption({ config: field, option: 'label' }) ||
          (field ? _key : _key.replace(/^@/, ''))
        );
      })
      .filter(Boolean)
      .join(' – ');
  }

  const field = collection.fields?.find(({ name }) => name === key);

  return getLocalizedOption({ config: field, option: 'label' }) || key;
};

/**
 * List of available sort keys for the selected entry collection. A key is labelled with the
 * `label` given in the `sortable_fields` option, if any. `getSortKeyLabel()` may return a localized
 * label, and it reads the current app locale, so the list is also recomputed when the locale
 * changes. A key sorted as a number is marked as such, so that the sort menu words its orders for
 * one, e.g. “small to large”.
 * @type {{ readonly current: SortKey[] }}
 */
export const sortKeys = createDerivedState(() => {
  const collection = listCollection.current;

  // Disable sorting for file/singleton collection
  if (collection?._type !== 'entry') {
    return [];
  }

  const { current: _allEntries } = allEntries;

  const { keys, labels } = getSortConfig({
    collection,
    isCommitAuthorAvailable: _allEntries.some((entry) => !!entry.commitAuthor),
    isCommitDateAvailable: _allEntries.some((entry) => !!entry.commitDate),
  });

  return keys.map((key) => {
    const fieldKey = resolveSortFieldKey(collection, key);
    const fieldConfig = getField({ collectionName: collection.name, keyPath: fieldKey });

    const label =
      labels?.[key] ?? labels?.[fieldKey] ?? getSortKeyLabel({ collection, key: fieldKey });

    /** @type {SortKey} */
    const sortKey = { key, label };

    if (getSortKeyType({ key: fieldKey, fieldConfig }) === Number) {
      sortKey.type = 'number';
    }

    return sortKey;
  });
});
