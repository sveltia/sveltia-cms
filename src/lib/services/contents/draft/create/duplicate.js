import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import { getSharedEntryFileName } from '$lib/services/contents/collection/nested';
import { getDuplicateParentPath } from '$lib/services/contents/collection/nested/template';
import { STATIC_DRAFT_KEYS } from '$lib/services/contents/draft';
import { getSlugEditorProp } from '$lib/services/contents/draft/create';
import { runDefaultValueProviders } from '$lib/services/contents/draft/create/default-value-providers';
import {
  isSameVariableType,
  processDefaultValues,
} from '$lib/services/contents/draft/create/default-values';
import { copyEntryRelativeAssets } from '$lib/services/contents/draft/create/duplicate-assets';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import {
  fillUuidValues,
  getRenewedUniqueValue,
} from '$lib/services/contents/draft/create/unique-values';
import { createValueMap } from '$lib/services/contents/draft/create/versioned-map.svelte';
import { sharePendingEntries } from '$lib/services/contents/draft/file-drafts';
import { createHeldValueHooks } from '$lib/services/contents/draft/held-values';
import { setHostDraft } from '$lib/services/contents/draft/host-draft';
import { showDuplicateToast } from '$lib/services/contents/editor';
import { getAliasesKey, removeAliases } from '$lib/services/contents/entry/aliases';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import { isArrayItemKeyPath } from '$lib/services/contents/entry/key-paths';
import { getEntryDisplayLocale } from '$lib/services/contents/entry/paths';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import { deleteSubtree, pickSubtree } from '$lib/services/contents/entry/subtree';
import { findHiddenField } from '$lib/services/contents/fields/hidden/helpers';
import { getInitialValue as getInitialUuidValue } from '$lib/services/contents/fields/uuid/helpers';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { isFieldTranslatable } from '$lib/services/contents/i18n/fields';
import { isDuplicatedField } from '$lib/services/contents/i18n/shared-values';
import { createState, getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
 * @import {
 * CompanionFileDraft,
 * EntryDraft,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * LocaleContentMap,
 * } from '$lib/types/private';
 * @import { FieldKeyPath, HiddenField, UuidField } from '$lib/types/public';
 */

/**
 * Reset the values of a locale that must be unique to each entry: remove the canonical slug, the
 * URL aliases and the manual sort order, and give the UUID, Compute and Hidden fields new values.
 * The value map is modified in place. The source locale gets new values for its duplicated fields
 * as well, which the other locales then take (see {@link propagateDuplicatedValues}).
 * @param {object} args Arguments.
 * @param {Omit<GetFieldArgs, 'valueMap' | 'keyPath'>} args.getFieldArgs Arguments for
 * `getField()`, without the value map and the key path.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {InternalLocaleCode} args.defaultLocale Default locale code.
 * @param {InternalLocaleCode} [args.sourceLocale] Locale the duplicated fields take their new
 * values from: the default locale, unless the entry doesn’t exist in it (see `duplicateDraft()`).
 * @param {FlattenedEntryContent} args.valueMap Detached copy of the locale’s values.
 * @param {string} args.canonicalSlugKey Property name of the canonical slug.
 * @param {string} [args.slugKey] Property name of the localized slug, if the collection
 * uses the `slug_field` option.
 * @param {string | undefined} args.aliasesKey Property name of the entry’s URL aliases.
 * @param {string | undefined} args.orderFieldKey Property name of the entry order field.
 * @param {FlattenedEntryContent} [args.providedValues] Values of the default value providers for
 * the locale, which Hidden fields take in place of the default values.
 * @returns {{ duplicatedHiddenKeyPaths: Set<FieldKeyPath>, clearedUuidFields: Map<FieldKeyPath,
 * UuidField> }} Key paths of the duplicated Hidden fields, which take the source locale’s new
 * values once those are in place, and the duplicated UUID fields cleared for the same reason, along
 * with their configuration. Both are only populated in a locale other than the source locale.
 */
export const resetUniqueValues = ({
  getFieldArgs: baseGetFieldArgs,
  locale,
  defaultLocale,
  sourceLocale = defaultLocale,
  valueMap,
  canonicalSlugKey,
  slugKey,
  aliasesKey,
  orderFieldKey,
  providedValues = {},
}) => {
  /** @type {Set<FieldKeyPath>} */
  const duplicatedHiddenKeyPaths = new Set();
  /** @type {Map<FieldKeyPath, UuidField>} */
  const clearedUuidFields = new Map();

  // Remove the canonical slug
  delete valueMap[canonicalSlugKey];

  // The duplicate gets slugs of its own
  if (slugKey) {
    delete valueMap[slugKey];
  }

  // Remove any redirects from the original entry’s previous paths, which must not be claimed by
  // more than one entry
  removeAliases(valueMap, aliasesKey);

  // Drop the manual sort order; a fresh value will be assigned at save time so the duplicate gets a
  // unique order even after backup/restore round trips
  if (orderFieldKey) {
    delete valueMap[orderFieldKey];
  }

  const getFieldArgs = { ...baseGetFieldArgs, valueMap };
  /** @type {Map<FieldKeyPath, HiddenField>} */
  const hiddenFields = new Map();

  // Reset some unique values
  Object.keys(valueMap).forEach((keyPath) => {
    const hidden = findHiddenField({ ...getFieldArgs, keyPath });
    const fieldConfig = hidden?.fieldConfig ?? getField({ ...getFieldArgs, keyPath });

    if (!fieldConfig) {
      return;
    }

    if (locale === sourceLocale || isFieldTranslatable(fieldConfig.i18n)) {
      if (hidden) {
        // An object or array value is flattened into key paths below the field’s own, e.g.
        // `tags.0`, which are replaced along with it once all the old values are gone. A field
        // without a default value keeps its value, unless a provider gives it another one below
        if (hidden.fieldConfig.default !== undefined) {
          delete valueMap[keyPath];
        }

        hiddenFields.set(hidden.keyPath, hidden.fieldConfig);
      } else {
        valueMap[keyPath] = getRenewedUniqueValue({
          fieldConfig,
          keyPath,
          value: valueMap[keyPath],
          locale,
          defaultLocale,
        });
      }
    } else if (
      // A duplicated field takes the source locale’s new value, once that’s in place. A Compute
      // field is left alone, as the source locale’s new value is copied to it, so every locale
      // shares the same UUIDs
      (hidden || fieldConfig.widget === 'uuid') &&
      isDuplicatedField({
        fieldConfig,
        getFieldArgs: { ...getFieldArgs, keyPath: hidden?.keyPath ?? keyPath },
      })
    ) {
      if (hidden) {
        if (hidden.fieldConfig.default !== undefined) {
          delete valueMap[keyPath];
        }

        duplicatedHiddenKeyPaths.add(hidden.keyPath);
      } else {
        // Cleared for `fillUuidValues()` to copy the source locale’s new value
        valueMap[keyPath] = '';
        clearedUuidFields.set(keyPath, /** @type {UuidField} */ (fieldConfig));
      }
    }
  });

  // Fill in the defaults once all the old values are gone, so a key path that comes after its own
  // items, like `tags` after `tags.0`, doesn’t take the default away again
  hiddenFields.forEach((fieldConfig, keyPath) => {
    // The items of a list are the original entry’s, not those the providers gave the values for
    const provided = isArrayItemKeyPath(keyPath) ? {} : pickSubtree(providedValues, keyPath);

    if (
      Object.keys(provided).length &&
      isSameVariableType({
        getFieldArgs: { ...getFieldArgs, keyPath },
        defaultValues: providedValues,
      })
    ) {
      deleteSubtree(valueMap, keyPath);
      Object.assign(valueMap, provided);
    } else if (fieldConfig.default !== undefined) {
      valueMap[keyPath] = getRenewedUniqueValue({ fieldConfig, keyPath, locale, defaultLocale });
    }
  });

  return { duplicatedHiddenKeyPaths, clearedUuidFields };
};

/**
 * Give the duplicated fields in the other locales the source locale’s new values, once
 * {@link resetUniqueValues} has run for every locale. The content map is modified in place.
 * @param {object} args Arguments.
 * @param {LocaleContentMap} args.currentValues Detached copies of the values of every locale.
 * @param {InternalLocaleCode} args.sourceLocale Locale the duplicated fields take their values
 * from, usually the default locale (see `duplicateDraft()`).
 * @param {Omit<GetFieldArgs, 'valueMap' | 'keyPath'>} args.getFieldArgs Arguments for
 * `getField()`, without the value map and the key path.
 * @param {Map<InternalLocaleCode, Set<FieldKeyPath>>} args.duplicatedHiddenFieldMap Key paths of
 * the duplicated Hidden fields in each locale other than the source locale.
 * @param {Map<InternalLocaleCode, Map<FieldKeyPath, UuidField>>} args.clearedUuidFieldMap
 * Duplicated UUID fields cleared in each locale other than the source locale, along with their
 * configuration.
 */
export const propagateDuplicatedValues = ({
  currentValues,
  sourceLocale,
  getFieldArgs,
  duplicatedHiddenFieldMap,
  clearedUuidFieldMap,
}) => {
  const sourceValueMap = currentValues[sourceLocale];

  // A duplicated field holds the same value in every locale, so the other locales take the source
  // locale’s new value rather than keeping the original entry’s or getting one of their own
  duplicatedHiddenFieldMap.forEach((keyPaths, locale) => {
    keyPaths.forEach((keyPath) => {
      const values = pickSubtree(sourceValueMap, keyPath);

      // A field without a default value still has its old value here, which it keeps if the source
      // locale has none
      if (Object.keys(values).length) {
        deleteSubtree(currentValues[locale], keyPath);
        Object.assign(currentValues[locale], values);
      }
    });
  });

  // `fillUuidValues()` copies the duplicated UUIDs from the locale given as the default locale
  fillUuidValues({ contentMap: currentValues, defaultLocale: sourceLocale, getFieldArgs });

  // A list item that only exists in another locale has no source locale’s value to copy, so it
  // gets a UUID of its own rather than keeping the original entry’s or being left empty
  clearedUuidFieldMap.forEach((fieldMap, locale) => {
    fieldMap.forEach((fieldConfig, keyPath) => {
      if (!currentValues[locale][keyPath]) {
        currentValues[locale][keyPath] = getInitialUuidValue(fieldConfig);
      }
    });
  });
};

/**
 * Create the state of the duplicate draft from the original draft, along with the value proxies.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Original draft, which is discarded.
 * @param {LocaleContentMap} args.currentValues Reset values of the duplicate.
 * @param {EntryDraft['files']} args.files Files of the duplicate.
 * @param {LocaleContentMap} [args.defaultValues] Values of the default value providers for the
 * duplicate.
 * @returns {EntryDraft} New draft.
 */
export const createDuplicateDraftState = ({ draft, currentValues, files, defaultValues }) => {
  const { collection, collectionFile, currentPath } = draft;

  const duplicatePath =
    currentPath !== undefined && getSharedEntryFileName(collection)
      ? getDuplicateParentPath({ collection, dirPath: currentPath })
      : currentPath;

  // The original draft is discarded, so the rest of its state can be carried over as is
  /** @type {EntryDraft} */
  const newDraft = createState(
    {
      ...draft,
      ...(defaultValues ? { defaultValues } : {}),
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      isNew: true,
      originalEntry: undefined,
      originalSlugs: {},
      currentSlugs: {},
      // The duplicate is filed alongside the original, not inside it. Where every entry owns a
      // folder, `currentPath` is the original’s own folder, so the copy has to start from its
      // parent and get folders of its own there
      originalPath: duplicatePath,
      currentPath: duplicatePath,
      // The folder has been worked out exactly, so none of it is taken to be added by the `path`
      // option again
      pathPicked: true,
      // The duplicate starts from its own values and locales, not the original’s, so that a revert
      // doesn’t bring back the original’s UUIDs, aliases or asset paths. The draft is new, so it
      // can still be saved without any change
      originalLocales: getSnapshot(draft.currentLocales),
      currentLocales: getSnapshot(draft.currentLocales),
      originalValues: structuredClone(currentValues),
      // The value proxies are created below, as they need a reference to the new draft
      currentValues: {},
      extraValues: {},
      heldValues: getSnapshot(draft.heldValues ?? {}),
      files,
      // Reset the validities
      validities: Object.fromEntries(Object.keys(draft.validities).map((locale) => [locale, {}])),
      slugEditor: getSlugEditorProp({ collection, collectionFile, originalSlugs: {} }),
      interacted: false,
      // The duplicate isn’t started from a template, not even the default one
      templateId:
        /** @type {InternalEntryCollection} */ (collection).default_template === undefined
          ? undefined
          : '',
    },
    STATIC_DRAFT_KEYS,
  );

  Object.entries(currentValues).forEach(([locale, valueMap]) => {
    newDraft.currentValues[locale] = createProxy({ draft: newDraft, locale, target: valueMap });
  });

  Object.entries(draft.extraValues).forEach(([locale, valueMap]) => {
    newDraft.extraValues[locale] = createValueMap(
      getSnapshot(valueMap),
      createHeldValueHooks(newDraft, locale),
    );
  });

  return newDraft;
};

/**
 * Run the default value providers again for a duplicate of the given draft, if any apply.
 * @param {EntryDraft} draft Original draft.
 * @param {AbortSignal} signal Signal passed to the providers.
 * @returns {Promise<LocaleContentMap | undefined>} Values of each locale.
 */
const getDuplicateDefaultValues = async (draft, signal) => {
  const { collection, collectionFile, fields, defaultLocale } = draft;
  const providerValues = await runDefaultValueProviders({ collection, collectionFile, signal });

  if (!providerValues) {
    return undefined;
  }

  return processDefaultValues({
    providerValues,
    fields,
    locales: (collectionFile ?? collection)._i18n.allLocales,
    defaultLocale,
    getFieldArgs: getDraftFieldArgs(draft),
  });
};

/**
 * Make the values and files of a duplicate from those of the given draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft of the original entry, or of one of its companion files.
 * @param {LocaleContentMap} [args.defaultValues] Values of the default value providers for the
 * duplicate.
 * @returns {Promise<{ currentValues: LocaleContentMap, files: EntryDraft['files'] }>} Values and
 * files of the duplicate.
 */
const getDuplicateContent = async ({ draft, defaultValues }) => {
  const { collection, fields } = draft;

  const {
    defaultLocale,
    canonicalSlug: { key: canonicalSlugKey },
  } = getDraftI18nConfig(draft);

  const getFieldArgs = getDraftFieldArgs(draft);
  const orderFieldKey = getOrderFieldKey(collection);
  const aliasesKey = getAliasesKey({ collection, fields });
  const slugKey = getSlugKey({ collection, isIndexFile: draft.isIndexFile });

  // Work on detached copies of the values: the duplicate gets value proxies of its own below, and
  // changing the original draft’s values here would needlessly run their revalidation
  /** @type {LocaleContentMap} */
  const currentValues = Object.fromEntries(
    Object.entries(draft.currentValues).map(([locale, valueMap]) => [
      locale,
      getSnapshot(valueMap),
    ]),
  );

  // An entry can lack the default locale, e.g. with the `multiple_folders` structure when only
  // another locale’s file is there. The first locale with values then stands in for it as the
  // source of the duplicated fields’ new values. A draft always has an enabled locale
  const sourceLocale = /** @type {InternalLocaleCode} */ (
    getEntryDisplayLocale(currentValues, defaultLocale)
  );

  /** @type {Map<InternalLocaleCode, Set<FieldKeyPath>>} */
  const duplicatedHiddenFieldMap = new Map();
  /** @type {Map<InternalLocaleCode, Map<FieldKeyPath, UuidField>>} */
  const clearedUuidFieldMap = new Map();

  Object.entries(currentValues).forEach(([locale, valueMap]) => {
    const { duplicatedHiddenKeyPaths, clearedUuidFields } = resetUniqueValues({
      getFieldArgs,
      locale,
      defaultLocale,
      sourceLocale,
      valueMap,
      canonicalSlugKey,
      slugKey,
      aliasesKey,
      orderFieldKey,
      providedValues: defaultValues?.[locale],
    });

    duplicatedHiddenFieldMap.set(locale, duplicatedHiddenKeyPaths);
    clearedUuidFieldMap.set(locale, clearedUuidFields);
  });

  propagateDuplicatedValues({
    currentValues,
    sourceLocale,
    getFieldArgs,
    duplicatedHiddenFieldMap,
    clearedUuidFieldMap,
  });

  // The original’s own assets have to be copied along with the entry, or the duplicate would
  // reference files that only exist next to the original
  // @see https://github.com/sveltia/sveltia-cms/issues/526
  const files = { ...draft.files, ...(await copyEntryRelativeAssets({ draft, currentValues })) };

  return { currentValues, files };
};

/**
 * Create the drafts of the companion files of a duplicate, which hold copies of the values of the
 * original’s. A file the original doesn’t have starts from its defaults, as its draft does.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft of the original entry.
 * @param {{ currentValues: LocaleContentMap, files: EntryDraft['files'] }[]} args.contents Values
 * and files of the duplicate of each companion file, in the order of the drafts.
 * @returns {CompanionFileDraft[] | undefined} Companion file drafts.
 */
const createDuplicateCompanionDrafts = ({ draft, contents }) =>
  draft.companionFiles?.map(({ name, label, draft: fileDraft }, index) => {
    const newDraft = createDuplicateDraftState({ draft: fileDraft, ...contents[index] });

    // The slug is that of the main file
    newDraft.slugEditor = Object.fromEntries(
      Object.keys(newDraft.slugEditor).map((locale) => [locale, false]),
    );

    return { name, label, draft: newDraft };
  });

/**
 * Duplicate the entry draft open in the editor, replacing it with the duplicate.
 * @param {EntryDraftState} entryDraft Entry draft state.
 * @param {object} [options] Options.
 * @param {AbortSignal} [options.signal] Signal aborted once the editor is closed. The draft is kept
 * then, so it doesn’t tell.
 * @returns {Promise<EntryDraft | undefined>} Duplicated draft, or `undefined` if the editor was
 * closed or given another draft while the default values were being provided or the original’s
 * assets copied.
 */
export const duplicateDraft = async (
  entryDraft,
  { signal = new AbortController().signal } = {},
) => {
  const draft = /** @type {EntryDraft} */ (entryDraft.current);
  const defaultValues = await getDuplicateDefaultValues(draft, signal);

  if (signal.aborted || entryDraft.current !== draft) {
    return undefined;
  }

  const content = await getDuplicateContent({ draft, defaultValues });

  // The default value providers are only run for the main file
  const companionContents = await Promise.all(
    (draft.companionFiles ?? []).map(({ draft: fileDraft }) =>
      getDuplicateContent({ draft: fileDraft }),
    ),
  );

  if (signal.aborted || entryDraft.current !== draft) {
    return undefined;
  }

  const newDraft = createDuplicateDraftState({ draft, ...content, defaultValues });
  const companionFiles = createDuplicateCompanionDrafts({ draft, contents: companionContents });

  if (companionFiles) {
    newDraft.companionFiles = companionFiles;
    newDraft.companionFiles.forEach(({ draft: fileDraft }) => setHostDraft(fileDraft, newDraft));
    sharePendingEntries(newDraft);
  }

  entryDraft.current = newDraft;
  showDuplicateToast.current = true;

  return newDraft;
};
