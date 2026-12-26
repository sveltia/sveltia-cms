/**
 * Checks made before a custom preview writes to the entry draft. The field being written and its
 * ancestors are checked, so a preview can’t change a field the Edit Pane doesn’t let the user
 * change. What a whole List or Object value contains is up to the preview developer, as with a
 * custom control’s `onChange`.
 */

import { isObject } from '@sveltia/utils/object';

import { isDraftReadonly } from '$lib/services/config/readonly';
import { filterRealValues } from '$lib/services/contents/draft';
import {
  getVisibleValueSnapshot,
  isDraftFieldShown,
} from '$lib/services/contents/draft/conditions';
import { getChangedListKeyPaths } from '$lib/services/contents/draft/update/preview-items';
import { getFieldEditAccess } from '$lib/services/contents/editor/access';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import { ITEM_INDEX_SUFFIX_REGEX } from '$lib/services/contents/entry/key-paths';
import { getSubtree, getSubtreeEntries } from '$lib/services/contents/entry/subtree';
import { hasLocalizedSubField, isPairedList } from '$lib/services/contents/fields/list/pairing';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { isFieldMirrored } from '$lib/services/contents/i18n/fields';
import { getInheritedI18nOption } from '$lib/services/contents/i18n/shared-values';
import { isPendingDeletion } from '$lib/services/workflow';

/**
 * @import { FieldEditAccess } from '$lib/services/contents/editor/access';
 * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Key path segments that can’t be written, because they’re names every object inherits, or they use
 * the syntax of a variable type, wildcard or rich text editor component key path.
 * @param {string} segment Segment.
 * @returns {boolean} Result.
 */
const isUnsafeSegment = (segment) =>
  !segment || segment in Object.prototype || segment === 'prototype' || /[<>*:]/.test(segment);

/**
 * Get why a field can’t be edited in the Edit Pane.
 * @param {FieldEditAccess} access What the user can do with the field.
 * @returns {string | undefined} Reason, or `undefined` if the field can be edited.
 */
const getFieldRefusal = ({
  fieldConfig: { widget: fieldType },
  missingKeyPath,
  isShown,
  isDuplicated,
  autoSet,
  readonly,
}) => {
  if (missingKeyPath) {
    return ITEM_INDEX_SUFFIX_REGEX.test(missingKeyPath)
      ? 'the list item doesn’t exist'
      : 'the object hasn’t been added';
  }

  if (fieldType === 'hidden') {
    return 'the field is hidden';
  }

  if (fieldType === 'compute') {
    return 'the field is computed';
  }

  if (!isShown) {
    return 'the field isn’t shown in this locale';
  }

  if (autoSet) {
    return 'the value is set automatically on save';
  }

  if (isDuplicated) {
    return 'the value is duplicated from the default locale';
  }

  return readonly ? 'the field is read-only' : undefined;
};

/**
 * Check whether a field’s value is written to every locale as a whole, because the field holds the
 * same value in each.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path of an existing field.
 * @returns {boolean} Result.
 */
export const isMirrored = (draft, locale, keyPath) => {
  const getFieldArgs = getDraftFieldArgs(draft, { keyPath, valueMap: draft.currentValues[locale] });
  const fieldConfig = /** @type {Field} */ (getField(getFieldArgs));

  return isFieldMirrored(getInheritedI18nOption({ fieldConfig, getFieldArgs }));
};

/**
 * Get the value of a field the way the previews get it: without the values of hidden fields and
 * the internal properties of List items.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {any} List or object, or `undefined` for any other value.
 */
export const getSeenValue = (draft, locale, keyPath) =>
  getSubtree(filterRealValues(getVisibleValueSnapshot(draft, locale)), keyPath);

/**
 * Get why a value can’t be written to a key path. Only the field being written and its ancestors
 * are checked, not the values within a List or Object.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {any} args.value Plain value to be written.
 * @returns {string | undefined} Reason, or `undefined` if the value can be written.
 */
export const getPreviewWriteRefusal = ({ draft, locale, keyPath, value }) => {
  if (!draft) {
    return 'no entry is being edited';
  }

  if (isPendingDeletion(draft.originalEntry)) {
    return 'the entry is pending deletion';
  }

  if (isDraftReadonly(draft)) {
    return 'the entry is read-only';
  }

  const valueMap = draft.currentValues[locale];

  if (!valueMap || !draft.currentLocales[locale]) {
    return 'the locale isn’t enabled';
  }

  if (typeof keyPath !== 'string' || keyPath.split('.').some(isUnsafeSegment)) {
    return 'the key path is invalid';
  }

  const access = getFieldEditAccess({ draft, locale, keyPath, valueMap });

  if (!access) {
    return 'there is no such field';
  }

  const { fieldConfig } = access;
  const fieldRefusal = getFieldRefusal(access);

  if (fieldRefusal) {
    return fieldRefusal;
  }

  if (!isDraftFieldShown({ draft, locale, keyPath })) {
    return 'the field is hidden by its condition or field group';
  }

  const { i18nEnabled } = getDraftI18nConfig(draft);

  // Only the default locale can change the keys of a KeyValue field with shared keys
  if (fieldConfig.i18n === 'duplicate_keys' && i18nEnabled && locale !== draft.defaultLocale) {
    // The keys are compared as key paths, in which they’re escaped
    const [oldKeys, newKeys] = [valueMap, isObject(value) ? getSubtreeEntries(keyPath, value) : {}]
      .map((map) => Object.keys(map).filter((key) => key.startsWith(`${keyPath}.`)))
      .map((keys) => JSON.stringify(keys.sort()));

    if (oldKeys !== newKeys) {
      return 'the keys are shared between locales';
    }
  }

  if (i18nEnabled && Object.keys(draft.currentValues).length > 1) {
    // A duplicated List or Object field is written to every locale as a whole, which would
    // overwrite the translations of its subfields
    if (
      value !== null &&
      typeof value === 'object' &&
      isMirrored(draft, locale, keyPath) &&
      hasLocalizedSubField(fieldConfig)
    ) {
      return 'it would overwrite translations';
    }

    // The items of a paired List field have to be added, removed and moved in every locale at once,
    // while the value is only for one
    if (
      getChangedListKeyPaths(value, getSeenValue(draft, locale, keyPath), keyPath).some((path) => {
        const listField = getField(getDraftFieldArgs(draft, { keyPath: path, valueMap }));

        return (
          !!listField &&
          (isPairedList(listField) ||
            // A duplicated List within the value holds the same items in every locale, but not the
            // same values if a subfield is translatable
            (path !== keyPath &&
              isMirrored(draft, locale, path) &&
              hasLocalizedSubField(listField)))
        );
      })
    ) {
      return 'the list items are paired between locales';
    }
  }

  return undefined;
};
