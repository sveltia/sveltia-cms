/**
 * Writes made to the entry draft by custom previews, with the `setValue` prop of a preview template
 * or the `onChange` prop of a custom field preview. See `preview-access.js` for what they can
 * change.
 */

import { suspendAutoDuplication } from '$lib/services/contents/draft';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import { keepEmptyItems } from '$lib/services/contents/draft/update/list';
import {
  getPreviewWriteRefusal,
  getSeenValue,
  isMirrored,
} from '$lib/services/contents/draft/update/preview-access';
import {
  getChangedListKeyPaths,
  keepItemProps,
} from '$lib/services/contents/draft/update/preview-items';
import { toPlainValue } from '$lib/services/contents/draft/update/preview-value';
import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import {
  hasChildKeyPaths,
  isKeyPathWithin,
  ITEM_INDEX_SUFFIX_REGEX,
} from '$lib/services/contents/entry/key-paths';
import { getSubtree, getSubtreeEntries } from '$lib/services/contents/entry/subtree';
import {
  getDuplicateKeysFieldKeyPaths,
  syncDuplicateKeys,
} from '$lib/services/contents/fields/key-value/duplicate-keys';
import { getPairsFromContent } from '$lib/services/contents/fields/key-value/pairs';
import { getLocalizedFieldValue } from '$lib/services/contents/fields/locale';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, ObjectFieldWithTypes } from '$lib/types/public';
 */

/**
 * Check whether a key path is that of the variable type name of an Object field or List item, e.g.
 * `blocks.0.type`.
 * @param {GetFieldArgs} getFieldArgs Arguments for the `getField` function, including the key path.
 * @returns {boolean} Result.
 */
const isTypeKeyPath = (getFieldArgs) => {
  const segments = getFieldArgs.keyPath.split('.');
  const key = segments.pop();
  const keyPath = segments.join('.').replace(ITEM_INDEX_SUFFIX_REGEX, '');

  const { types, typeKey = 'type' } = /** @type {Partial<ObjectFieldWithTypes>} */ (
    getField({ ...getFieldArgs, keyPath }) ?? {}
  );

  return !!types && key === typeKey;
};

/**
 * Write the changed values of a field that isn’t the same in every locale one by one. That’s how
 * the value proxy copies those of a subfield shared between locales, or those another locale
 * follows with the `duplicate_if_empty` i18n strategy, to the other locales, which it doesn’t do
 * while a whole value is written.
 * @param {GetFieldArgs & { valueMap: FlattenedEntryContent }} getFieldArgs Arguments for the
 * `getField` function, including the key path of the field and the live values in the locale.
 * @param {any} value New value.
 */
const writeThroughProxy = (getFieldArgs, value) => {
  const { keyPath, valueMap } = getFieldArgs;

  if (value === null || typeof value !== 'object') {
    if (!hasChildKeyPaths(valueMap, keyPath)) {
      valueMap[keyPath] = value;
    }

    return;
  }

  const entries = getSubtreeEntries(keyPath, value);

  // The variable types have to be there first, the outermost one before those within it, as the
  // proxy resolves the subfields from them. It would otherwise take a value of the previous type as
  // one to be copied to, or deleted from, another locale that still has that type
  Object.keys(entries)
    .sort((a, b) => a.split('.').length - b.split('.').length)
    .forEach((key) => {
      if (
        key !== keyPath &&
        valueMap[key] !== entries[key] &&
        isTypeKeyPath({ ...getFieldArgs, keyPath: key })
      ) {
        valueMap[key] = entries[key];
      }
    });

  Object.keys(valueMap).forEach((key) => {
    if (isKeyPathWithin(key, keyPath) && !(key in entries)) {
      delete valueMap[key];
    }
  });

  Object.entries(entries).forEach(([key, child]) => {
    if (key !== keyPath && valueMap[key] !== child) {
      valueMap[key] = child;
    }
  });
};

/**
 * Localize the values just copied as they are to the other locales, such as a Relation field value
 * prefixed with the locale, which the value proxy does when a value is typed in.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale the value has been written in.
 * @param {FieldKeyPath} keyPath Key path of a field holding the same value in every locale.
 */
const localizeCopiedValues = (draft, locale, keyPath) => {
  const { currentValues } = draft;
  const source = currentValues[locale];

  // A synced value would otherwise be copied back
  suspendAutoDuplication(() => {
    Object.entries(currentValues).forEach(([targetLocale, content]) => {
      Object.keys(content).forEach((key) => {
        const value = content[key];

        // A locale without the same List item hasn’t got a copy
        if (targetLocale === locale || !isKeyPathWithin(key, keyPath) || value !== source[key]) {
          return;
        }

        const fieldConfig = getField(getDraftFieldArgs(draft, { keyPath: key, valueMap: source }));

        const localizedValue = fieldConfig
          ? getLocalizedFieldValue({ fieldConfig, value, sourceLocale: locale, targetLocale })
          : value;

        if (localizedValue !== value) {
          content[key] = localizedValue;
        }
      });
    });
  });
};

/**
 * Get the keys of a KeyValue field as a string that can be compared.
 * @param {FlattenedEntryContent} valueMap Values in the locale.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @returns {string} Serialized keys.
 */
const serializeKeys = (valueMap, keyPath) =>
  JSON.stringify(getPairsFromContent(valueMap, keyPath).map(([key]) => key));

/**
 * Write a value, along with what has to follow in the other locales.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of an existing field.
 * @param {any} args.value New plain value.
 */
const writeValue = ({ draft, locale, keyPath, value }) => {
  const { currentValues, defaultLocale } = draft;
  const valueMap = currentValues[locale];
  const getFieldArgs = getDraftFieldArgs(draft, { keyPath, valueMap });
  const { i18n = false } = /** @type {Field} */ (getField(getFieldArgs));
  const multiple = Object.keys(currentValues).length > 1;
  const mirrored = isMirrored(draft, locale, keyPath);
  const current = getValueMapSnapshot(draft, locale);
  const seen = getSeenValue(draft, locale, keyPath);

  const newValue = keepItemProps({
    value,
    current: getSubtree(current, keyPath),
    seen,
    keyPath,
    /**
     * Check whether there’s a List field at a key path.
     * @param {FieldKeyPath} path Key path.
     * @returns {boolean} Result.
     */
    isList: (path) => getField({ ...getFieldArgs, keyPath: path })?.widget === 'list',
  });

  if (multiple && !mirrored) {
    writeThroughProxy(getFieldArgs, newValue);
  }

  updateFieldValue({
    draft,
    valueStoreKey: 'currentValues',
    locale,
    keyPath,
    i18n,
    value: newValue,
  });

  // A List item with nothing set only has its internal properties now, which previews don’t get
  suspendAutoDuplication(() => {
    Object.values(currentValues).forEach(keepEmptyItems);
  });

  if (!multiple) {
    return;
  }

  if (mirrored) {
    localizeCopiedValues(draft, locale, keyPath);

    return;
  }

  if (value === null || typeof value !== 'object') {
    return;
  }

  // The items of a List that isn’t paired differ between locales, so once they’ve been added,
  // removed or moved in one, those at the same position no longer have anything to do with each
  // other
  const changedListKeyPaths = getChangedListKeyPaths(value, seen, keyPath);

  // Keys changed in the default locale have to reach the other locales, and those within a value
  // written in another locale have to line up with the default locale again
  getDuplicateKeysFieldKeyPaths({
    valueStore: currentValues,
    getFieldArgs: getDraftFieldArgs(draft),
  }).forEach((path) => {
    if (
      isKeyPathWithin(path, keyPath) &&
      !changedListKeyPaths.some((listKeyPath) => isKeyPathWithin(path, listKeyPath)) &&
      serializeKeys(valueMap, path) !== serializeKeys(current, path)
    ) {
      syncDuplicateKeys({ valueStore: currentValues, defaultLocale, keyPath: path });
    }
  });
};

/**
 * Write a value given by a custom preview to the entry draft, if the Edit Pane would let the user
 * make the same change. A refused write is reported in the console. This never throws.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft, read when the preview writes.
 * @param {string | undefined} args.draftId ID of the draft the preview was rendered for. The user
 * may have opened another entry by the time a preview writes, e.g. once a request has ended.
 * @param {InternalLocaleCode} args.locale Locale being previewed.
 * @param {FieldKeyPath} args.keyPath Field key path, e.g. `body` or `items.0.title`.
 * @param {any} args.value New value, which can include Immutable collections.
 * @returns {boolean} Whether the value has been written.
 */
export const writePreviewValue = ({ draft, draftId, locale, keyPath, value }) => {
  /** @type {string | undefined} */
  let reason;

  try {
    const plainValue = toPlainValue(value);

    reason =
      draft && draft.id !== draftId
        ? 'the entry is no longer open'
        : getPreviewWriteRefusal({ draft, locale, keyPath, value: plainValue });

    if (!reason) {
      writeValue({ draft: /** @type {EntryDraft} */ (draft), locale, keyPath, value: plainValue });

      return true;
    }
  } catch (/** @type {any} */ error) {
    reason = error?.message ?? String(error);
  }

  // eslint-disable-next-line no-console
  console.warn(
    `A custom preview couldn’t change “${typeof keyPath === 'string' ? keyPath : typeof keyPath}”: ${reason}.`,
  );

  return false;
};
