import { stripFieldTagPrefix } from '$lib/services/common/template/utils';
import { applyTransformations } from '$lib/services/common/transformations';
import { getCollection } from '$lib/services/contents/collection';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { stripIndexFileName } from '$lib/services/contents/collection/nested';
import { getField, isFieldMultiple } from '$lib/services/contents/entry/fields';
import { getListValueKeys, ITEM_INDEX_SUFFIX_REGEX } from '$lib/services/contents/entry/key-paths';
import { getReferencedItem } from '$lib/services/contents/fields/relation/helpers/lookup';
import { getOptionLabel } from '$lib/services/contents/fields/select/helpers';
import { getListFormatter } from '$lib/services/contents/i18n';

/**
 * @import {
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * StringTransformation,
 * UnlistedEntry,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, RelationField, SelectField } from '$lib/types/public';
 */

/**
 * @typedef {(args: GetFieldArgs & {
 * locale: InternalLocaleCode,
 * transformations?: StringTransformation[],
 * pendingEntries?: UnlistedEntry[],
 * plainText?: boolean,
 * }) => string} GetDisplayValue
 * `getFieldDisplayValue()`, which is passed in because it calls back here.
 */

/**
 * @typedef {object} FieldReference
 * @property {FieldKeyPath} baseKeyPath Key path of the field referring to something else, e.g.
 * `tests`.
 * @property {string} tag What to read from it, e.g. `title`, which can be a reference of its own
 * like `author.@name`.
 * @property {RelationField | SelectField} fieldConfig Configuration of the Relation or Select
 * field, which is the single subfield in the case of a List field.
 * @property {boolean} isList Whether the field is the single subfield of a List field, so there is
 * one reference per list item.
 */

/**
 * Parse a key path reaching into what a Relation or Select field refers to with the `.@` separator,
 * e.g. `tests.@title` for a field of the related entry, or `test.@label` for the label of the
 * selected option. `@` is allowed in field names, so it’s only special right below such a field.
 * @param {GetFieldArgs} args Arguments. See `getField()`.
 * @returns {FieldReference | undefined} Reference, or `undefined` if the key path isn’t one.
 */
export const parseReference = ({ keyPath, ...args }) => {
  let index = keyPath.indexOf('.@');

  while (index !== -1) {
    const baseKeyPath = keyPath.slice(0, index);
    const field = getField({ ...args, keyPath: baseKeyPath });
    const subField = field?.widget === 'list' && 'field' in field ? field.field : undefined;
    const target = subField ?? field;

    if (target?.widget === 'relation' || target?.widget === 'select') {
      return {
        baseKeyPath,
        tag: keyPath.slice(index + 2),
        fieldConfig: /** @type {RelationField | SelectField} */ (target),
        isList: !!subField,
      };
    }

    index = keyPath.indexOf('.@', index + 1);
  }

  return undefined;
};

/**
 * Apply the transformations, if any, to a value and get the result as a string.
 * @param {any} value Value. An empty one is shown as an empty string rather than as “null”.
 * @param {StringTransformation[] | undefined} transformations String transformations.
 * @param {object} args Arguments.
 * @param {Field} [args.fieldConfig] Configuration of the field holding the value.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {boolean} [args.forDisplay] Whether the result is to be displayed. See
 * `applyTransformations()`.
 * @returns {string} Result.
 */
export const transformToString = (value, transformations, { fieldConfig, locale, forDisplay }) =>
  String(
    (transformations?.length
      ? applyTransformations({
          fieldConfig,
          value: value ?? '',
          transformations,
          locale,
          forDisplay,
        })
      : value) ?? '',
  );

/**
 * Get the display value of what a Relation field value refers to, e.g. the `title` of the related
 * entry.
 * @param {object} args Arguments.
 * @param {RelationField} args.fieldConfig Relation field configuration.
 * @param {any} args.value Stored value.
 * @param {string} args.tag What to read from the entry, like a tag of the `display_fields` option.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {StringTransformation[]} [args.transformations] String transformations.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones.
 * @param {boolean} [args.plainText] Whether to remove the Markdown syntax and HTML tags from a Rich
 * Text field value.
 * @param {GetDisplayValue} args.getDisplayValue Function getting the display value of a field.
 * @returns {string} Display value, or an empty string if there is nothing to read.
 */
const getRelatedDisplayValue = ({
  fieldConfig,
  value,
  tag,
  locale,
  transformations,
  pendingEntries,
  plainText,
  getDisplayValue,
}) => {
  const item =
    value !== undefined && value !== null && value !== ''
      ? getReferencedItem({ fieldConfig, value, locale, pendingEntries })
      : undefined;

  // With the `collections` option, it’s the collection of the target owning the value
  const collectionName = item?.target.collection ?? '';
  const fileName = item?.target.file;
  const collection = collectionName ? getCollection(collectionName) : undefined;

  if (!collection || !item) {
    return transformToString('', transformations, { locale });
  }

  const { refEntry, itemKeyPath } = item;

  if (tag === 'slug') {
    const slug = stripIndexFileName(collection, refEntry.slug);

    return transformToString(slug, transformations, { locale });
  }

  if (tag === 'locale') {
    // `_default` only stands for the lack of i18n support
    return transformToString(locale === '_default' ? '' : locale, transformations, { locale });
  }

  // A wildcard stands for the list item the value refers to, e.g. `cities.*.country`
  const keyPath = /** @type {FieldKeyPath} */ (
    itemKeyPath
      ? stripFieldTagPrefix(tag).replace(
          `${itemKeyPath.replace(ITEM_INDEX_SUFFIX_REGEX, '')}.*`,
          itemKeyPath,
        )
      : stripFieldTagPrefix(tag)
  );

  const {
    _i18n: { defaultLocale },
  } = collection;

  const args = {
    collectionName,
    fileName,
    keyPath,
    isIndexFile: isCollectionIndexFile(collection, refEntry),
    pendingEntries,
    plainText,
  };

  // Fall back to the referenced collection’s default locale, then `_default` (no i18n), like the
  // preview does
  const valueMap =
    [locale, defaultLocale]
      .map((_locale) => ({ _locale, content: refEntry.locales[_locale]?.content }))
      .find(
        ({ _locale, content }) =>
          !!content && !!getDisplayValue({ ...args, valueMap: content, locale: _locale }),
      )?.content ?? (refEntry.locales[defaultLocale] ?? refEntry.locales._default)?.content;

  return getDisplayValue({ ...args, valueMap, locale, transformations });
};

/**
 * Get the display value of the value or label of a selected Select field option.
 * @param {object} args Arguments.
 * @param {SelectField} args.fieldConfig Select field configuration.
 * @param {FlattenedEntryContent} args.valueMap Object holding current entry values.
 * @param {FieldKeyPath} args.keyPath Key path of the stored value.
 * @param {string} args.tag What to read from the option: `value` or `label`.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {StringTransformation[]} [args.transformations] String transformations.
 * @returns {string} Display value.
 */
const getSelectedOptionDisplayValue = ({
  fieldConfig,
  valueMap,
  keyPath,
  tag,
  locale,
  transformations,
}) => {
  let result;

  if (tag === 'value') {
    result = Object.hasOwn(valueMap, keyPath) ? valueMap[keyPath] : undefined;
  } else if (tag === 'label') {
    result = getOptionLabel({
      fieldConfig: { ...fieldConfig, multiple: false },
      valueMap,
      keyPath,
    });
  }

  // The transformations get the value as is, so `ternary` sees a stored `false` as false
  return transformToString(result, transformations, { fieldConfig, locale });
};

/**
 * Get the display value of a key path reaching into what a Relation or Select field refers to, e.g.
 * `tests.@title` or `test.@label`. The values of a multiple field, or of a List field with such a
 * single subfield, are listed.
 * @param {FieldReference} reference Parsed reference.
 * @param {object} args Arguments of `getFieldDisplayValue()`.
 * @param {FlattenedEntryContent} args.valueMap Object holding current entry values.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {StringTransformation[]} [args.transformations] String transformations.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones.
 * @param {boolean} [args.plainText] Whether to remove the Markdown syntax and HTML tags from a Rich
 * Text field value.
 * @param {GetDisplayValue} args.getDisplayValue Function getting the display value of a field.
 * @returns {string} Display value.
 */
export const getReferenceDisplayValue = (
  { baseKeyPath, tag, fieldConfig, isList },
  { valueMap, locale, transformations, pendingEntries, plainText, getDisplayValue },
) => {
  // A key path naming one item of a multiple field, e.g. `tests.0`, holds the value itself
  const multiple =
    (isList || isFieldMultiple(fieldConfig)) &&
    !['string', 'number', 'boolean'].includes(typeof valueMap[baseKeyPath]);

  /**
   * Get the display value of what one stored value refers to.
   * @param {FieldKeyPath} keyPath Key path of the stored value.
   * @param {StringTransformation[]} [itemTransformations] String transformations.
   * @returns {string} Display value.
   */
  const getItemDisplayValue = (keyPath, itemTransformations) =>
    fieldConfig.widget === 'relation'
      ? getRelatedDisplayValue({
          fieldConfig,
          value: Object.hasOwn(valueMap, keyPath) ? valueMap[keyPath] : undefined,
          tag,
          locale,
          transformations: itemTransformations,
          pendingEntries,
          plainText,
          getDisplayValue,
        })
      : getSelectedOptionDisplayValue({
          fieldConfig,
          valueMap,
          keyPath,
          tag,
          locale,
          transformations: itemTransformations,
        });

  // The transformations of a single value get what they would get from a field of its own
  if (!multiple) {
    return getItemDisplayValue(baseKeyPath, transformations);
  }

  // While those of multiple values get the list. Each item of a List field can hold multiple values
  // of its own
  const values = getListValueKeys(valueMap, baseKeyPath)
    .map((keyPath) => getItemDisplayValue(/** @type {FieldKeyPath} */ (keyPath)))
    .filter((value) => !!value);

  return transformToString(getListFormatter(locale).format(values), transformations, { locale });
};
