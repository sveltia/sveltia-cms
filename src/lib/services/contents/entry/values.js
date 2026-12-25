import { applyTransformations } from '$lib/services/common/transformations';
import { getCollection } from '$lib/services/contents/collection';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { LOCALES_KEY } from '$lib/services/contents/collection/view/table-keys';
import { resolveDateTimeValue } from '$lib/services/contents/entry/date-time';
import { getField, isFieldMultiple } from '$lib/services/contents/entry/fields';
import {
  getKeysByPrefix,
  getListIndexKeys,
  getListItemKeys,
} from '$lib/services/contents/entry/key-paths';
import {
  getReferenceDisplayValue,
  parseReference,
  transformToString,
} from '$lib/services/contents/entry/reference';
import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { getDateTimeFieldDisplayValue } from '$lib/services/contents/fields/date-time/display';
import { getDateTimeProperty } from '$lib/services/contents/fields/date-time/properties';
import { getNumberFormatter, storesNumber } from '$lib/services/contents/fields/number/helpers';
import { getReferencedOptionLabel } from '$lib/services/contents/fields/relation/helpers/field-options';
import { getOptionLabel } from '$lib/services/contents/fields/select/helpers';
import { getCanonicalLocale, getListFormatter } from '$lib/services/contents/i18n';
import { getCommitAuthorName } from '$lib/services/utils/commit-author';
import { stripMarkdown } from '$lib/services/utils/markdown';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * StringTransformation,
 * UnlistedEntry,
 * } from '$lib/types/private';
 * @import {
 * DateTimeField,
 * Field,
 * FieldKeyPath,
 * RelationField,
 * SelectField,
 * } from '$lib/types/public';
 */

/**
 * Check whether the given field is a Rich Text field.
 * @param {Field | undefined} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
const isRichTextField = (fieldConfig) =>
  RICH_TEXT_FIELD_TYPES.includes(/** @type {string} */ (fieldConfig?.widget));

/**
 * Get the display value of a List field with a single subfield, or with strings as items.
 * @param {object} args Arguments.
 * @param {boolean} args.hasSubField Whether the list has a single subfield.
 * @param {FlattenedEntryContent} args.valueMap Entry values.
 * @param {FieldKeyPath} args.keyPath Key path of the list field.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {(itemKeyPath: FieldKeyPath) => string} args.getItemDisplayValue Function to get the
 * display value of one item of a list with a single subfield.
 * @returns {string} Display values of the items.
 */
const getListDisplayValue = ({ hasSubField, valueMap, keyPath, locale, getItemDisplayValue }) => {
  // An item holding multiple values of its own has nothing at its own key path
  const itemKeys = getListIndexKeys(valueMap, keyPath);

  // An item of a single subfield list is resolved like its subfield, which can hold a number, a
  // boolean or the value of a Select option, while that of a simple list holds a string
  const values = hasSubField
    ? itemKeys.map(getItemDisplayValue)
    : itemKeys.map((key) => valueMap[key]).filter((val) => typeof val === 'string');

  return getListFormatter(locale).format(values.filter((val) => !!val));
};

/**
 * Get a field’s display value that matches the given field name (key path).
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {string} [args.componentName] Name of the rich text editor component whose field the key
 * path points to. The key path and the value map then come without the component’s key path
 * prefix.
 * @param {FlattenedEntryContent} [args.valueMap] Object holding current entry values.
 * @param {FieldKeyPath} args.keyPath Key path, e.g. `author.name`. It can reach into what a
 * Relation or Select field refers to with `.@`, e.g. `author.@name`; see `parseReference()`.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {StringTransformation[]} [args.transformations] String transformations.
 * @param {boolean} [args.isIndexFile] Whether the corresponding entry is the collection’s special
 * index file used specifically in Hugo.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones, which a
 * Relation field value can refer to.
 * @param {boolean} [args.plainText] Whether to remove the Markdown syntax and HTML tags from a Rich
 * Text field value, e.g. for a summary.
 * @param {boolean} [args.forDisplay] Whether the value is to be displayed, which is the default.
 * The value of a Compute field, which is stored, keeps a date stored in UTC as it is.
 * @returns {string} Resolved display value.
 */
export const getFieldDisplayValue = ({
  collectionName,
  fileName,
  componentName = undefined,
  valueMap = {},
  keyPath: fieldKeyPath,
  locale,
  transformations,
  isIndexFile = false,
  pendingEntries = undefined,
  plainText = false,
  forDisplay = true,
}) => {
  let keyPath = fieldKeyPath;

  const reference = keyPath.includes('.@')
    ? parseReference({ collectionName, fileName, componentName, valueMap, keyPath, isIndexFile })
    : undefined;

  if (reference) {
    return getReferenceDisplayValue(reference, {
      valueMap,
      locale,
      transformations,
      pendingEntries,
      plainText,
      /**
       * Get the display value of a field of the related entry.
       * @param {Parameters<typeof getFieldDisplayValue>[0]} args Arguments.
       * @returns {string} Display value.
       */
      getDisplayValue: (args) => getFieldDisplayValue({ ...args, forDisplay }),
    });
  }

  let fieldConfig = getField({
    collectionName,
    fileName,
    componentName,
    valueMap,
    keyPath,
    isIndexFile,
  });

  // A DateTime field with the `fields` option shows its date, in the time zone stored next to it
  ({ fieldConfig, keyPath } = resolveDateTimeValue({ fieldConfig, keyPath, valueMap }));

  // A field named after an `Object.prototype` member, e.g. `constructor`, mustn’t resolve to that
  // member when the entry lacks the field
  let value = Object.hasOwn(valueMap, keyPath) ? valueMap[keyPath] : undefined;

  // If the field doesn’t exist in `valueMap` and transformations are applied, apply them to an
  // empty string, like an entry summary does, so that `default()` can fill in the missing value. A
  // field with multiple values has them under item keys instead, e.g. `tags.0`
  if (
    value === undefined &&
    transformations?.length &&
    !getListIndexKeys(valueMap, keyPath).length
  ) {
    return transformToString('', transformations, { fieldConfig, locale, forDisplay });
  }

  // `ternary` gets the stored value, so `false` and `0` are taken as false rather than as the label
  // or formatted number shown for them. A list or object is resolved as usual, as even an empty one
  // would be taken as true
  if (
    value !== undefined &&
    (typeof value !== 'object' || value === null) &&
    transformations?.some(({ method }) => method === 'ternary')
  ) {
    return transformToString(value, transformations, { fieldConfig, locale, forDisplay });
  }

  if (fieldConfig?.widget === 'datetime') {
    // If the `date` transformation is provided, do nothing; it should be used instead of the field
    // `format` option, so the keep the original value for `applyTransformations()`
    if (!transformations?.some(({ method }) => method === 'date')) {
      value = getDateTimeFieldDisplayValue({
        locale,
        fieldConfig: /** @type {DateTimeField} */ (fieldConfig),
        currentValue: value,
        forDisplay,
      });
    }
  }

  if (fieldConfig?.widget === 'relation') {
    value = getReferencedOptionLabel({
      fieldConfig: /** @type {RelationField} */ (fieldConfig),
      valueMap,
      keyPath,
      locale,
      pendingEntries,
      forDisplay,
    });
  }

  if (fieldConfig?.widget === 'select') {
    value = getOptionLabel({
      fieldConfig: /** @type {SelectField} */ (fieldConfig),
      valueMap,
      keyPath,
    });
  }

  // A list of subfields or variable types has no value of its own to show
  if (fieldConfig?.widget === 'list' && !('fields' in fieldConfig) && !('types' in fieldConfig)) {
    value = getListDisplayValue({
      hasSubField: 'field' in fieldConfig,
      valueMap,
      keyPath,
      locale,
      /**
       * Get the display value of one item.
       * @param {FieldKeyPath} itemKeyPath Key path of the item.
       * @returns {string} Display value.
       */
      getItemDisplayValue: (itemKeyPath) =>
        getFieldDisplayValue({
          collectionName,
          fileName,
          componentName,
          valueMap,
          keyPath: itemKeyPath,
          locale,
          isIndexFile,
          pendingEntries,
          plainText,
          forDisplay,
        }),
    });
  }

  // A number stored by a Number field or a Compute field is formatted for display. An empty field,
  // stored as `null` or an empty string, or missing, is left empty rather than formatted as `0` or
  // `NaN`
  if (
    fieldConfig &&
    storesNumber(fieldConfig) &&
    value !== null &&
    value !== undefined &&
    value !== ''
  ) {
    const number = Number(value);

    // Text that isn’t a number, which the editor stores so it can be reported as invalid, is shown
    // as is rather than as `NaN`
    if (!Number.isNaN(number)) {
      value = getNumberFormatter(getCanonicalLocale(locale)).format(number);
    }
  }

  if (plainText && isRichTextField(fieldConfig) && typeof value === 'string') {
    value = stripMarkdown(value);
  }

  if (Array.isArray(value)) {
    value = getListFormatter(locale).format(value);
  }

  if (transformations?.length) {
    // An empty value stored as `null` mustn’t be shown as the text “null”, e.g. by `date`
    value = applyTransformations({
      fieldConfig,
      value: value ?? '',
      transformations,
      locale,
      forDisplay,
    });
  }

  // Return an empty string if the value is null or undefined
  return String(value ?? '');
};

/**
 * Get the display value of the first visible field that has a non-empty value.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.valueMap Entry content.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {GetFieldArgs} args.getFieldArgs Arguments for `getField`.
 * @param {string} args.keyPathPrefix Key path prefix that a candidate must start with, e.g.
 * `authors.0.`.
 * @param {boolean} [args.plainText] Whether to remove the Markdown syntax and HTML tags from a Rich
 * Text field value.
 * @param {(keyPath: FieldKeyPath) => boolean} [args.isFieldHidden] Function to check whether a
 * field is hidden because of its `condition` option, so its value is skipped.
 * @returns {string} Display value of the first visible field that has a non-empty value. If no such
 * field is found, returns an empty string.
 */
export const getVisibleFieldDisplayValue = ({
  valueMap,
  locale,
  keyPath,
  keyPathPrefix,
  getFieldArgs,
  plainText = false,
  isFieldHidden = undefined,
}) => {
  // Find the first visible item key path that has a non-empty value. `title` and `name` are
  // preferred, so they’re tried ahead of the map’s own order.
  const visibleItemKeyPath = [
    `${keyPath}.title`,
    `${keyPath}.name`,
    ...getKeysByPrefix(valueMap, keyPathPrefix),
  ].find((_keyPath) => {
    const value = valueMap[_keyPath];

    if (
      !_keyPath.startsWith(keyPathPrefix) ||
      !(isNonEmptyString(value) || (typeof value === 'number' && !Number.isNaN(value)))
    ) {
      return false;
    }

    const fieldConfig = getField({ ...getFieldArgs, keyPath: _keyPath });

    return (
      !!fieldConfig &&
      fieldConfig.widget !== 'hidden' &&
      // A time zone says nothing about an item
      getDateTimeProperty(fieldConfig) !== 'timezone' &&
      !isFieldHidden?.(_keyPath)
    );
  });

  if (visibleItemKeyPath) {
    return getFieldDisplayValue({
      ...getFieldArgs,
      keyPath: visibleItemKeyPath,
      locale,
      plainText,
    });
  }

  return '';
};

/**
 * Get an entry’s field value by locale and key.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {string} args.collectionName Name of a collection that the entry belongs to.
 * @param {FieldKeyPath | string} args.key Field key path or one of other entry metadata property
 * keys: `slug`, `commit_author`, `commit_date` and `_locales`.
 * @param {boolean} [args.resolveRef] Whether to resolve the referenced value if the target field is
 * a relation field.
 * @returns {any} Value. An array of the item values for a multi-value field — a List field, or a
 * Relation, Select or media field with `multiple: true` — or of the subfield values for an Object
 * field or a List field with subfields, which are stored flattened, so nothing lives at the field’s
 * own key path.
 */
export const getPropertyValue = ({ entry, locale, collectionName, key, resolveRef = true }) => {
  const { slug, locales, commitAuthor, commitDate } = entry;

  if (key === 'slug') {
    return slug;
  }

  if (key === 'commit_author') {
    return getCommitAuthorName(commitAuthor);
  }

  if (key === 'commit_date') {
    return commitDate;
  }

  // The locales the entry exists in, sorted so that a view group for a combination of locales is
  // named the same for every entry. There are none without i18n, where the only key is the internal
  // `_default` locale code
  // @see https://github.com/sveltia/sveltia-cms/issues/546
  if (key === LOCALES_KEY) {
    return getCollection(collectionName)?._i18n.i18nEnabled
      ? Object.keys(locales).sort()
      : undefined;
  }

  const { content } = locales[locale] ?? {};

  if (content === undefined) {
    return undefined;
  }

  const collection = getCollection(collectionName);

  if (!collection) {
    return undefined;
  }

  const isIndexFile = isCollectionIndexFile(collection, entry);
  const fieldConfig = getField({ collectionName, keyPath: key, isIndexFile });

  // Resolve the displayed value for a relation field
  if (resolveRef && fieldConfig?.widget === 'relation') {
    return getReferencedOptionLabel({
      fieldConfig: /** @type {RelationField} */ (fieldConfig),
      valueMap: content,
      keyPath: key,
      locale,
    });
  }

  // Gather the items of a multi-value field, which are flattened under `key.0`, `key.1` and so on,
  // so a view filter can match any of them
  // @see https://github.com/sveltia/sveltia-cms/issues/997
  if (fieldConfig && (fieldConfig.widget === 'list' || isFieldMultiple(fieldConfig))) {
    const itemKeys = getListItemKeys(content, key);

    if (itemKeys.length) {
      return itemKeys.map((itemKey) => content[itemKey]);
    }
  }

  // A field named after an `Object.prototype` member, e.g. `constructor`, mustn’t resolve to that
  // member when the entry lacks the field
  const ownValue = Object.hasOwn(content, key) ? content[key] : undefined;

  // Gather the subfield values of an Object field, or a List field with subfields, which are
  // flattened under `key.name`, `key.0.name` and so on, so nothing lives at the field’s own key
  // path unless it’s `null`. A view filter can then tell whether it has a value, or match any of
  // the subfield values
  // @see https://github.com/sveltia/sveltia-cms/issues/1004
  if (
    ownValue === undefined &&
    (fieldConfig?.widget === 'object' || fieldConfig?.widget === 'list')
  ) {
    const subKeys = getKeysByPrefix(content, `${key}.`);

    if (subKeys.length) {
      return subKeys.map((subKey) => content[subKey]);
    }
  }

  return ownValue;
};
