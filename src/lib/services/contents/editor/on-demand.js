/**
 * Adding the fields with the `on_demand` option to an entry draft.
 */

import { isDraftReadonly } from '$lib/services/config/readonly';
import { isDraftFieldHidden } from '$lib/services/contents/draft/conditions';
import { forEachTargetLocale } from '$lib/services/contents/draft/update/locale';
import { addObjectFields } from '$lib/services/contents/draft/update/object';
import { resetField } from '$lib/services/contents/draft/update/reset';
import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { getFieldEditorFlags } from '$lib/services/contents/editor/field-flags';
import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
import { isFieldCollapsed, isOnDemandField } from '$lib/services/contents/fields/on-demand';
import { isFieldUnset } from '$lib/services/contents/fields/unset';
import { isPendingDeletion } from '$lib/services/workflow';

/**
 * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath, ObjectField } from '$lib/types/public';
 */

/**
 * @typedef {object} OnDemandField
 * @property {Field} fieldConfig Field configuration.
 * @property {FieldKeyPath} keyPath Field key path.
 */

/**
 * Get the fields of a field list to be offered in its Add Field menu: those out of sight because of
 * the `on_demand` option that the user can set in the locale. A list without any field with the
 * option costs nothing, and only the values of the fields that have it are depended on.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale of the pane.
 * @param {OnDemandField[]} args.fields Fields of the list.
 * @param {boolean} [args.parentReadonly] Whether the fields can’t be edited because the field
 * holding them can’t be.
 * @returns {OnDemandField[]} Fields.
 */
export const getAddableFields = ({ draft, locale, fields, parentReadonly = false }) => {
  const candidates = fields.filter(({ fieldConfig }) => isOnDemandField(fieldConfig));

  if (!candidates.length || !draft) {
    return [];
  }

  const locked = isPendingDeletion(draft.originalEntry) || isDraftReadonly(draft);

  return candidates.filter(({ fieldConfig, keyPath }) => {
    const valueMap = getFieldValueMapSnapshot(draft, locale, keyPath);

    if (!isFieldCollapsed({ draft, fieldConfig, keyPath, locale, valueMap })) {
      return false;
    }

    const { isShown, isDuplicated, areKeysDuplicated } = getFieldLocaleAccess({
      draft,
      fieldConfig,
      keyPath,
      locale,
      valueMap,
    });

    const { readonly } = getFieldEditorFlags({
      fieldConfig,
      // A field set on save can’t be left unset
      autoSet: false,
      locked,
      isDuplicated,
      isNew: !!draft.isNew,
      parentReadonly,
    });

    return (
      isShown &&
      !areKeysDuplicated &&
      !readonly &&
      !isDraftFieldHidden({ draft, locale, keyPath, reactive: true })
    );
  });
};

/**
 * Add a field offered in the Add Field menu to the entry draft, so it’s shown.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale of the pane.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {FieldKeyPath} args.keyPath Field key path.
 */
export const addOnDemandField = ({ draft, locale, fieldConfig, keyPath }) => {
  const { widget: fieldType = 'string', i18n = false } = fieldConfig;

  if (fieldType !== 'object') {
    resetField({ draft, fieldConfig, keyPath, locale, action: 'set' });
  } else if ('fields' in fieldConfig) {
    addObjectFields({
      draft,
      locale,
      keyPath,
      fieldConfig: /** @type {ObjectField} */ (fieldConfig),
    });
  } else {
    // The user still has to choose a type, so the object is only marked as not added yet, which
    // shows its button to do so
    forEachTargetLocale(
      { valueStore: draft.currentValues, locale, i18n, draft, keyPath },
      (valueMap) => {
        if (isFieldUnset(valueMap, keyPath)) {
          valueMap[keyPath] = null;
        }
      },
    );
  }
};
