/**
 * The `on_demand` field option: a field left unset is not shown in the editor, but offered in the
 * Add Field menu at the end of its field list.
 */

import { isFieldLeftUnset } from '$lib/services/contents/fields/unset';

/**
 * @import { EntryDraft, FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Check whether a field has the `on_demand` option.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const isOnDemandField = (fieldConfig) =>
  /** @type {{ on_demand?: boolean }} */ (fieldConfig).on_demand === true;

/**
 * Check whether a field is out of sight because of the `on_demand` option. A field with a
 * validation error is never hidden, so the error can be seen. This doesn’t tell whether the user
 * can add the field; see `getAddableFields()` in `services/contents/editor/on-demand.js`.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {boolean} Result.
 */
export const isFieldCollapsed = ({ draft, fieldConfig, keyPath, locale, valueMap }) =>
  isOnDemandField(fieldConfig) &&
  draft?.validities?.[locale]?.[keyPath]?.valid !== false &&
  isFieldLeftUnset({ fieldConfig, keyPath, locale, valueMap });
