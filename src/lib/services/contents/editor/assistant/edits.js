/**
 * Changes to the entry’s fields proposed by the AI Assistant. Nothing is changed until the user has
 * reviewed and applied them.
 */

import { updateNonPrimitiveValue } from '$lib/services/contents/draft/update';
import { getListItemStates, isSameListItems } from '$lib/services/contents/draft/update/copy';
import { forEachTargetLocale } from '$lib/services/contents/draft/update/locale';
import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { convertValue, EDITABLE_FIELD_TYPES } from '$lib/services/contents/editor/assistant/values';
import { getFieldEditorFlags } from '$lib/services/contents/editor/field-flags';
import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
import {
  getCurrentValue,
  getDraftFieldArgs,
  getField,
  isFieldMultiple,
} from '$lib/services/contents/entry/fields';
import {
  getAncestorKeyPaths,
  getTopLevelKey,
  hasChildKeyPaths,
  hasKeyPath,
  hasObject,
  isKeyPathWithin,
  ITEM_INDEX_SUFFIX_REGEX,
} from '$lib/services/contents/entry/key-paths';
import { isAutoNowField } from '$lib/services/contents/fields/date-time/auto-now';
import { isInHiddenFieldGroup } from '$lib/services/contents/fields/field-groups';
import { getListFieldInfo } from '$lib/services/contents/fields/list/helpers';
import { isAutoIncrementField } from '$lib/services/contents/fields/number/auto-increment';
import { getSnapshot } from '$lib/services/utils/state.svelte';
import { isDraftLocked } from '$lib/services/workflow';

/**
 * @import { EntryDraft, FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath, ListField } from '$lib/types/public';
 * @import { EditProposal } from '$lib/services/contents/editor/assistant/answer';
 * @import { ListItemState } from '$lib/services/contents/draft/update/copy';
 */

/**
 * Proposed change kept with the message it came with.
 * @typedef {object} AssistantEdit
 * @property {string} id Unique ID.
 * @property {InternalLocaleCode} locale Locale.
 * @property {FieldKeyPath} keyPath Key path of the field.
 * @property {any} value New value, as the model has written it.
 * @property {any} base Value of the field when the model was asked, which tells whether the user
 * has changed the field since, or the one it has replaced once it’s applied.
 * @property {ListItemState[]} itemStates State of the list items the field is in at that time,
 * which tells whether the key path still points to the same items.
 * @property {boolean} [partial] Whether the model has only seen a part of the field’s value, so the
 * new one would drop the rest.
 * @property {'proposed' | 'applied' | 'discarded'} status Status.
 * @property {FlattenedEntryContent} [previous] Flattened values the change has replaced, to undo
 * it.
 * @property {any} [applied] Value the field was given.
 * @property {number} [draftCreatedAt] Creation time of the draft the change was applied to. It can
 * only be undone there: another draft of the entry starts from what’s been saved.
 */

/**
 * Reason a change can’t be applied.
 * - `not_editable`: there’s no such field, or the user or the AI Assistant can’t edit it.
 * - `invalid_value`: the value doesn’t suit the field.
 * - `list_changed`: the list item the field is in has been moved or removed.
 * - `partial`: the model has only seen a part of the value.
 * @typedef {'not_editable' | 'invalid_value' | 'list_changed' | 'partial'} EditProblem
 */

/**
 * What can be done with a change now.
 * @typedef {object} EditState
 * @property {AssistantEdit['status']} status Status. A change that has been applied is proposed
 * again if the field holds the value it had before, e.g. as it was reverted, or the draft was
 * closed without saving.
 * @property {Field | undefined} field Field, if there’s one.
 * @property {any} current Current value of the field.
 * @property {any} value Value to give to the field, in the field’s own type.
 * @property {EditProblem} [problem] Reason the change can’t be applied, if any.
 * @property {boolean} changed Whether the user has changed the field since the model was asked, or,
 * once the change is applied, since then.
 * @property {boolean} canApply Whether the change can be applied.
 * @property {boolean} canUndo Whether the change can be undone.
 */

/**
 * Compare two field values, where a missing value is the same as an empty one.
 * @param {any} a Value.
 * @param {any} b Another value.
 * @returns {boolean} Whether they’re the same.
 */
const isSameValue = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

/**
 * Get the value of a field.
 * @param {Field | undefined} field Field.
 * @param {FlattenedEntryContent} valueMap Values in the locale.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @returns {any} Value: an array for a field with several values.
 */
const getValue = (field, valueMap, keyPath) =>
  getCurrentValue({
    valueMap,
    keyPath,
    isList: !!field && (field.widget === 'list' || isFieldMultiple(field)),
  });

/**
 * Get the field at a key path if the user can edit it in the given locale, and the AI Assistant can
 * change it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {Field | undefined} Field, if any.
 */
const getEditableField = ({ draft, locale, keyPath, valueMap }) => {
  const { collection, isNew, isIndexFile, currentLocales } = draft;
  const getFieldArgs = getDraftFieldArgs(draft, { keyPath, valueMap });
  // A type or a wildcard is only for describing the fields
  const field = /[<>*]/.test(keyPath) ? undefined : getField(getFieldArgs);

  if (
    !field ||
    !Object.hasOwn(currentLocales, locale) ||
    !currentLocales[locale] ||
    isDraftLocked(draft) ||
    isInHiddenFieldGroup(getField({ ...getFieldArgs, keyPath: getTopLevelKey(keyPath) })) ||
    !EDITABLE_FIELD_TYPES.includes(field.widget ?? 'string') ||
    (field.widget === 'list' && getListFieldInfo(/** @type {ListField} */ (field)).hasSubFields)
  ) {
    return undefined;
  }

  const ancestorKeyPaths = getAncestorKeyPaths(keyPath);

  // An object or list item that isn’t there has to be added by the user first
  if (!ancestorKeyPaths.every((path) => hasObject(valueMap, path))) {
    return undefined;
  }

  const ancestors = ancestorKeyPaths.map((path) => getField({ ...getFieldArgs, keyPath: path }));
  const parent = ancestors.at(-1);

  // An item of a List field can be changed if it’s there and made of a single subfield. With
  // variable types, it’s the type that is found in place of a field, and a field with several
  // values is changed as a whole
  if (
    ITEM_INDEX_SUFFIX_REGEX.test(keyPath) &&
    (parent === field || (!!parent && 'types' in parent) || !hasKeyPath(valueMap, keyPath))
  ) {
    return undefined;
  }

  // A single value would replace everything below the key path on save
  if (field.widget !== 'list' && !isFieldMultiple(field) && hasChildKeyPaths(valueMap, keyPath)) {
    return undefined;
  }

  const { isShown, isDuplicated } = getFieldLocaleAccess({
    draft,
    fieldConfig: field,
    keyPath,
    locale,
    valueMap,
  });

  const { hidden, readonly } = getFieldEditorFlags({
    fieldConfig: field,
    autoSet:
      isAutoNowField(field) ||
      isAutoIncrementField({ fieldConfig: field, collection, isIndexFile, keyPath }),
    locked: false,
    isDuplicated,
    isNew,
    parentReadonly: ancestors.some(
      (ancestor) => /** @type {{ readonly?: boolean }} */ (ancestor)?.readonly === true,
    ),
  });

  return isShown && !hidden && !readonly ? field : undefined;
};

/**
 * Work out what can be done with a change now. Called from a `$derived`, it follows the field.
 * @param {EntryDraft} draft Entry draft.
 * @param {AssistantEdit} edit Change.
 * @returns {EditState} State.
 */
export const getEditState = (draft, edit) => {
  const { locale, keyPath } = edit;
  const inSameDraft = edit.draftCreatedAt === draft.createdAt;
  // Follow the whole top-level field, as a list item the field is in can be moved or removed
  const valueMap = getFieldValueMapSnapshot(draft, locale, getTopLevelKey(keyPath));
  // Shown even if it can’t be changed
  const field = getField(getDraftFieldArgs(draft, { keyPath, valueMap }));
  const editable = !!getEditableField({ draft, locale, keyPath, valueMap });
  const current = getValue(field, valueMap, keyPath);

  const value = editable
    ? convertValue({ value: edit.value, field: /** @type {Field} */ (field), locale, draft })
    : edit.value;

  /** @type {EditProblem | undefined} */
  const problem = !editable
    ? 'not_editable'
    : !isSameListItems(edit.itemStates, getListItemStates(valueMap, keyPath), keyPath)
      ? 'list_changed'
      : value === undefined
        ? 'invalid_value'
        : edit.partial
          ? 'partial'
          : undefined;

  // Unless the change made no difference, as the user had entered the same value
  const reverted =
    edit.status === 'applied' &&
    isSameValue(current, edit.base) &&
    !isSameValue(current, edit.applied);

  const status = reverted ? 'proposed' : edit.status;

  return {
    status,
    field,
    current,
    value,
    problem,
    changed: !isSameValue(current, status === 'applied' ? edit.applied : edit.base),
    canApply: status === 'proposed' && !problem,
    canUndo:
      status === 'applied' &&
      inSameDraft &&
      problem !== 'not_editable' &&
      problem !== 'list_changed',
  };
};

/**
 * Create the changes to be reviewed from those the model has proposed. The last one wins if there
 * are several for the same field, and one that changes nothing is left out.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {EditProposal[]} args.proposals Proposed changes.
 * @param {Record<InternalLocaleCode, FlattenedEntryContent>} args.baseValues Values of the entry
 * when the model was asked.
 * @param {FieldKeyPath[]} args.truncatedKeyPaths Key paths of the values the model has only seen a
 * part of, in the locale being edited.
 * @returns {AssistantEdit[]} Changes.
 */
export const createEdits = ({ draft, locale, proposals, baseValues, truncatedKeyPaths }) => {
  /** @type {Map<string, AssistantEdit>} */
  const edits = new Map();

  proposals.forEach(({ locale: _locale = locale, keyPath, value }) => {
    const valueMap = Object.hasOwn(baseValues, _locale) ? baseValues[_locale] : {};
    const field = getField(getDraftFieldArgs(draft, { keyPath, valueMap }));
    const key = JSON.stringify([_locale, keyPath]);

    // Let the last one take the place in the order
    edits.delete(key);
    edits.set(key, {
      id: crypto.randomUUID(),
      locale: _locale,
      keyPath,
      value,
      base: getValue(field, valueMap, keyPath),
      itemStates: getListItemStates(valueMap, keyPath),
      ...(_locale === locale && truncatedKeyPaths.some((path) => isKeyPathWithin(path, keyPath))
        ? { partial: true }
        : {}),
      status: 'proposed',
    });
  });

  return [...edits.values()].filter((edit) => {
    const { problem, current, value } = getEditState(draft, edit);

    return !!problem || !isSameValue(current, value);
  });
};

/**
 * Apply a change to the entry draft, if it can be.
 * @param {EntryDraft} draft Entry draft.
 * @param {AssistantEdit} edit Change, whose status is updated in place.
 */
export const applyEdit = (draft, edit) => {
  const { field, current, value, canApply } = getEditState(draft, edit);

  if (!canApply) {
    return;
  }

  const { locale, keyPath } = edit;
  const { i18n } = /** @type {Field} */ (field);
  const valueMap = getFieldValueMapSnapshot(draft, locale, keyPath);

  const previous = Object.fromEntries(
    Object.entries(valueMap)
      .filter(([path]) => isKeyPathWithin(path, keyPath))
      // The placeholder of a list in a snapshot may have been filled in. See `getSubtree()`
      .map(([path, val]) => [path, Array.isArray(val) ? [] : val]),
  );

  if (Array.isArray(value)) {
    updateNonPrimitiveValue({
      draft,
      valueStoreKey: 'currentValues',
      locale,
      keyPath,
      i18n,
      value,
    });
  } else {
    // The same as typing it, so the value is copied to the other locales if needed
    draft.currentValues[locale][keyPath] = value;
  }

  Object.assign(edit, {
    status: 'applied',
    // The value replaced, which may not be the one the model has seen
    base: current,
    applied: value,
    previous,
    draftCreatedAt: draft.createdAt,
  });
};

/**
 * Give a field back the value it had before a change was applied, if that’s possible.
 * @param {EntryDraft} draft Entry draft.
 * @param {AssistantEdit} edit Change, whose status is updated in place.
 */
export const undoEdit = (draft, edit) => {
  const { field, canUndo } = getEditState(draft, edit);

  if (!canUndo) {
    return;
  }

  const { locale, keyPath } = edit;
  const { i18n } = /** @type {Field} */ (field);
  const previous = /** @type {FlattenedEntryContent} */ (getSnapshot(edit.previous));

  /**
   * Restore the values in a locale.
   * @param {FlattenedEntryContent} valueMap Values in the locale.
   */
  const restore = (valueMap) => {
    Object.keys(valueMap).forEach((path) => {
      if (isKeyPathWithin(path, keyPath) && !(path in previous)) {
        delete valueMap[path];
      }
    });
    // Each locale gets a list placeholder of its own
    Object.assign(valueMap, structuredClone(previous));
  };

  if (Array.isArray(edit.applied)) {
    forEachTargetLocale({ valueStore: draft.currentValues, locale, i18n, draft, keyPath }, restore);
  } else {
    restore(draft.currentValues[locale]);
  }

  Object.assign(edit, {
    status: 'proposed',
    applied: undefined,
    previous: undefined,
    draftCreatedAt: undefined,
    base: getEditState(draft, edit).current,
  });
};
