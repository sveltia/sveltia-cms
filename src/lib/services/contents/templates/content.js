import { getAssetByPath } from '$lib/services/assets';
import { getOwnedEntryFolderPath } from '$lib/services/assets/entry-folder';
import { getAssetFoldersByPath } from '$lib/services/assets/folders';
import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import { filterRealValues } from '$lib/services/contents/draft';
import { getVisibleValues } from '$lib/services/contents/draft/conditions';
import { serializeContent } from '$lib/services/contents/draft/save/serialize';
import { getAliasesKey, removeAliases } from '$lib/services/contents/entry/aliases';
import { getDraftFieldArgs, getField, getTypedKeyPath } from '$lib/services/contents/entry/fields';
import { getParentKeyPath, hasObject } from '$lib/services/contents/entry/key-paths';
import { getEntryLocaleFile } from '$lib/services/contents/entry/paths';
import { getPermalinkKey } from '$lib/services/contents/entry/permalink';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import { MEDIA_FIELD_TYPES, RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { getFieldReferenceFolder } from '$lib/services/contents/fields/file/helpers';
import { findHiddenField } from '$lib/services/contents/fields/hidden/helpers';
import { isAutoIncrementField } from '$lib/services/contents/fields/number/auto-increment';
import { getEntryOptions, getRefEntries } from '$lib/services/contents/fields/relation/helpers';
import { getRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';
import { getUnlistedEntries } from '$lib/services/contents/fields/relation/quick-add/host';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import {
  removeBlobURLs,
  removeRichTextReferences,
} from '$lib/services/contents/templates/references';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * UnlistedEntry,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * MarkdownField,
 * RelationField,
 * RichTextField,
 * } from '$lib/types/public';
 */

/**
 * Regular expression matching a URL that points outside the repository, or within the page.
 */
const EXTERNAL_URL_REGEX = /^(?:[a-z][a-z\d+.-]*:|\/\/|[#?])/i;
/**
 * Regular expression matching the key path of a list item, capturing the list’s key path and the
 * index.
 */
const LIST_ITEM_KEY_PATH_REGEX = /^(.+)\.(\d+)$/;

/**
 * Check whether each entry of the draft’s collection has a folder of its own, so the assets stored
 * relative to it aren’t shared with other entries.
 * @param {EntryDraft} draft Entry draft.
 * @returns {boolean} Result.
 */
const hasOwnedFolder = ({ collection, originalEntry, defaultLocale }) => {
  // A new entry has no file yet, so go by where the `path` option would put one
  const path = originalEntry
    ? getEntryLocaleFile(originalEntry, { defaultLocale })?.path
    : `${/** @type {InternalEntryCollection} */ (collection)._file?.subPath ?? '_'}.md`;

  return !!path && !!getOwnedEntryFolderPath(collection, path);
};

/**
 * Check whether the given reference points at an asset stored with the entry itself, which another
 * entry can’t use. This is how duplicating an entry tells which assets to copy.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {boolean} args.ownsFolder Result of {@link hasOwnedFolder}.
 * @param {string} args.url Reference.
 * @param {FlattenedEntryContent} args.valueMap Values of the locale.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @returns {boolean} Result.
 */
const isEntryAsset = ({ draft, ownsFolder, url, valueMap, locale, keyPath }) => {
  const { originalEntry: entry, collectionName, fileName, isIndexFile } = draft;
  const typedKeyPath = getTypedKeyPath(getDraftFieldArgs(draft, { valueMap, keyPath }));
  const folder = getFieldReferenceFolder({ collectionName, fileName, typedKeyPath, isIndexFile });

  if (!folder?.entryRelative || !(ownsFolder || folder.hasTemplateTags)) {
    return false;
  }

  const asset = getAssetByPath({
    value: url,
    entry,
    collectionName,
    fileName,
    typedKeyPath,
    locale,
  });

  return (
    !!asset &&
    getAssetFoldersByPath(asset.path).some(
      (f) => f.collectionName === collectionName && f.fileName === fileName && f.entryRelative,
    )
  );
};

/**
 * Close the gaps left in a list by the removed items.
 * @param {FlattenedEntryContent} values Values, modified in place.
 * @param {FieldKeyPath} listKeyPath Key path of the list.
 */
const compactList = (values, listKeyPath) => {
  const items = Object.keys(values)
    .map((keyPath) => ({ keyPath, match: keyPath.match(LIST_ITEM_KEY_PATH_REGEX) }))
    .filter(({ match }) => match?.[1] === listKeyPath)
    .sort((a, b) => Number(a.match?.[2]) - Number(b.match?.[2]))
    .map(({ keyPath }) => {
      const value = values[keyPath];

      delete values[keyPath];

      return value;
    });

  items.forEach((value, index) => {
    values[`${listKeyPath}.${index}`] = value;
  });

  // An emptied list at the top level is left out, so the field’s default value applies
  if (!items.length && listKeyPath.includes('.')) {
    values[listKeyPath] = [];
  }
};

/**
 * Empty a value that mustn’t be shared between entries. A top-level field is left out altogether,
 * so it gets its default value, while a nested one is left blank to keep the object or list item
 * holding it.
 * @param {FlattenedEntryContent} values Values, modified in place.
 * @param {FieldKeyPath} keyPath Key path.
 */
const omitValue = (values, keyPath) => {
  if (keyPath.includes('.')) {
    values[keyPath] = '';
  } else {
    delete values[keyPath];
  }
};

/**
 * Remove a value of a Hidden field, so a new entry gets the field’s default value, which may be
 * generated, e.g. the current date. The object or list item holding the field is kept even if
 * nothing else is in it.
 * @param {FlattenedEntryContent} values Values, modified in place.
 * @param {FieldKeyPath} keyPath Key path of the value.
 * @param {FieldKeyPath} fieldKeyPath Key path of the field.
 */
const removeHiddenValue = (values, keyPath, fieldKeyPath) => {
  const parentKeyPath = getParentKeyPath(fieldKeyPath);

  delete values[keyPath];

  if (parentKeyPath && !hasObject(values, parentKeyPath)) {
    values[parentKeyPath] = {};
  }
};

/**
 * Get what a template can hold of a string value, which may refer to files that have to be left
 * out: a file yet to be uploaded, or an asset stored with the entry itself.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {boolean} args.ownsFolder Result of {@link hasOwnedFolder}.
 * @param {Field | undefined} args.field Field configuration.
 * @param {string} args.value Value.
 * @param {FlattenedEntryContent} args.valueMap Values of the locale.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @returns {string | undefined} The value as is, or the text to replace it with, or `undefined` if
 * the whole value has to be left out.
 */
const getSavableText = ({ draft, ownsFolder, field, value, valueMap, locale, keyPath }) => {
  const widget = String(field?.widget);

  /**
   * Check whether a URL in this value refers to a file that has to be left out.
   * @param {string} url URL.
   * @returns {boolean} Result.
   */
  const isUnsavable = (url) =>
    url.startsWith('blob:') ||
    (!EXTERNAL_URL_REGEX.test(url) &&
      isEntryAsset({ draft, ownsFolder, url, valueMap, locale, keyPath }));

  if (MEDIA_FIELD_TYPES.includes(widget)) {
    return isUnsavable(value) ? undefined : value;
  }

  if (RICH_TEXT_FIELD_TYPES.includes(widget)) {
    return removeRichTextReferences({
      value,
      format: getValueFormat(/** @type {MarkdownField | RichTextField} */ (field)),
      isUnsavable,
    });
  }

  return removeBlobURLs(value);
};

/**
 * Check whether a value of a Relation field refers only to an entry that isn’t saved yet: one added
 * or renamed in the field’s quick-add dialog, which is saved along with the entry being edited, or
 * one only in the pull request of that entry. It may never exist for another entry.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {any} args.value Value.
 * @returns {boolean} Result.
 */
const isUnsavedReference = ({ draft, fieldConfig, value }) => {
  const targets = getRelationTargets(fieldConfig);
  const pendingEntries = /** @type {UnlistedEntry[]} */ (getUnlistedEntries(draft));
  const locales = Object.keys(draft.currentValues);

  /**
   * Check whether the entry goes by the value in any locale.
   * @param {RelationField} target Target the entry belongs to.
   * @param {Entry} refEntry Entry.
   * @returns {boolean} Result.
   */
  const goesByValue = (target, refEntry) =>
    locales.some((locale) =>
      getEntryOptions({ locale, fieldConfig: target, refEntry, pendingEntries }).some(
        (option) => option.value === value,
      ),
    );

  // Nothing can be added from a field referring to a file
  const isUnsaved = targets.some(
    (target) =>
      !target.file &&
      pendingEntries.some(
        ({ collectionName, entry }) =>
          collectionName === target.collection && goesByValue(target, entry),
      ),
  );

  // A saved entry may go by the same value, e.g. a title
  return (
    isUnsaved &&
    !targets.some((target) =>
      getRefEntries(target).some((refEntry) => goesByValue(target, refEntry)),
    )
  );
};

/**
 * Leave out a value referring to a file or an entry that can’t be saved. A list item is removed
 * altogether, and its list has to be compacted afterwards.
 * @param {FlattenedEntryContent} values Values, modified in place.
 * @param {Set<FieldKeyPath>} shrunkLists Key paths of the lists with removed items, modified in
 * place.
 * @param {FieldKeyPath} keyPath Key path.
 */
const leaveOutValue = (values, shrunkLists, keyPath) => {
  const listKeyPath = keyPath.match(LIST_ITEM_KEY_PATH_REGEX)?.[1];

  if (listKeyPath) {
    delete values[keyPath];
    shrunkLists.add(listKeyPath);
  } else {
    omitValue(values, keyPath);
  }
};

/**
 * Get the values of a locale of the draft that a template can hold.
 * @param {EntryDraft} draft Entry draft, which is left as is.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {{ values: FlattenedEntryContent, hasUnsavableReferences: boolean }} Flattened values,
 * and whether any reference to a file or an unsaved entry has been left out.
 */
const getTemplateValueMap = (draft, locale) => {
  const { collection, collectionName, fields, isIndexFile } = draft;

  const {
    _i18n: {
      canonicalSlug: { key: canonicalSlugKey },
    },
  } = /** @type {InternalEntryCollection} */ (collection);

  // Snapshots are detached, so the draft is never changed
  const values = {
    ...getVisibleValues(draft, locale, filterRealValues(getSnapshot(draft.currentValues[locale]))),
  };

  const ownsFolder = hasOwnedFolder(draft);
  /** @type {Set<FieldKeyPath>} */
  const shrunkLists = new Set();
  let hasUnsavableReferences = false;

  removeAliases(values, getAliasesKey({ collection, fields }));

  [
    getPermalinkKey({ collection, fields }),
    getOrderFieldKey(collection),
    getSlugKey({ collection, isIndexFile }),
  ].forEach((key) => {
    if (key) {
      delete values[key];
    }
  });

  // The canonical slug links the locales of one entry. A field with the same name is left alone
  if (!getField({ collectionName, keyPath: canonicalSlugKey, isIndexFile })) {
    delete values[canonicalSlugKey];
  }

  // The values are looked up in the draft’s, which keep the types of variable lists and objects
  const valueMap = { ...values };

  Object.entries(valueMap).forEach(([keyPath, value]) => {
    const field = getField({ collectionName, keyPath, valueMap, isIndexFile });
    const widget = field?.widget;
    const hiddenField = findHiddenField({ collectionName, keyPath, valueMap, isIndexFile });

    if (value === undefined) {
      delete values[keyPath];
    } else if (hiddenField) {
      removeHiddenValue(values, keyPath, hiddenField.keyPath);
    } else if (
      field &&
      (widget === 'uuid' ||
        widget === 'compute' ||
        isAutoIncrementField({ fieldConfig: field, collection, isIndexFile, keyPath }))
    ) {
      omitValue(values, keyPath);
    } else if (
      widget === 'relation' &&
      isUnsavedReference({ draft, fieldConfig: /** @type {RelationField} */ (field), value })
    ) {
      hasUnsavableReferences = true;
      leaveOutValue(values, shrunkLists, keyPath);
    } else if (typeof value === 'string' && value) {
      const newValue = getSavableText({
        draft,
        ownsFolder,
        field,
        value,
        valueMap,
        locale,
        keyPath,
      });

      if (newValue !== value) {
        hasUnsavableReferences = true;

        if (newValue === undefined) {
          leaveOutValue(values, shrunkLists, keyPath);
        } else {
          values[keyPath] = newValue;
        }
      }
    }
  });

  shrunkLists.forEach((listKeyPath) => {
    compactList(values, listKeyPath);
  });

  return { values, hasUnsavableReferences };
};

/**
 * Get the locales of the draft that are turned on.
 * @param {EntryDraft} draft Entry draft.
 * @returns {InternalLocaleCode[]} Locales.
 */
const getEnabledLocales = ({ currentValues, currentLocales }) =>
  Object.keys(currentValues).filter((locale) => currentLocales[locale]);

/**
 * Check whether saving the draft as a template would leave out any reference: to a file yet to be
 * uploaded, to an asset stored with the entry itself, or to an entry that isn’t saved yet.
 * @param {EntryDraft} draft Entry draft.
 * @returns {boolean} Result.
 */
export const hasUnsavableTemplateReferences = (draft) =>
  getEnabledLocales(draft).some(
    (locale) => getTemplateValueMap(draft, locale).hasUnsavableReferences,
  );

/**
 * Get the content of a template made from the draft: the values of each enabled locale, nested as
 * in an entry file, without what mustn’t be shared between entries. Empty values are all kept, so
 * a new entry gets the same ones.
 * @param {EntryDraft} draft Entry draft.
 * @returns {Record<InternalLocaleCode, any>} Content keyed by locale.
 */
export const getTemplateContent = (draft) =>
  Object.fromEntries(
    getEnabledLocales(draft).map((locale) => [
      locale,
      serializeContent({
        draft,
        locale,
        valueMap: getTemplateValueMap(draft, locale).values,
        // Nothing in a template is specific to TOML, which entries may be stored in
        format: 'json',
        keepEmptyValues: true,
      }),
    ]),
  );
