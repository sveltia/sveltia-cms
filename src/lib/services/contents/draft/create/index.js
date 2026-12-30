import { stripSlashes } from '@sveltia/utils/string';

import { cmsConfig } from '$lib/services/config';
import { getEntryFields } from '$lib/services/contents/collection/entries/field-holder';
import {
  getIndexFile,
  isCollectionIndexFile,
} from '$lib/services/contents/collection/entries/index-file';
import {
  getEntryDirPath,
  getMetaPathConfig,
  nestedFilterPath,
} from '$lib/services/contents/collection/nested';
import { getSlugOptions, hasLocalizedSlugs } from '$lib/services/contents/collection/slug';
import { revokeDraftFileURLs, STATIC_DRAFT_KEYS } from '$lib/services/contents/draft';
import { cancelRestoreCheck, restoreBackupIfNeeded } from '$lib/services/contents/draft/backup';
import { createCompanionFileDrafts } from '$lib/services/contents/draft/create/companion-files';
import { applyProviderValues } from '$lib/services/contents/draft/create/default-values';
import { normalizeContentMap } from '$lib/services/contents/draft/create/normalize';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import {
  applyEntryTemplate,
  getNewEntryTemplate,
} from '$lib/services/contents/draft/create/template';
import {
  fillDuplicatedHiddenValues,
  fillUuidValues,
} from '$lib/services/contents/draft/create/unique-values';
import { createValueMap } from '$lib/services/contents/draft/create/versioned-map.svelte';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { sharePendingEntries } from '$lib/services/contents/draft/file-drafts';
import { createHeldValueHooks } from '$lib/services/contents/draft/held-values';
import { latestDraft } from '$lib/services/contents/draft/state.svelte';
import { resetCustomFieldValidation } from '$lib/services/contents/draft/validate/custom-fields';
import { getSlugKey, getUrlSlug } from '$lib/services/contents/entry/slug-key';
import { createState, getSnapshot } from '$lib/services/utils/state.svelte';
import { isNonEmptyString } from '$lib/services/utils/string';
import { isPendingDeletion } from '$lib/services/workflow';

/**
 * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
 * @import {
 * EntryDraft,
 * FieldGroupSelectionMap,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalEntryCollection,
 * LocaleContentMap,
 * LocaleExpanderMap,
 * LocaleSlugMap,
 * } from '$lib/types/private';
 * @import { ProviderValues } from '$lib/services/contents/draft/create/default-value-providers';
 * @import { EditorOptions } from '$lib/types/public';
 */

/**
 * Get the `slugEditor` property for an entry draft.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection that the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @param {LocaleSlugMap} args.originalSlugs Original slugs for each locale.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file, whose name
 * is fixed.
 * @returns {Record<string, boolean | 'readonly'>} Whether to show the slug editor for each locale.
 * If the slug is editable on creation, the slug editor will be enabled for the default locale and
 * disabled (read-only) for other locales, which share its slug, or enabled for all locales if the
 * slug is localized. Otherwise, the slug editor will be disabled for all locales. Note that the
 * slug editor will only be shown for new entries in entry collections.
 * @see https://github.com/sveltia/sveltia-cms/issues/499
 * @see https://github.com/sveltia/sveltia-cms/issues/999
 */
export const getSlugEditorProp = ({
  collection,
  collectionFile,
  originalSlugs,
  isIndexFile = false,
}) => {
  const isEntryCollection = collection._type === 'entry';
  const { allLocales, defaultLocale } = (collectionFile ?? collection)._i18n;

  // The slug editor is only relevant for entry collections
  if (!isEntryCollection || isIndexFile) {
    return Object.fromEntries(allLocales.map((locale) => [locale, false]));
  }

  const {
    editable: { create: slugEditorEnabled },
  } = getSlugOptions(collection);

  // Each locale has a slug of its own when the slug is localized, with the `i18n` slug option or
  // the `localize` flag in the template, e.g. `{{title | localize}}`
  const localized = hasLocalizedSlugs(collection);

  return Object.fromEntries(
    allLocales.map((locale) => {
      if (!slugEditorEnabled || originalSlugs._ || originalSlugs[locale]) {
        return [locale, false];
      }

      return [locale, locale === defaultLocale || localized || 'readonly'];
    }),
  );
};

/**
 * Get the locales whose slug is set when the slug editor of the given locale is filled in: the
 * locale itself and, for the default locale, the read-only locales that share its slug.
 * @param {object} args Arguments.
 * @param {Record<string, boolean | 'readonly'>} args.slugEditor Whether the slug editor is shown
 * for each locale. See {@link getSlugEditorProp}.
 * @param {string} args.locale Locale of the slug editor.
 * @param {string} args.defaultLocale Default locale.
 * @returns {string[]} Locales.
 */
export const getSlugTargetLocales = ({ slugEditor, locale, defaultLocale }) =>
  Object.entries(slugEditor)
    .filter(
      ([_locale, enabled]) =>
        _locale === locale || (locale === defaultLocale && enabled === 'readonly'),
    )
    .map(([_locale]) => _locale);

/**
 * Get the slugs a new entry starts with, when a slug is given through the `_slug` URL parameter.
 * The slug is only accepted where the user could type it in: the default locale’s slug editor, and
 * the read-only locales that share its slug. Otherwise it’s ignored, so a link can’t set a slug the
 * collection doesn’t let users edit.
 * @param {object} args Arguments.
 * @param {Record<string, boolean | 'readonly'>} args.slugEditor Whether the slug editor is shown
 * for each locale. See {@link getSlugEditorProp}.
 * @param {string} args.defaultLocale Default locale.
 * @param {string} [args.initialSlug] Slug given through the URL parameter.
 * @returns {LocaleSlugMap} Slugs.
 * @see https://github.com/sveltia/sveltia-cms/discussions/938
 */
export const getInitialSlugs = ({ slugEditor, defaultLocale, initialSlug }) => {
  if (!initialSlug?.trim() || slugEditor[defaultLocale] !== true) {
    return {};
  }

  return Object.fromEntries(
    getSlugTargetLocales({ slugEditor, locale: defaultLocale, defaultLocale }).map((locale) => [
      locale,
      initialSlug,
    ]),
  );
};

/**
 * Get the `originalPath` property for an entry draft, which is the folder an entry is stored in,
 * relative to the collection folder. It’s only used when the `meta.path` option is enabled, which
 * lets the user move an entry by editing the path in the editor.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection that the entry belongs to.
 * @param {any} args.originalEntry Entry to be edited, or a partial {@link Entry} object.
 * @param {string} [args.initialPath] Folder for a new entry, passed through the `path` URL
 * parameter. Defaults to the folder the user is currently browsing.
 * @returns {string | undefined} Folder path, or `undefined` if the path editor is disabled.
 */
export const getOriginalPath = ({ collection, originalEntry, initialPath }) => {
  if (!getMetaPathConfig(collection)) {
    return undefined;
  }

  const { subPath } = originalEntry;

  if (typeof subPath === 'string') {
    return getEntryDirPath(subPath);
  }

  return stripSlashes(initialPath ?? nestedFilterPath.current);
};

/**
 * Build an entry draft object. This only assembles the values; it’s {@link createDraft} that opens
 * the draft in the editor. A draft can also be built on its own to check an entry that isn’t being
 * edited, in which case the application state is left untouched.
 *
 * The draft is a deeply reactive `$state` object, so the editor components can read and mutate it
 * directly, and each of them is only updated when a value it actually reads changes.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection that the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @param {any} [args.originalEntry] Entry to be edited, or a partial {@link Entry} object.
 * @param {Record<string, string>} [args.dynamicValues] Dynamic default values for a new entry
 * passed through URL parameters.
 * @param {LocaleContentMap} [args.extraValues] Key is a locale code, value is a flattened object
 * containing field values in rich text editor components. Can be set when resetting an entry draft.
 * @param {LocaleExpanderMap} [args.expanderStates] Expander UI state. Can be set when resetting an
 * entry draft.
 * @param {FieldGroupSelectionMap} [args.fieldGroupSelections] Field groups selected in objects,
 * list items and components. Can be set when resetting an entry draft.
 * @param {string} [args.initialPath] Folder for a new entry in a collection with the `meta.path`
 * option enabled, passed through the `path` URL parameter.
 * @param {string} [args.initialSlug] Slug for a new entry, passed through the `_slug` URL
 * parameter. See {@link getInitialSlugs}.
 * @param {string} [args.templateId] ID of the template a new entry starts with, passed through the
 * `_template` URL parameter. An empty string means none. Default: the collection’s
 * `default_template`.
 * @param {boolean} [args.isIndexFile] Whether to edit the collection’s index file.
 * @param {boolean} [args.prefilled] Whether the entry was opened with values given in the URL.
 * This is carried over when the draft is made again, e.g. once the entry is saved. Default: whether
 * there are any `dynamicValues` for a new entry.
 * @param {string} [args.newDraftId] ID for the draft of a new entry. Given when the user comes back
 * to a draft started earlier, as its backup is stored under the ID.
 * @param {ProviderValues} [args.providerValues] Values returned by the default value providers for
 * a new entry. See `runDefaultValueProviders()`.
 * @returns {EntryDraft} Entry draft.
 */
export const buildDraft = ({
  collection,
  collectionFile,
  originalEntry = {},
  dynamicValues,
  extraValues,
  expanderStates,
  fieldGroupSelections,
  initialPath,
  initialSlug,
  templateId,
  isIndexFile = isCollectionIndexFile(collection, originalEntry),
  prefilled = originalEntry.id === undefined && Object.keys(dynamicValues ?? {}).length > 0,
  newDraftId = crypto.randomUUID(),
  providerValues,
}) => {
  const collectionName = collection.name;
  const fileName = collectionFile?.name;
  const { id, locales } = originalEntry;
  const isNew = id === undefined;
  const { _i18n } = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);
  const indexFile = isIndexFile ? getIndexFile(collection) : undefined;
  const fields = getEntryFields({ collection, collectionFile, isIndexFile });

  /**
   * Get an editor option from the most specific configuration that sets it: the index file, the
   * collection file, the collection, or else the whole site.
   * @param {keyof EditorOptions} key Option name.
   * @returns {any} Value, or `undefined` if it isn’t set anywhere.
   */
  const findEditorOption = (key) =>
    indexFile?.editor?.[key] ??
    collectionFile?.editor?.[key] ??
    collection.editor?.[key] ??
    cmsConfig.current?.editor?.[key];

  /**
   * Get an editor option that’s turned on unless configured otherwise.
   * @param {keyof EditorOptions} key Option name.
   * @returns {any} Value. Default: `true`.
   */
  const getEditorOption = (key) => findEditorOption(key) ?? true;
  const canPreview = getEditorOption('preview');

  // The page is found with the `preview_path` option, so there is nothing to show without it
  const canLivePreview =
    findEditorOption('live_preview') === true &&
    !!(collectionFile ?? /** @type {InternalEntryCollection} */ (collection)).preview_path;

  const canShowSecondPane = getEditorOption('second_pane');
  const canUseAssistant = getEditorOption('assistant') !== false;

  // The most specific `editor.assistant` object that sets `web_search` wins
  const canSearchWeb =
    [indexFile, collectionFile, collection, cmsConfig.current]
      .map((config) => /** @type {any} */ (config?.editor?.assistant)?.web_search)
      .find((value) => typeof value === 'boolean') ?? true;

  // `getEditorOption()` gives `true` when the option isn’t set anywhere
  const previewSizesOption = getEditorOption('preview_sizes');
  const previewSizes = Array.isArray(previewSizesOption) ? previewSizesOption : undefined;

  const assistantInstructions = [cmsConfig.current, collection, collectionFile, indexFile]
    .map((config) => /** @type {any} */ (config?.editor?.assistant)?.instructions)
    .filter(isNonEmptyString);

  const {
    allLocales,
    initialLocales,
    defaultLocale,
    // `canonicalSlug.key` is always set by config normalization (defaults to 'translationKey')
    canonicalSlug: { key: canonicalSlugKey },
  } = _i18n;

  const enabledLocales = isNew
    ? initialLocales
    : allLocales.filter((locale) => !!locales?.[locale]?.content);

  const originalLocales = Object.fromEntries(
    allLocales.map((locale) => [locale, enabledLocales.includes(locale)]),
  );

  const originalPath = getOriginalPath({ collection, originalEntry, initialPath });
  const slugKey = getSlugKey({ collection, isIndexFile });

  /**
   * Get the original slug of each locale with the `slug_field` option: the file name in the default
   * locale, which names every file, and the slug in the URL in the others. A locale without a file
   * has none yet.
   * @returns {LocaleSlugMap} Slugs.
   */
  const getFieldSlugs = () =>
    Object.fromEntries(
      allLocales.map((locale) => {
        const { slug, content } = locales?.[locale] ?? {};

        return [
          locale,
          locale === defaultLocale
            ? (slug ?? originalEntry.slug)
            : getUrlSlug({ content, slugKey, slug }),
        ];
      }),
    );

  // An entry can lack the default locale, as with Editorial Workflow when a pull request only
  // touches another locale, or when a localized file has lost the link to its counterparts. The
  // entry’s own slug, which another locale stands in for, then applies to every locale
  // @see https://github.com/sveltia/sveltia-cms/issues/984
  const originalSlugs = isNew
    ? {}
    : slugKey
      ? getFieldSlugs()
      : canonicalSlugKey in (locales?.[defaultLocale]?.content ?? {})
        ? Object.fromEntries(allLocales.map((locale) => [locale, locales?.[locale]?.slug]))
        : { _: locales?.[defaultLocale]?.slug ?? originalEntry.slug };

  /** @type {LocaleContentMap} */
  const originalValues = Object.fromEntries(
    enabledLocales.map((locale) =>
      isNew
        ? [locale, getDefaultValues({ fields, locale, defaultLocale, dynamicValues })]
        : [locale, structuredClone(locales?.[locale]?.content)],
    ),
  );

  /** @type {LocaleContentMap | undefined} */
  let defaultValues;

  if (isNew) {
    const fillArgs = {
      contentMap: originalValues,
      defaultLocale,
      getFieldArgs: { collectionName, fileName, isIndexFile },
    };

    const template = getNewEntryTemplate({ collection, templateId, isIndexFile });

    const templateValues = template
      ? applyEntryTemplate({ ...fillArgs, template, fields, dynamicValues })
      : undefined;

    if (providerValues) {
      defaultValues = applyProviderValues({
        ...fillArgs,
        providerValues,
        fields,
        locales: allLocales,
        templateValues,
        dynamicValues,
      });
    }

    // Give every UUID field its value up front rather than when its editor is rendered, which may
    // never happen in a long form or in a locale the user doesn’t open
    fillUuidValues(fillArgs);
    // A Hidden field isn’t rendered at all, while its default value may be generated as well
    fillDuplicatedHiddenValues(fillArgs);
  } else {
    // Existing entries can predate the current field configuration: a field added since, or an
    // optional field left empty and later made required, is simply absent from the file. Fill those
    // in so the editor shows their default values and the validator sees them
    normalizeContentMap({ fields, contentMap: originalValues, defaultLocale });
  }

  const slugEditor = getSlugEditorProp({ collection, collectionFile, originalSlugs, isIndexFile });

  /** @type {EntryDraft} */
  const draft = createState(
    {
      id: isNew ? newDraftId : id,
      createdAt: Date.now(),
      isNew,
      isIndexFile,
      canPreview,
      canLivePreview,
      canShowSecondPane,
      canUseAssistant,
      canSearchWeb,
      previewSizes,
      assistantInstructions,
      collectionName,
      collection,
      fileName,
      collectionFile,
      fields,
      originalEntry: isNew ? undefined : originalEntry,
      defaultLocale,
      originalLocales,
      currentLocales: structuredClone(originalLocales),
      originalSlugs,
      currentSlugs: {
        ...structuredClone(originalSlugs),
        ...getInitialSlugs({ slugEditor, defaultLocale, initialSlug }),
      },
      originalPath,
      currentPath: originalPath,
      originalValues,
      // The value proxies are created below, as they need a reference to the reactive draft
      currentValues: {},
      files: {},
      extraValues: {},
      heldValues: {},
      validities: Object.fromEntries(allLocales.map((locale) => [locale, {}])),
      validationMessages: Object.fromEntries(allLocales.map((locale) => [locale, {}])),
      // Any locale-agnostic view states will be put under the `_` key
      expanderStates: expanderStates ?? { _: {} },
      fieldGroupSelections: fieldGroupSelections ?? {},
      slugEditor,
      interacted: false,
      pendingEntries: [],
      assetMetadata: {},
      prefilled,
      // Kept so the same template is used when the draft is opened again from its backup
      ...(isNew && templateId !== undefined ? { templateId } : {}),
      // Kept for enabling a locale and restoring a default value
      ...(defaultValues ? { defaultValues } : {}),
    },
    STATIC_DRAFT_KEYS,
  );

  // Versioned like `currentValues`, so the component editors can share a value map snapshot rather
  // than each taking its own on every change
  allLocales.forEach((locale) => {
    draft.extraValues[locale] = createValueMap(
      extraValues?.[locale] ? getSnapshot(extraValues[locale]) : {},
      createHeldValueHooks(draft, locale),
    );
  });

  enabledLocales.forEach((locale) => {
    draft.currentValues[locale] = createProxy({
      draft,
      locale,
      target: structuredClone(originalValues[locale]),
    });
  });

  return draft;
};

/**
 * Create an entry draft and open it in the editor.
 * @param {object} args Arguments. See {@link buildDraft} for the rest.
 * @param {EntryDraftState} args.entryDraft Entry draft state of the editor to open the draft in.
 * Any draft currently held there is replaced.
 * @param {InternalCollection} args.collection Collection that the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @param {any} [args.originalEntry] Entry to be edited, or a partial {@link Entry} object.
 * @param {Record<string, string>} [args.dynamicValues] Dynamic default values for a new entry
 * passed through URL parameters.
 * @param {LocaleContentMap} [args.extraValues] Key is a locale code, value is a flattened object
 * containing field values in rich text editor components. Can be set when resetting an entry draft.
 * @param {LocaleExpanderMap} [args.expanderStates] Expander UI state. Can be set when resetting an
 * entry draft.
 * @param {FieldGroupSelectionMap} [args.fieldGroupSelections] See {@link buildDraft}.
 * @param {string} [args.initialPath] Folder for a new entry in a collection with the `meta.path`
 * option enabled, passed through the `path` URL parameter.
 * @param {string} [args.initialSlug] Slug for a new entry, passed through the `_slug` URL
 * parameter.
 * @param {string} [args.templateId] ID of the template for a new entry. See {@link buildDraft}.
 * @param {boolean} [args.isIndexFile] Whether to edit the collection’s index file.
 * @param {boolean} [args.prefilled] Whether the entry was opened with values given in the URL. See
 * {@link buildDraft}.
 * @param {string} [args.newDraftId] ID for the draft of a new entry. See {@link buildDraft}.
 * @param {ProviderValues} [args.providerValues] See {@link buildDraft}.
 * @param {boolean} [args.restoreConfirmed] Whether to restore the backup of the draft, if any,
 * without asking, because the user has opened it from a list of drafts.
 * @param {EntryDraft} [args.previousDraft] Draft of the same entry being replaced, whose view state
 * the companion file drafts take over.
 * @returns {EntryDraft} Created draft.
 */
export const createDraft = ({ entryDraft, restoreConfirmed, previousDraft, ...args }) => {
  const { originalEntry = {} } = args;

  // Custom field validation state is keyed by locale and key path only, so discard it to prevent
  // verdicts from a previous draft leaking into this one
  resetCustomFieldValidation();
  // The outgoing draft’s unsaved files are about to become unreachable; release what they hold
  revokeDraftFileURLs(entryDraft.current);

  const draft = buildDraft(args);

  const companionFiles = createCompanionFileDrafts({
    draft,
    buildDraft,
    previous: previousDraft,
    keepExtraValues: !!args.extraValues,
  });

  if (companionFiles) {
    draft.companionFiles = companionFiles;
    draft.activeFile = previousDraft?.activeFile ?? '';
    sharePendingEntries(draft);
  }

  entryDraft.current = draft;
  latestDraft.current = draft;

  // An entry awaiting deletion is read-only, so a cached draft would be neither restorable nor
  // useful
  if (!isPendingDeletion(originalEntry)) {
    restoreBackupIfNeeded({ draft, confirmed: restoreConfirmed });
  } else {
    // The previous draft’s backup isn’t this one’s to ask about
    cancelRestoreCheck();
  }

  return draft;
};

/**
 * Replace the draft in the editor with a new one made from the given version of its entry, e.g. the
 * one just saved, or the one someone else has changed. Always use this rather than
 * {@link createDraft} for an entry that’s already open, so nothing that belongs to the editor
 * rather than the entry is lost: which fields are expanded, and whether the content may have come
 * from the URL, in which case the preview has to be sanitized.
 * @param {object} args Arguments.
 * @param {EntryDraftState} args.entryDraft Entry draft state of the editor.
 * @param {EntryDraft} args.draft Draft to be replaced.
 * @param {any} args.originalEntry Entry to make the new draft from.
 * @param {LocaleContentMap} [args.extraValues] Values in rich text editor components to keep, if
 * the content is the same as in the current draft.
 * @returns {EntryDraft} Created draft.
 */
export const recreateDraft = ({ entryDraft, draft, originalEntry, extraValues }) => {
  const { collection, collectionFile, expanderStates, fieldGroupSelections, prefilled } = draft;

  return createDraft({
    entryDraft,
    collection,
    collectionFile,
    originalEntry,
    extraValues,
    expanderStates,
    fieldGroupSelections,
    prefilled,
    previousDraft: draft,
  });
};
