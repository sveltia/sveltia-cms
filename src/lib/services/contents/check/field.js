import { isDraftFieldShown } from '$lib/services/contents/draft/conditions';
import { isFieldValidated } from '$lib/services/contents/draft/validate/eligibility';
import { getFieldValidationMessages } from '$lib/services/contents/draft/validate/messages';
import { DEFAULT_VALIDITY } from '$lib/services/contents/draft/validate/validity';
import { getDraftFieldArgs, isFieldRequired } from '$lib/services/contents/entry/fields';

/**
 * @import { EntryDraft, FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath, FieldWithSubFields } from '$lib/types/public';
 */

/**
 * @typedef {object} CheckContext
 * @property {EntryDraft} draft Entry draft built from the content.
 * @property {InternalLocaleCode} locale Locale of the content.
 * @property {FlattenedEntryContent} valueMap Normalized values of the draft in the locale.
 */

/**
 * Get the localized message for a validity flag of a field.
 * @param {string} flag Flag name, e.g. `valueMissing`.
 * @param {Field} fieldConfig Field configuration.
 * @returns {string} Message.
 */
export const getFlagMessage = (flag, fieldConfig) =>
  getFieldValidationMessages({
    validity: { ...DEFAULT_VALIDITY, [flag]: true },
    fieldConfig,
  })[0];

/**
 * Check whether a field is shown, not hidden by its `condition` option or a field group.
 * @param {CheckContext} context Context.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
export const isShown = ({ draft, locale, valueMap }, keyPath) =>
  isDraftFieldShown({ draft, locale, keyPath, valueMap });

/**
 * Check whether a field has to have a value of its own: it’s required and validated in the locale,
 * and its value isn’t generated.
 * @param {CheckContext} context Context.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @returns {boolean} Result.
 */
export const isValueExpected = ({ draft, locale, valueMap }, { fieldConfig, keyPath }) =>
  !['hidden', 'compute'].includes(fieldConfig.widget ?? 'string') &&
  isFieldRequired({ fieldConfig, locale }) &&
  isFieldValidated({
    draft,
    locale,
    keyPath,
    valueMap,
    fieldConfig,
    getFieldArgs: getDraftFieldArgs(draft, { keyPath, valueMap }),
  });

/**
 * Check whether a field that’s absent from the content should have been there. An Object field can
 * be left out of the file by the CMS itself, e.g. an SEO field without any property set, or one
 * whose subfields are all empty with the `omit_empty_optional_fields` output option, so it’s only
 * expected if it holds a field that has to have a value.
 * @param {CheckContext} context Context.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @returns {boolean} Result.
 */
export const isFieldExpected = (context, { fieldConfig, keyPath }) => {
  if (!isValueExpected(context, { fieldConfig, keyPath })) {
    return false;
  }

  const { fields } = /** @type {FieldWithSubFields} */ (fieldConfig);

  return (
    fieldConfig.widget !== 'object' ||
    !fields ||
    fields.some((subField) =>
      isFieldExpected(context, { fieldConfig: subField, keyPath: `${keyPath}.${subField.name}` }),
    )
  );
};
