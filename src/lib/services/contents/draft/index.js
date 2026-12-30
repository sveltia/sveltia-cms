import { isObject, toRaw } from '@sveltia/utils/object';
import { stripSlashes } from '@sveltia/utils/string';
import equal from 'fast-deep-equal';

import { hasHeldValues } from '$lib/services/contents/draft/held-values';
import { getReferencedEditedEntries } from '$lib/services/contents/draft/pending-entries';
import { getKeysByPrefix } from '$lib/services/contents/entry/key-paths';
import { isPlaceholder } from '$lib/services/contents/entry/subtree';
import { INTERNAL_PROP_PREFIX } from '$lib/services/contents/fields/internal-props';
import { isPairOrderModified } from '$lib/services/contents/fields/key-value/order';
import { COMPONENT_NAME_PREFIX_REGEX } from '$lib/services/contents/fields/rich-text';

/**
 * Regex to match internal properties added to list items, which should be excluded from output.
 */
export const INTERNAL_PROP_REGEX = new RegExp(`\\.${INTERNAL_PROP_PREFIX}\\w+$`);

/**
 * Draft properties holding the collection configuration, the entry being edited and the default
 * values, which are fixed for the lifetime of a draft. Every function building a draft hands these
 * to `createState()` as static keys, so that all the drafts opened for one collection hand out the
 * very same objects rather than a reactive proxy each.
 * @see https://github.com/sveltia/sveltia-cms/issues/1006
 */
export const STATIC_DRAFT_KEYS = [
  'collection',
  'collectionFile',
  'defaultValues',
  'fields',
  'originalEntry',
];

/**
 * @import {
 * AssetFolderInfo,
 * AssetMetadata,
 * EditableAssetMetadata,
 * EntryDraft,
 * EntryDraftValues,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * LocaleContentMap,
 * LocaleSlugMap,
 * LocaleStateMap,
 * } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Nesting depth of the {@link suspendAutoDuplication} calls currently in flight.
 */
let autoDupSuspendDepth = 0;

/**
 * Whether the automatic i18n duplication in the draft value proxies is currently enabled. It’s
 * temporarily disabled for performance reasons when making large changes to the values. Use
 * {@link suspendAutoDuplication} to disable it.
 * @returns {boolean} Result.
 */
export const isAutoDuplicationEnabled = () => !autoDupSuspendDepth;

/**
 * Run the given function with the automatic i18n duplication in the draft value proxies suspended.
 *
 * A caller that writes a `duplicate` field to every locale itself has to stop the proxy from
 * duplicating the same value again. Suspensions nest — the proxy is re-enabled only once the
 * outermost one finishes — so a caller doesn’t have to know whether anything it calls suspends
 * too. The suspension is released even if the function throws.
 * @param {() => any} fn Function to run. If it returns a promise, the suspension is held until that
 * promise settles.
 * @returns {any} Whatever `fn` returns.
 * @throws {Error} Whatever `fn` throws, after releasing the suspension.
 */
export const suspendAutoDuplication = (fn) => {
  autoDupSuspendDepth += 1;

  /**
   * Release this suspension, re-enabling the duplication if it was the outermost one.
   */
  const release = () => {
    autoDupSuspendDepth -= 1;
  };

  /** @type {any} */
  let result;

  try {
    result = fn();
  } catch (ex) {
    release();
    throw ex;
  }

  if (result instanceof Promise) {
    return result.finally(release);
  }

  release();

  return result;
};

/**
 * Revoke the blob URLs of the given outgoing draft’s unsaved files, including those of its
 * companion files.
 *
 * Each of these URLs keeps its entire file in memory until it’s revoked, and nothing else releases
 * them: the URL is the field value for the duration of the editing session, and is swapped for the
 * real file path when the entry is saved. Once the draft is replaced, the URLs are unreachable but
 * still registered with the browser, so every image attached in the editor would stay in memory
 * until the page is reloaded. A restored backup regenerates its URLs from the stored files, so
 * discarding them here doesn’t break that.
 * @param {EntryDraft | null | undefined} draft The outgoing draft, if any.
 */
export const revokeDraftFileURLs = (draft) => {
  [draft, ...(draft?.companionFiles ?? []).map((file) => file.draft)].forEach((fileDraft) => {
    Object.keys(fileDraft?.files ?? {}).forEach((blobURL) => {
      URL.revokeObjectURL(blobURL);
    });
  });
};

/**
 * Filter out internal properties from a value map.
 * @param {FlattenedEntryContent} valueMap The value map to filter.
 * @returns {FlattenedEntryContent} The filtered value map.
 */
export const filterRealValues = (valueMap) =>
  Object.fromEntries(Object.entries(valueMap).filter(([key]) => !INTERNAL_PROP_REGEX.test(key)));

/**
 * Check whether a value map key holds content that the comparison below has to look at. Internal
 * properties are bookkeeping rather than content. An `undefined` value is left out as well: it’s
 * empty when the entry is written, so it makes no difference to the saved file whether the key is
 * there, and a key holding one can’t always be reproduced — reverting a field assigns the original
 * `undefined` back to a property that was just deleted, which leaves a state proxy without the key.
 * @param {FlattenedEntryContent} valueMap Value map to look in.
 * @param {string} key Key to check.
 * @returns {boolean} Whether the key counts.
 */
export const isRealKey = (valueMap, key) =>
  !INTERNAL_PROP_REGEX.test(key) && valueMap[key] !== undefined;

/**
 * Collect the values stored at the given field key path and under it, leaving out the keys that
 * {@link isRealKey} doesn’t count.
 * @param {FlattenedEntryContent} valueMap Flattened content for a locale.
 * @param {FieldKeyPath} keyPath Field key path.
 * @param {object} [options] Options.
 * @param {boolean} [options.relative] Whether to key the values by their path relative to the
 * field, in which case the field’s own value, if any, is keyed by an empty string. Otherwise they
 * are keyed by their full key path.
 * @param {boolean} [options.dropEmptyPlaceholders] Whether to leave out empty object/array
 * placeholders as well. An Object or List field may or may not have one at its own key path,
 * depending on how the value map was built, while the actual values are always flattened to their
 * own key paths.
 * @returns {FlattenedEntryContent} Collected values.
 */
export const collectFieldValues = (
  valueMap,
  keyPath,
  { relative = false, dropEmptyPlaceholders = false } = {},
) => {
  const prefix = `${keyPath}.`;

  // This runs for every field editor on every change, so the key paths under the field are looked
  // up in the value map’s index rather than by walking all of them
  return Object.fromEntries(
    [...(Object.hasOwn(valueMap, keyPath) ? [keyPath] : []), ...getKeysByPrefix(valueMap, prefix)]
      .filter((key) => {
        if (!isRealKey(valueMap, key)) {
          return false;
        }

        const value = valueMap[key];

        return !(
          dropEmptyPlaceholders &&
          (isObject(value) || Array.isArray(value)) &&
          !Object.keys(value).length
        );
      })
      .map((key) => [relative ? key.slice(prefix.length) : key, valueMap[key]]),
  );
};

/**
 * Compare a locale’s original and current value maps, ignoring internal properties in the current
 * one. Equivalent to deep-comparing {@link filterRealValues} of the current map against the
 * original, but without building the filtered copy first.
 * @param {FlattenedEntryContent} originalValueMap Original values for the locale.
 * @param {FlattenedEntryContent} currentValueMap Current values for the locale.
 * @returns {boolean} Whether the values differ.
 */
export const isValueMapModified = (originalValueMap, currentValueMap) => {
  let realKeyCount = 0;

  /**
   * Check whether a key counts. An empty object or array kept for an object, list item or list
   * that has values again makes no difference.
   * @param {FlattenedEntryContent} valueMap Values.
   * @param {string} key Key.
   * @returns {boolean} Result.
   */
  const counts = (valueMap, key) => {
    if (!isRealKey(valueMap, key)) {
      return false;
    }

    if (!isPlaceholder(valueMap[key])) {
      return true;
    }

    const prefix = `${key}.`;

    // An internal property, like the ID of a list item, is not a value
    return !Object.keys(valueMap).some(
      (_key) => _key.startsWith(prefix) && isRealKey(valueMap, _key),
    );
  };

  const anyValueChanged = Object.keys(currentValueMap).some((key) => {
    if (!counts(currentValueMap, key)) {
      return false;
    }

    realKeyCount += 1;

    return (
      !Object.hasOwn(originalValueMap, key) || !equal(originalValueMap[key], currentValueMap[key])
    );
  });

  // Also catch keys that only exist in the original map, which the loop above cannot see
  return (
    anyValueChanged ||
    Object.keys(originalValueMap).filter((key) => counts(originalValueMap, key)).length !==
      realKeyCount
  );
};

/**
 * Get the locales of the draft’s values that have to be compared to tell whether the draft has been
 * modified. A locale disabled before and after the edit is not saved, so its values make no
 * difference, e.g. the ones copied from the default locale when the locale was enabled and then
 * disabled again.
 * @param {EntryDraft} draft Entry draft.
 * @param {LocaleContentMap} values Original or current values of the draft.
 * @returns {InternalLocaleCode[]} Locales.
 */
const getComparedLocales = ({ originalLocales, currentLocales }, values) =>
  Object.keys(values).filter(
    (locale) => originalLocales[locale] !== false || currentLocales[locale] !== false,
  );

/**
 * Compare the original and current values of the given locales in the draft.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode[]} locales Locales to compare, from {@link getComparedLocales}.
 * @returns {boolean} Whether the values differ.
 */
const areValuesModified = (draft, locales) => {
  const { originalValues, currentValues } = draft;

  if (locales.length !== getComparedLocales(draft, originalValues).length) {
    return true;
  }

  return locales.some((locale) => {
    const originalValueMap = originalValues[locale];

    return !originalValueMap || isValueMapModified(originalValueMap, currentValues[locale]);
  });
};

/**
 * Check whether the given entry draft has been modified.
 *
 * Called from a `$derived`, this is recomputed whenever any of the compared values changes — so on
 * every keystroke in the editor — hence the hand-rolled value comparison instead of deep-comparing
 * a filtered copy of the whole content.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @returns {boolean} Whether the draft has been modified. `false` if there is no draft.
 */
export const isDraftModified = (draft) => {
  if (!draft) {
    return false;
  }

  const {
    originalLocales,
    currentLocales,
    originalSlugs,
    currentSlugs,
    originalPath,
    currentPath,
  } = draft;

  const locales = getComparedLocales(draft, draft.currentValues);

  return (
    !equal(originalLocales, currentLocales) ||
    !equal(originalSlugs, currentSlugs) ||
    // Moving an entry with the path editor is a change of its own, with no field to go with it
    stripSlashes(originalPath ?? '') !== stripSlashes(currentPath ?? '') ||
    // Internal properties are excluded from the value comparison
    areValuesModified(draft, locales) ||
    // A change held back by the rich text editor isn’t in the values, but the user has made it
    hasHeldValues(draft) ||
    // Reordering the pairs of a KeyValue field changes no value, only the order they are saved in
    isPairOrderModified({ draft, isRealKey, locales }) ||
    // An existing entry edited from a Relation field is saved along with the entry, which may
    // otherwise be left as it was, as long as the entry still refers to it
    getReferencedEditedEntries(draft).length > 0 ||
    // So are the metadata edits made to the assets in a File or Image field
    Object.keys(draft.assetMetadata ?? {}).length > 0
  );
};

/**
 * Copy the values of the given draft that a backup restores to a plain object. The draft is a
 * `$state` proxy, which IndexedDB can’t clone, so every part has to be copied. `File` objects are
 * cloneable as they are.
 * @param {EntryDraft} draft Draft.
 * @returns {EntryDraftValues} Values.
 */
export const getDraftValues = ({
  currentLocales = {},
  currentPath,
  pathPicked,
  currentSlugs = {},
  currentValues = {},
  heldValues = {},
  files,
  assetMetadata = {},
  prefilled = false,
  templateId,
}) => ({
  currentLocales: /** @type {LocaleStateMap} */ (toRaw(currentLocales)),
  currentSlugs: /** @type {LocaleSlugMap} */ (toRaw(currentSlugs)),
  // The folder chosen with the path editor, which only a collection with `meta.path` has
  ...(currentPath !== undefined ? { currentPath } : {}),
  ...(pathPicked ? { pathPicked } : {}),
  currentValues: /** @type {LocaleContentMap} */ (toRaw(currentValues)),
  // A component gets another ID when the draft is opened again, so the text of its fields couldn’t
  // be found
  heldValues: Object.fromEntries(
    Object.entries(heldValues).map(([locale, valueMap]) => [
      locale,
      Object.fromEntries(
        Object.entries(valueMap).filter(([keyPath]) => !COMPONENT_NAME_PREFIX_REGEX.test(keyPath)),
      ),
    ]),
  ),
  files: Object.fromEntries(
    Object.entries(files).map(
      ([blobURL, { file, folder, replace, subfolderPath, nameTemplate, metadata }]) => [
        blobURL,
        {
          file,
          folder: folder ? /** @type {AssetFolderInfo} */ (toRaw(folder)) : folder,
          replace,
          subfolderPath,
          // The metadata to save with the file, e.g. the credit of a stock photo
          ...(metadata ? { metadata: /** @type {AssetMetadata} */ (toRaw(metadata)) } : {}),
          // The random values are kept in a `Map`, which a JSON round trip would lose
          ...(nameTemplate
            ? {
                nameTemplate: {
                  ...nameTemplate,
                  randomValues: new Map(nameTemplate.randomValues),
                  dateTimeParts: { ...nameTemplate.dateTimeParts },
                },
              }
            : {}),
        },
      ],
    ),
  ),
  // So the preview is still sanitized once the values are restored
  ...(prefilled ? { prefilled } : {}),
  // So a revert brings back the template the entry was started from, or a blank entry
  ...(templateId !== undefined ? { templateId } : {}),
  // The metadata edits made to the saved assets the entry uses
  ...(Object.keys(assetMetadata).length
    ? {
        assetMetadata: /** @type {Record<string, EditableAssetMetadata>} */ (toRaw(assetMetadata)),
      }
    : {}),
});
