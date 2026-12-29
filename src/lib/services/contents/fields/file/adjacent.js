import { isDraftFieldHidden } from '$lib/services/contents/draft/conditions';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import { MEDIA_FIELD_TYPES } from '$lib/services/contents/fields';
import { getComponentDef } from '$lib/services/contents/fields/rich-text/components/definitions';
import { holdsPlainText } from '$lib/services/contents/fields/string/plain-text';

/**
 * @import { DraftValueStoreKey, EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath, StringField, TextField, VisibleField } from '$lib/types/public';
 */

/**
 * @typedef {object} ComponentTextField
 * @property {FieldKeyPath} keyPath Key path of the text field, e.g. `body:c12:caption`.
 * @property {Field[]} fields Fields of the component.
 * @property {string} fileFieldName Name of the file field.
 */

/**
 * @typedef {object} NestedTextField
 * @property {FieldKeyPath} keyPath Key path of the text field, e.g. `images.0.alt`.
 * @property {StringField | TextField} fieldConfig Field configuration.
 * @property {FieldKeyPath} parentKeyPath Key path of the Object field or the List item holding
 * both fields, e.g. `images.0`.
 * @property {string} fileFieldName Name of the file field.
 */

/**
 * Check whether the given field takes plain text a user can edit, such as a caption, a photo credit
 * or alternative text: a String field without a data type such as URL, or a Text field, which isn’t
 * read-only.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const isPlainTextField = (fieldConfig) =>
  holdsPlainText(fieldConfig) && /** @type {VisibleField} */ (fieldConfig).readonly !== true;

/**
 * Find the text field with the given name in the rich text editor component a File or Image field
 * belongs to, e.g. `body:c12:caption` for `body:c12:src`, like the Caption and Alt fields of the
 * built-in image components.
 * @param {object} args Arguments.
 * @param {DraftValueStoreKey} args.valueStoreKey Value store key of the file field.
 * @param {string | undefined} args.componentName Name of the component the field belongs to.
 * @param {FieldKeyPath} args.keyPath Key path of the file field.
 * @param {string} args.name Name of the text field.
 * @returns {ComponentTextField | undefined} Field, or `undefined` if the file field doesn’t belong
 * to a component with such a field, or is nested in another field of the component.
 */
export const findComponentTextField = ({ valueStoreKey, componentName, keyPath, name }) => {
  if (valueStoreKey !== 'extraValues' || !componentName) {
    return undefined;
  }

  const { fields = [] } = getComponentDef(componentName) ?? {};

  const { prefix, name: fileFieldName } =
    keyPath.match(/^(?<prefix>.+:)(?<name>[^:.]+)$/)?.groups ?? {};

  const isFileField = fields.some(
    (field) => field.name === fileFieldName && MEDIA_FIELD_TYPES.includes(field.widget ?? ''),
  );

  const hasTextField = fields.some((field) => field.name === name && isPlainTextField(field));

  return isFileField && hasTextField
    ? { keyPath: `${prefix}${name}`, fields, fileFieldName }
    : undefined;
};

/**
 * Find a text field next to a File or Image field in an Object field or a List item, which can be
 * edited in the given locale. A top-level field is left out, as an entry can have several images,
 * and so is a List item holding the file itself.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {DraftValueStoreKey} args.valueStoreKey Value store key of the file field.
 * @param {FieldKeyPath} args.keyPath Key path of the file field.
 * @param {string[]} args.names Names of the text field, in order of preference.
 * @returns {NestedTextField | undefined} The first field found, if any.
 */
export const findNestedTextField = ({ draft, locale, valueStoreKey, keyPath, names }) => {
  if (!draft || valueStoreKey !== 'currentValues') {
    return undefined;
  }

  const { prefix, name: fileFieldName } =
    keyPath.match(/^(?<prefix>.+\.)(?<name>[^.]+)$/)?.groups ?? {};

  if (!prefix || /^\d+$/.test(fileFieldName)) {
    return undefined;
  }

  const valueMap = draft.currentValues[locale] ?? {};
  /** @type {NestedTextField | undefined} */
  let found;

  names.some((name) => {
    const textKeyPath = `${prefix}${name}`;
    const fieldConfig = getField(getDraftFieldArgs(draft, { keyPath: textKeyPath, valueMap }));

    if (fieldConfig?.name !== name || !isPlainTextField(fieldConfig)) {
      return false;
    }

    const { isShown, isDuplicated } = getFieldLocaleAccess({
      draft,
      fieldConfig,
      keyPath: textKeyPath,
      locale,
      valueMap,
    });

    if (
      !isShown ||
      isDuplicated ||
      // The value of a field hidden by its `condition` option isn’t saved
      isDraftFieldHidden({ draft, locale, keyPath: textKeyPath, reactive: true })
    ) {
      return false;
    }

    found = {
      keyPath: textKeyPath,
      fieldConfig: /** @type {StringField | TextField} */ (fieldConfig),
      parentKeyPath: prefix.slice(0, -1),
      fileFieldName,
    };

    return true;
  });

  return found;
};

/**
 * Set the value of a text field found with {@link findComponentTextField} or
 * {@link findNestedTextField}. A field with a configuration is updated like any other field, so its
 * value is copied to the other locales if needed, while a field of a rich text editor component is
 * stored as is.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {DraftValueStoreKey} args.valueStoreKey Value store key of the text field.
 * @param {FieldKeyPath} args.keyPath Key path of the text field.
 * @param {StringField | TextField} [args.fieldConfig] Configuration of a field outside a component.
 * @param {string} args.value New value.
 */
export const setTextFieldValue = ({
  draft,
  locale,
  valueStoreKey,
  keyPath,
  fieldConfig,
  value,
}) => {
  if (fieldConfig) {
    updateFieldValue({ draft, valueStoreKey, locale, keyPath, i18n: fieldConfig.i18n, value });
  } else {
    (draft[valueStoreKey][locale] ??= {})[keyPath] = value;
  }
};
