import { getFieldEditorFlags } from '$lib/services/contents/editor/field-flags';
import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import {
  getAncestorKeyPaths,
  hasKeyPath,
  hasObject,
  ITEM_INDEX_SUFFIX_REGEX,
} from '$lib/services/contents/entry/key-paths';
import { isAutoNowField } from '$lib/services/contents/fields/date-time/auto-now';
import { isAutoIncrementField } from '$lib/services/contents/fields/number/auto-increment';

/**
 * @import { EntryDraft, FlattenedEntryContent, InternalLocaleCode } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * @typedef {object} FieldEditAccess
 * @property {Field} fieldConfig Field configuration.
 * @property {Field | undefined} parentConfig Configuration found at the parent key path, which is
 * that of the variable type for a subfield of a List field item with one.
 * @property {FieldKeyPath | undefined} missingKeyPath Key path of the innermost object or list item
 * that has to be added before the field can be edited, if any. It can be the given key path.
 * @property {boolean} isShown Whether the field, and every field holding it, is shown in the
 * locale.
 * @property {boolean} isDuplicated Whether the value is copied from the default locale.
 * @property {boolean} autoSet Whether the value is set on save.
 * @property {boolean} readonly Whether the value can’t be edited, for any reason including the two
 * above, or because a field holding it can’t be.
 */

/**
 * Work out whether the user can edit a field of an entry draft, for a service that writes to the
 * draft on the user’s behalf. The Edit Pane does the same in `FieldEditor`, where each field gets
 * the state of its parent from the context, while here it’s found by following the key path.
 * Whether the whole entry is locked, and whether the field is hidden by a condition or field group,
 * is left to the caller.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {FlattenedEntryContent} args.valueMap Values in the locale.
 * @returns {FieldEditAccess | undefined} Result, or `undefined` if there’s no such field.
 */
export const getFieldEditAccess = ({ draft, locale, keyPath, valueMap }) => {
  const fieldConfig = getField(getDraftFieldArgs(draft, { keyPath, valueMap }));

  if (!fieldConfig) {
    return undefined;
  }

  const ancestors = getAncestorKeyPaths(keyPath).map((path) => ({
    path,
    config: getField(getDraftFieldArgs(draft, { keyPath: path, valueMap })),
  }));

  // A variable type is found in place of a field for a List field item, and has no `i18n` option
  const ancestorFields = ancestors.filter(({ path, config }, index) => {
    const parent = ancestors[index - 1]?.config;

    return !!config && !(parent && 'types' in parent && ITEM_INDEX_SUFFIX_REGEX.test(path));
  });

  const missingKeyPath =
    ITEM_INDEX_SUFFIX_REGEX.test(keyPath) && !hasKeyPath(valueMap, keyPath)
      ? keyPath
      : ancestors.findLast(({ path }) => !hasObject(valueMap, path))?.path;

  const { isShown, isDuplicated } = getFieldLocaleAccess({
    draft,
    fieldConfig,
    keyPath,
    locale,
    valueMap,
  });

  const autoSet =
    isAutoNowField(fieldConfig) ||
    isAutoIncrementField({
      fieldConfig,
      collection: draft.collection,
      isIndexFile: draft.isIndexFile,
      keyPath,
    });

  const { readonly } = getFieldEditorFlags({
    fieldConfig,
    autoSet,
    locked: false,
    isDuplicated,
    isNew: draft.isNew,
    parentReadonly: ancestorFields.some(
      ({ config }) => /** @type {{ readonly?: boolean }} */ (config).readonly === true,
    ),
  });

  return {
    fieldConfig,
    parentConfig: ancestors.at(-1)?.config,
    missingKeyPath,
    isShown:
      isShown &&
      ancestorFields.every(
        ({ path, config }) =>
          getFieldLocaleAccess({
            draft,
            fieldConfig: /** @type {Field} */ (config),
            keyPath: path,
            locale,
            valueMap,
          }).isShown,
      ),
    isDuplicated,
    autoSet,
    readonly,
  };
};
