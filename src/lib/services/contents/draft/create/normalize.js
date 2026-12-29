import { isObject } from '@sveltia/utils/object';

import { populateDefaultValue } from '$lib/services/contents/draft/defaults';
import {
  getItemIndexes,
  hasChildKeys,
  indexContent,
} from '$lib/services/contents/entry/content-index';
import { getFieldKind, isFieldMultiple } from '$lib/services/contents/entry/fields';
import { isKeyPathWithin } from '$lib/services/contents/entry/key-paths';
import { deleteSubtree, isPlaceholder } from '$lib/services/contents/entry/subtree';
import { MEDIA_FIELD_TYPES, STRING_VALUE_FIELD_TYPES } from '$lib/services/contents/fields';
import { syncDuplicateKeys } from '$lib/services/contents/fields/key-value/duplicate-keys';
import { alignPairOrder } from '$lib/services/contents/fields/key-value/pairs';
import { hasRequiredSingleItem } from '$lib/services/contents/fields/list/defaults';
import { getListFieldInfo } from '$lib/services/contents/fields/list/helpers';
import { isPairedList } from '$lib/services/contents/fields/list/pairing';
import { getFlatSubFields } from '$lib/services/contents/fields/list/subfields';
import { getLocalizedFieldValue } from '$lib/services/contents/fields/locale';
import { isFieldUnsettable, isUnsetOptionEnabled } from '$lib/services/contents/fields/unset';
import {
  getPairedKeyPath,
  isDuplicateIfEmptyField,
  isFieldEmpty,
} from '$lib/services/contents/i18n/duplicate-if-empty';
import { isFieldMirrored, isFieldTranslatable } from '$lib/services/contents/i18n/fields';

/**
 * @import {
 * ContentIndex,
 * ContentRepair,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * NormalizeContentArgs,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * FieldWithSubFields,
 * FieldWithTypes,
 * ListField,
 * ListFieldWithSubField,
 * NumberField,
 * } from '$lib/types/public';
 */

/**
 * @typedef {object} NormalizeFieldArgs
 * @property {Field} field Field configuration.
 * @property {FieldKeyPath} keyPath Key path of the field within the content.
 * @property {FlattenedEntryContent} content Flattened entry content, modified in place.
 * @property {ContentIndex} index Index of the content as it was before normalization.
 * @property {InternalLocaleCode} locale Locale of the content.
 * @property {InternalLocaleCode} defaultLocale Default locale of the entry draft.
 * @property {FlattenedEntryContent} [defaultLocaleContent] Already normalized content for the
 * default locale, used as the source for fields with the `duplicate` i18n strategy.
 * @property {boolean} [fillDefaults] Whether to fill in the values missing from the content.
 * @property {(keyPath: FieldKeyPath) => void} [onUnconvertible] Function called with the key path
 * of each value that can’t be converted to its field type.
 * @property {(repair: ContentRepair) => void} [onRepair] Function called for each stored value that
 * is repaired. See `NormalizeContentArgs`.
 * @property {Field['i18n']} [inheritedI18n] `i18n` option of the nearest ancestor field that has
 * one, which applies to a field without the option of its own.
 * @property {Record<FieldKeyPath, string>} [variableTypes] Type names of the variable type objects
 * and list items along the key path, keyed by the key path of their type key, e.g.
 * `{ 'blocks.1.type': 'latest' }`. The field resolves to the same configuration in the default
 * locale only if it holds the same types there.
 * @property {boolean} [copied] Whether the content at the key path has just been copied from the
 * default locale along with the List or Object field it belongs to.
 * @property {Field[]} [siblings] Subfields of the Object field or list item the field belongs to.
 */

/**
 * @typedef {NormalizeFieldArgs & {
 * setRepair: (repair: ContentRepair['repair']) => void,
 * }} ReconcileValueArgs
 */

/**
 * @typedef {ReconcileValueArgs & { fieldType: string }} ReconcileScalarValueArgs
 */

/**
 * @typedef {ReconcileValueArgs & { hasSubFields: boolean }} ReconcileListValueArgs
 */

/**
 * Field types holding a value whose shape we can’t predict, so it’s taken as-is: the Hidden field
 * accepts anything, the KeyValue and Code fields have their own nested shape, and custom field
 * types are up to the developer.
 */
const OPAQUE_FIELD_TYPES = ['code', 'hidden', 'keyvalue'];
/**
 * Values read as `true` in a Boolean field, in lowercase. Besides `true`, a YAML 1.1 parser, which
 * tools like Jekyll still use, reads `yes`, `on` and `y` as `true`, while the YAML 1.2 parser gives
 * them as strings. A number is converted to a string first, so `1` is included too.
 */
const TRUTHY_BOOLEAN_STRINGS = ['true', 'yes', 'on', 'y', '1'];
/**
 * Values read as `false` in a Boolean field, in lowercase. See {@link TRUTHY_BOOLEAN_STRINGS}.
 */
const FALSY_BOOLEAN_STRINGS = ['false', 'no', 'off', 'n', '0'];

/**
 * Check whether a stored value stands for no value, so dropping or converting it loses nothing.
 * @param {any} value Value.
 * @returns {boolean} Result.
 */
const isBlankValue = (value) =>
  value === undefined || value === null || value === '' || isPlaceholder(value);

/**
 * Drop a value stored at a key path that also has children. `unflatten()` lets such a value win and
 * silently throws the children away, so an Object field whose file value is a plain string would
 * lose everything the user typed into its sub-fields on the next save.
 * @param {FlattenedEntryContent} content Flattened entry content, modified in place.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Whether a value that isn’t blank has been dropped, and so is lost.
 */
const discardConflictingValue = (content, keyPath) => {
  if (!Object.hasOwn(content, keyPath) || isPlaceholder(content[keyPath])) {
    return false;
  }

  const lost = !isBlankValue(content[keyPath]);

  delete content[keyPath];

  return lost;
};

/**
 * Reconcile the value of a scalar field with its configuration.
 * @param {ReconcileScalarValueArgs} args Arguments.
 * @returns {boolean} Whether the stored value can be kept, after coercion if needed. `false` means
 * it has been discarded and the caller should fill in the default value instead.
 */
const reconcileScalarValue = ({ field, fieldType, keyPath, content, index, setRepair }) => {
  if (hasChildKeys(index, keyPath)) {
    const [firstItemIndex] = getItemIndexes(index, keyPath);

    // The file holds a list where a single value is expected, which happens when a field is changed
    // from multiple to single. Keep the first item and drop the rest
    if (firstItemIndex !== undefined) {
      const firstItem = content[`${keyPath}.${firstItemIndex}`];

      deleteSubtree(content, keyPath);
      content[keyPath] = firstItem;
      // There is no value at the item key path if the item is an object or list, which is lost
      setRepair(firstItem === undefined ? 'discarded' : 'converted');
    } else {
      // The file holds an object where a single value is expected; there is nothing to salvage
      deleteSubtree(content, keyPath);

      return false;
    }
  }

  const value = content[keyPath];

  // An empty object or array is as good as no value at all
  if (isObject(value) || Array.isArray(value)) {
    deleteSubtree(content, keyPath);

    return false;
  }

  if (STRING_VALUE_FIELD_TYPES.includes(fieldType)) {
    if (typeof value !== 'string') {
      // A number, boolean or null read from the file: stringify it rather than dropping it, which
      // is also what the field editor would end up writing back
      content[keyPath] = String(value ?? '');

      if (value !== null && value !== undefined) {
        setRepair('converted');
      }
    }

    return true;
  }

  if (fieldType === 'boolean') {
    if (typeof value !== 'boolean') {
      const normalized = typeof value === 'string' ? value.trim().toLowerCase() : String(value);
      const isTrue = TRUTHY_BOOLEAN_STRINGS.includes(normalized);

      if (!isTrue && !FALSY_BOOLEAN_STRINGS.includes(normalized)) {
        return false;
      }

      content[keyPath] = isTrue;
      setRepair('converted');
    }

    return true;
  }

  if (fieldType === 'number') {
    const { value_type: valueType = 'int' } = /** @type {NumberField} */ (field);

    // The `int` and `float` value types are stored as a number or `null`; the string variants keep
    // whatever the user typed, so any primitive will do
    if (valueType !== 'int' && valueType !== 'float') {
      return true;
    }

    if (typeof value === 'number' || value === null) {
      return true;
    }

    const parsedValue = typeof value === 'string' ? Number(value.trim()) : Number.NaN;

    if (value === '' || Number.isNaN(parsedValue)) {
      return false;
    }

    content[keyPath] = parsedValue;
    setRepair('converted');
  }

  return true;
};

/**
 * Reconcile the value of a List or other multi-value field with its configuration.
 * @param {ReconcileListValueArgs} args Arguments.
 * @returns {boolean} Whether the stored value can be kept, after coercion if needed.
 */
const reconcileListValue = ({ keyPath, content, index, hasSubFields, setRepair }) => {
  if (getItemIndexes(index, keyPath).length) {
    if (discardConflictingValue(content, keyPath)) {
      setRepair('discarded');
    }

    return true;
  }

  // Non-numeric children: the file holds an object where a list is expected
  if (hasChildKeys(index, keyPath)) {
    deleteSubtree(content, keyPath);

    return false;
  }

  const value = content[keyPath];

  if (Array.isArray(value)) {
    return true;
  }

  // The file holds a single value where a list is expected, which happens when a field is changed
  // from single to multiple. Keep it as the sole item, unless the items are objects, in which case
  // a scalar can’t be turned into one
  if (!hasSubFields && value !== null && value !== undefined && !isObject(value)) {
    delete content[keyPath];
    content[`${keyPath}.0`] = value;

    if (value !== '') {
      setRepair('converted');
    }

    return true;
  }

  deleteSubtree(content, keyPath);

  return false;
};

/**
 * Types of the scalar values, other than strings and `null`, a file can hold.
 */
const SCALAR_TYPES = ['number', 'boolean', 'bigint'];

/**
 * Stringify the scalar items of a list whose items are always strings: a simple List field, or a
 * File or Image field with `multiple`. A number, boolean or `null` read from the file would
 * otherwise reach an editor calling string methods on it. An item that isn’t a scalar is left
 * alone, as it’s not stored at the item key path itself and so never makes it to the editor.
 * @param {FlattenedEntryContent} content Flattened entry content, modified in place.
 * @param {FieldKeyPath} keyPath Key path of the list.
 * @param {ContentIndex} index Index of the content as it was before normalization.
 * @param {(itemKeyPath: FieldKeyPath) => void} onStringify Function called with the key path of
 * each stored number or boolean item that has been stringified.
 */
const stringifyListItems = (content, keyPath, index, onStringify) => {
  const itemIndexes = getItemIndexes(index, keyPath);

  // A single value turned into the sole item by `reconcileListValue()` isn’t in the index
  (itemIndexes.length ? itemIndexes : [0]).forEach((itemIndex) => {
    const itemKeyPath = `${keyPath}.${itemIndex}`;
    const value = content[itemKeyPath];

    if (
      Object.hasOwn(content, itemKeyPath) &&
      (value === null || SCALAR_TYPES.includes(typeof value))
    ) {
      content[itemKeyPath] = String(value ?? '');

      // A single value turned into the sole item has already been reported as converted
      if (value !== null && itemIndexes.length) {
        onStringify(itemKeyPath);
      }
    }
  });
};

/**
 * Reconcile the value of an Object field with its configuration.
 * @param {ReconcileValueArgs} args Arguments.
 * @returns {boolean} Whether the stored value can be kept, after coercion if needed.
 */
const reconcileObjectValue = ({ field, keyPath, content, index, setRepair }) => {
  if (hasChildKeys(index, keyPath)) {
    if (discardConflictingValue(content, keyPath)) {
      setRepair('discarded');
    }

    return true;
  }

  // A `null` value means the optional Object field is collapsed
  if (content[keyPath] === null) {
    return true;
  }

  // With the `unset_optional_fields` output option, an object with nothing set is saved as `{}`,
  // unless a type has to be told apart
  if (isUnsetOptionEnabled() && !('types' in field) && isObject(content[keyPath])) {
    return true;
  }

  // A scalar or an empty object where sub-values are expected
  deleteSubtree(content, keyPath);

  return false;
};

/**
 * Reconcile the stored value with the field configuration, coercing what can be coerced and
 * discarding what can’t.
 *
 * Entries aren’t necessarily written by the CMS, and a field’s type can change after the fact, so
 * the value map may hold a shape no editor for that field type can render. Left alone, the mismatch
 * either shows up as an empty editor or, worse, silently destroys data on the next save, because
 * `unflatten()` lets a value stored at a key path win over everything below it.
 * @param {ReconcileValueArgs} args Arguments.
 * @returns {boolean} Whether the stored value can be kept, after coercion if needed. `false` means
 * it has been discarded and the caller should fill in the default value instead.
 * @see https://github.com/decaporg/decap-cms/issues/836
 * @see https://github.com/decaporg/decap-cms/issues/3524
 */
const reconcileValue = (args) => {
  const { field, keyPath, content, index, setRepair } = args;
  const { widget: fieldType = 'string' } = field;

  // Custom field types may hold anything, so leave them alone apart from a value that would destroy
  // its own children
  if (OPAQUE_FIELD_TYPES.includes(fieldType) || getFieldKind(field) !== 'builtin') {
    if (hasChildKeys(index, keyPath) && discardConflictingValue(content, keyPath)) {
      setRepair('discarded');
    }

    return true;
  }

  if (fieldType === 'object') {
    return reconcileObjectValue(args);
  }

  if (fieldType === 'list') {
    const { hasSubFields } = getListFieldInfo(/** @type {ListField} */ (field));

    return reconcileListValue({ ...args, hasSubFields });
  }

  if (isFieldMultiple(field)) {
    // An empty string stands for no items, not for a single blank one
    if (content[keyPath] === '' && !hasChildKeys(index, keyPath)) {
      content[keyPath] = [];

      return true;
    }

    return reconcileListValue({ ...args, hasSubFields: false });
  }

  return reconcileScalarValue({ ...args, fieldType });
};

/**
 * Copy a field’s entire subtree from the default locale’s content.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Flattened entry content, modified in place.
 * @param {FlattenedEntryContent} args.defaultLocaleContent Content for the default locale.
 * @param {Field} args.field Field configuration.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {InternalLocaleCode} args.defaultLocale Default locale of the entry draft.
 * @returns {boolean} Whether anything was copied.
 */
const copyFromDefaultLocale = ({
  content,
  defaultLocaleContent,
  field,
  keyPath,
  locale,
  defaultLocale,
}) => {
  const keys = Object.keys(defaultLocaleContent).filter((key) => isKeyPathWithin(key, keyPath));

  keys.forEach((key) => {
    // The copied value may be a Relation field value holding the source locale as a prefix, which
    // has to be replaced with the target locale, or a DateTime field value written in the source
    // locale. A `multiple` Relation field stores each value under a numbered key path, so every
    // copied key is localized the same way
    content[key] = getLocalizedFieldValue({
      fieldConfig: field,
      value: defaultLocaleContent[key],
      sourceLocale: defaultLocale,
      targetLocale: locale,
    });
  });

  return !!keys.length;
};

/**
 * Check if the default locale holds the same variable types along the key path, so that a value
 * copied from it belongs to the same field. A translatable List field’s items are paired by index
 * across locales, and the item at the same index may well be of another type in the default locale.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.defaultLocaleContent Content for the default locale.
 * @param {Record<FieldKeyPath, string>} args.variableTypes Type names along the key path.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/1075
 */
const hasSameVariableTypes = ({ defaultLocaleContent, variableTypes }) =>
  Object.entries(variableTypes).every(
    ([typeKeyPath, typeName]) => defaultLocaleContent[typeKeyPath] === typeName,
  );

/**
 * Get the sub-fields of an Object field or List field item, along with the variable types leading
 * to them.
 * @param {object} args Arguments.
 * @param {Field} args.field Object or List field configuration.
 * @param {FlattenedEntryContent} args.content Flattened entry content.
 * @param {FieldKeyPath} args.keyPath Key path of the object or list item.
 * @param {Record<FieldKeyPath, string>} args.variableTypes Type names along the key path.
 * @returns {{ fields: Field[] | undefined, variableTypes: Record<FieldKeyPath, string> }} Result:
 * the sub-fields, or those of the variable type matching the type name stored in the content, if
 * any, and the type names along their key path.
 */
const getSubFields = ({ field, content, keyPath, variableTypes }) => {
  const { fields } = /** @type {FieldWithSubFields} */ (field);

  if (fields) {
    return { fields, variableTypes };
  }

  const { typeKey = 'type' } = /** @type {FieldWithTypes} */ (field);
  const typeKeyPath = `${keyPath}.${typeKey}`;
  const typeName = content[typeKeyPath];
  const typeFields = getFlatSubFields(field, content, keyPath);

  return {
    fields: typeFields,
    variableTypes: typeFields ? { ...variableTypes, [typeKeyPath]: typeName } : variableTypes,
  };
};

/**
 * Fill in the values missing from the given field and reconcile the ones that are there, recursing
 * into sub-fields.
 *
 * A field that holds nothing at all — the common case for a field added to the configuration after
 * the entry was written — gets the same default value a new entry would get. A field that does hold
 * something keeps it, as long as its shape matches the field type, but its sub-fields are visited
 * so that a newly added sub-field shows up in every existing object and list item.
 * @param {NormalizeFieldArgs} args Arguments.
 */
const normalizeField = (args) => {
  const { field, keyPath, content, index, locale, defaultLocale, defaultLocaleContent } = args;
  const { fillDefaults = true, inheritedI18n, variableTypes = {}, copied = false } = args;
  const { onRepair } = args;
  const i18n = field.i18n ?? inheritedI18n;

  // Content of the default locale a duplicated field mirrors. The value at the same key path there
  // belongs to another field if a variable type object or list item along the way is of another
  // type, in which case the field is left to its own value or the configured default
  const sourceContent =
    locale !== defaultLocale &&
    defaultLocaleContent &&
    hasSameVariableTypes({ defaultLocaleContent, variableTypes })
      ? defaultLocaleContent
      : undefined;

  // A subfield with an `i18n` option of its own doesn’t necessarily mirror the default locale when
  // the List or Object field it belongs to does, so discard the value copied along with that field.
  // A translatable object is kept, as its subfields, which can be mirrored, are checked below, and
  // so is a translatable list whose items are paired with those of the default locale
  // @see https://github.com/sveltia/sveltia-cms/issues/1230
  const discarded =
    copied &&
    !isFieldMirrored(i18n) &&
    !(field.widget === 'object' && isFieldTranslatable(i18n)) &&
    !isPairedList(field);

  if (discarded) {
    deleteSubtree(content, keyPath);
  }

  // A `duplicate_keys` KeyValue field mirrors the default locale’s keys, so line its pairs up with
  // them whether or not the locale holds any, keeping the values it does have
  if (field.widget === 'keyvalue' && field.i18n === 'duplicate_keys' && sourceContent) {
    syncDuplicateKeys({
      valueStore: { [defaultLocale]: sourceContent, [locale]: content },
      defaultLocale,
      keyPath,
    });

    return;
  }

  // A `duplicate_if_empty` field takes the default locale’s value where it’s missing or empty
  if (
    fillDefaults &&
    sourceContent &&
    isDuplicateIfEmptyField(field) &&
    isFieldEmpty({ content, fieldConfig: field, keyPath }) &&
    !isFieldEmpty({ content: sourceContent, fieldConfig: field, keyPath })
  ) {
    const copy = { content, defaultLocaleContent: sourceContent, locale, defaultLocale };
    const pairedKeyPath = getPairedKeyPath(field, keyPath);

    copyFromDefaultLocale({ ...copy, field, keyPath });

    // A date and its time zone are copied together
    if (pairedKeyPath) {
      const pairedName = pairedKeyPath.slice(pairedKeyPath.lastIndexOf('.') + 1);
      const pairedField = args.siblings?.find(({ name }) => name === pairedName);

      copyFromDefaultLocale({
        ...copy,
        field: /** @type {Field} */ (pairedField),
        keyPath: pairedKeyPath,
      });
    }

    return;
  }

  const occupied = !discarded && (Object.hasOwn(content, keyPath) || hasChildKeys(index, keyPath));
  // Checked before the value is reconciled, which may delete it
  const blank = !hasChildKeys(index, keyPath) && isBlankValue(content[keyPath]);
  /** @type {ContentRepair['repair'] | undefined} */
  let repair;

  const reconciled =
    occupied &&
    reconcileValue({
      ...args,
      /**
       * Remember how the stored value has been repaired.
       * @param {ContentRepair['repair']} value Kind of repair.
       */
      setRepair: (value) => {
        repair = value;
      },
    });

  if (occupied && !reconciled) {
    args.onUnconvertible?.(keyPath);
    repair = blank ? undefined : 'discarded';
  }

  if (repair) {
    onRepair?.({ keyPath, field, locale, repair });
  }

  if (
    !reconciled ||
    // A required single-item list saved without its item gets one, like a new entry does
    (field.widget === 'list' &&
      hasRequiredSingleItem({ fieldConfig: /** @type {ListField} */ (field), locale }) &&
      !getItemIndexes(index, keyPath).length)
  ) {
    if (!fillDefaults) {
      return;
    }

    // A `duplicate` or `sync` field mirrors the default locale, so take the value from there rather
    // than filling in the configured default, which may not be what the default locale actually
    // holds. That includes a subfield duplicated along with its Object or List field, e.g. one
    // added to the configuration after the other locales were saved
    if (
      isFieldMirrored(i18n) &&
      sourceContent &&
      copyFromDefaultLocale({
        content,
        defaultLocaleContent: sourceContent,
        field,
        keyPath,
        locale,
        defaultLocale,
      })
    ) {
      // The copy includes the subfields that aren’t mirrored, which need values of their own
      if (field.widget === 'object' || field.widget === 'list') {
        // eslint-disable-next-line no-use-before-define
        normalizeSubFields({
          ...args,
          index: indexContent(content),
          inheritedI18n: i18n,
          copied: true,
          // Everything under the field comes from the default locale or the configuration
          onRepair: undefined,
        });
      }

      return;
    }

    // With the `unset_optional_fields` output option, a missing property stays missing
    if (!occupied && isFieldUnsettable({ fieldConfig: field, keyPath, locale })) {
      return;
    }

    populateDefaultValue({
      content,
      keyPath,
      fieldConfig: field,
      locale,
      defaultLocale,
      dynamicValues: {},
      // A value that can’t be converted is replaced rather than dropped
      allowUnset: !occupied || !!reconciled,
    });

    // Nothing may have been added, e.g. for a field that isn’t localized in a non-default locale
    if (
      onRepair &&
      !occupied &&
      !discarded &&
      Object.keys(content).some((key) => isKeyPathWithin(key, keyPath))
    ) {
      onRepair({ keyPath, field, locale, repair: 'missing' });
    }

    // An object filled with the default values can have subfields using the `duplicate_if_empty`
    // strategy, which take the default locale’s value instead, as they would on their own
    if (field.widget === 'object' && sourceContent && content[keyPath] !== null) {
      const { fields = [] } = /** @type {{ fields?: Field[] }} */ (field);

      fields.filter(isDuplicateIfEmptyField).forEach((subField) => {
        normalizeField({
          ...args,
          index: indexContent(content),
          field: subField,
          keyPath: `${keyPath}.${subField.name}`,
          // The object has just been filled in
          onRepair: undefined,
          siblings: fields,
        });
      });
    }

    return;
  }

  const { widget: fieldType = 'string' } = field;

  if (MEDIA_FIELD_TYPES.includes(fieldType) && isFieldMultiple(field)) {
    stringifyListItems(content, keyPath, index, (itemKeyPath) => {
      onRepair?.({ keyPath: itemKeyPath, field, locale, repair: 'converted' });
    });

    return;
  }

  // A duplicated KeyValue field holds the default locale’s pairs, and its editor writes them to the
  // other locales in that order as soon as it’s rendered. Put them in that order now, so merely
  // opening an entry whose locales list the pairs in different orders doesn’t count as a change
  if (fieldType === 'keyvalue') {
    if (isFieldMirrored(i18n) && sourceContent) {
      alignPairOrder({ content, referenceContent: sourceContent, keyPath });
    }

    return;
  }

  // eslint-disable-next-line no-use-before-define
  normalizeSubFields({ ...args, inheritedI18n: i18n });
};

/**
 * Normalize the sub-fields of an Object or List field with {@link normalizeField}. A field of any
 * other type is left alone.
 * @param {NormalizeFieldArgs} args Arguments. `inheritedI18n` is the `i18n` option that applies to
 * the field itself, which its sub-fields inherit.
 */
const normalizeSubFields = (args) => {
  const { field, keyPath, content, index, locale, variableTypes = {}, onRepair } = args;
  const { widget: fieldType = 'string' } = field;

  if (fieldType === 'object') {
    // A `null` value means the optional Object field is collapsed, so it has no sub-values to fill
    if (content[keyPath] === null) {
      return;
    }

    const subFieldInfo = getSubFields({ field, content, keyPath, variableTypes });

    subFieldInfo.fields?.forEach((subField) => {
      normalizeField({
        ...args,
        field: subField,
        keyPath: `${keyPath}.${subField.name}`,
        variableTypes: subFieldInfo.variableTypes,
        siblings: subFieldInfo.fields,
      });
    });

    return;
  }

  if (fieldType !== 'list') {
    return;
  }

  const { field: subField } = /** @type {ListFieldWithSubField} */ (field);
  const { fields: subFields } = /** @type {FieldWithSubFields} */ (field);
  const { types } = /** @type {FieldWithTypes} */ (field);

  // A simple List field holds strings only, so there is nothing to recurse into
  if (!subField && !subFields && !types) {
    stringifyListItems(content, keyPath, index, (itemKeyPath) => {
      onRepair?.({ keyPath: itemKeyPath, field, locale, repair: 'converted' });
    });

    return;
  }

  getItemIndexes(index, keyPath).forEach((itemIndex) => {
    const itemKeyPath = `${keyPath}.${itemIndex}`;

    // A single-subfield List field stores the item itself at the item key path, so hand the item
    // over to the sub-field as-is; it recurses further only if the sub-field is an Object or List
    if (subField) {
      normalizeField({ ...args, field: subField, keyPath: itemKeyPath });

      return;
    }

    // The file holds a scalar where an object is expected. It can’t be salvaged, and leaving it in
    // place would make `unflatten()` drop every sub-field value on save
    const lost = discardConflictingValue(content, itemKeyPath);

    if (lost) {
      onRepair?.({ keyPath: itemKeyPath, field, locale, repair: 'discarded' });
    }

    const itemFieldInfo = getSubFields({ field, content, keyPath: itemKeyPath, variableTypes });

    itemFieldInfo.fields?.forEach((itemField) => {
      normalizeField({
        ...args,
        field: itemField,
        keyPath: `${itemKeyPath}.${itemField.name}`,
        variableTypes: itemFieldInfo.variableTypes,
        // The sub-fields of an item that was nothing but the discarded value aren’t missing
        onRepair: lost && !hasChildKeys(index, itemKeyPath) ? undefined : onRepair,
        siblings: itemFieldInfo.fields,
      });
    });
  });
};

/**
 * Fill in the values missing from an existing entry’s content and reconcile the ones that don’t
 * match the field configuration, so that the draft holds one well-shaped key path per configured
 * field just like a new entry does.
 *
 * Entries written before a field was added to the collection configuration — or before an optional
 * field was made required — lack that field entirely, and anything keyed by the content’s own key
 * paths then skips it: the editor renders no value for it, and the validator never checks it.
 * Entries not written by the CMS at all may hold a value of the wrong type for the field editing
 * it. Both are fixed by normalizing the content up front.
 * @param {NormalizeContentArgs} args Arguments.
 * @returns {FlattenedEntryContent} The same `content` object, modified in place.
 * @see https://github.com/sveltia/sveltia-cms/issues/395
 * @see https://github.com/sveltia/sveltia-cms/issues/650
 */
export const normalizeContent = ({
  fields,
  content,
  locale,
  defaultLocale,
  defaultLocaleContent,
  fillDefaults = true,
  inheritedI18n,
  onUnconvertible,
  onRepair,
}) => {
  const index = indexContent(content);

  fields.forEach((field) => {
    normalizeField({
      field,
      keyPath: field.name,
      fillDefaults,
      inheritedI18n,
      onUnconvertible,
      onRepair,
      content,
      index,
      locale,
      defaultLocale,
      defaultLocaleContent,
    });
  });

  return content;
};

/**
 * Normalize the content of every enabled locale. The default locale is normalized first so that
 * fields using the `duplicate` i18n strategy can be mirrored from it.
 * @param {object} args Arguments.
 * @param {Field[]} args.fields Field list of a collection, collection file or index file.
 * @param {Record<InternalLocaleCode, FlattenedEntryContent>} args.contentMap Flattened entry
 * content for each enabled locale, modified in place.
 * @param {InternalLocaleCode} args.defaultLocale Default locale of the entry draft.
 * @param {(repair: ContentRepair) => void} [args.onRepair] Function called for each stored value
 * that is repaired, in any locale. See `NormalizeContentArgs`.
 * @returns {Record<InternalLocaleCode, FlattenedEntryContent>} The same `contentMap` object.
 */
export const normalizeContentMap = ({ fields, contentMap, defaultLocale, onRepair }) => {
  const defaultLocaleContent = contentMap[defaultLocale];

  if (defaultLocaleContent) {
    normalizeContent({
      fields,
      content: defaultLocaleContent,
      locale: defaultLocale,
      defaultLocale,
      onRepair,
    });
  }

  Object.entries(contentMap).forEach(([locale, content]) => {
    if (locale !== defaultLocale) {
      normalizeContent({
        fields,
        content,
        locale,
        defaultLocale,
        defaultLocaleContent,
        onRepair,
      });
    }
  });

  return contentMap;
};
