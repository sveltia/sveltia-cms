import { getBlobRegex } from '@sveltia/utils/file';
import { toRaw } from '@sveltia/utils/object';

import { callEventHooks } from '$lib/services/api/events';
import { globalAssetFolder } from '$lib/services/assets/folders';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { hasNestedEntries } from '$lib/services/contents/collection/nested';
import { isArrayFileCollection } from '$lib/services/contents/collection/predicates';
import { filterRealValues } from '$lib/services/contents/draft';
import { getVisibleValues, getVisibleValueSnapshot } from '$lib/services/contents/draft/conditions';
import { rewriteEntryAssetReferences } from '$lib/services/contents/draft/save/asset-references';
import { replaceBlobURL } from '$lib/services/contents/draft/save/assets';
import { createEntryPath } from '$lib/services/contents/draft/save/entry-path';
import {
  buildEntryFileChanges,
  resolveCacheDB,
} from '$lib/services/contents/draft/save/file-changes';
import {
  updateImagesInSavingEntry,
  updateReplacedImages,
} from '$lib/services/contents/draft/save/image-properties';
import { getCanonicalSlug, getFillSlugOptions } from '$lib/services/contents/draft/slugs';
import { getDraftFieldArgs, getField } from '$lib/services/contents/entry/fields';
import { getParentKeyPath } from '$lib/services/contents/entry/key-paths';
import { recordSitePaths } from '$lib/services/contents/entry/path-records';
import { getFileSubPath } from '$lib/services/contents/entry/paths';
import { refreshPermalinks } from '$lib/services/contents/entry/permalink';
import { getSlugKey, setUrlSlug } from '$lib/services/contents/entry/slug-key';
import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { resolveFileConfig } from '$lib/services/contents/file/config';
import { getSlug } from '$lib/services/contents/file/process';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { isDuplicatedField } from '$lib/services/contents/i18n/shared-values';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * Entry,
 * EntryDraft,
 * EntrySlugVariants,
 * FileChange,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * LocalizedEntryMap,
 * PendingEntry,
 * } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 * @import { EntryAssetMovePlan } from '$lib/services/contents/draft/save/asset-move';
 * @import { ImageReplacement } from '$lib/services/assets/data/image-references';
 * @import { EntryFilePlan } from '$lib/services/contents/draft/save/file-changes';
 */

/**
 * Get the canonical slug for an entry in a collection with nested entries, where an entry is
 * identified by its path within the collection folder rather than by a bare slug. Linking the
 * localized files by the slug alone would take two entries with the same slug in different folders
 * for one entry once they’re read back from the repository, so it’s the default locale’s sub path
 * that links them.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {EntrySlugVariants} args.slugs Entry slugs.
 * @returns {string | undefined} Canonical slug, or `undefined` if the collection is not nested or
 * the slugs aren’t localized, in which case the regular canonical slug applies.
 * @see https://github.com/sveltia/sveltia-cms/issues/962
 */
const getNestedCanonicalSlug = ({ draft, slugs: { defaultLocaleSlug, localizedSlugs } }) => {
  const { collection, defaultLocale } = draft;

  if (!localizedSlugs || !hasNestedEntries(collection)) {
    return undefined;
  }

  const path = createEntryPath({ draft, locale: defaultLocale, slug: defaultLocaleSlug });

  const subPath = getFileSubPath({
    collection: /** @type {InternalEntryCollection} */ (collection),
    path,
    fallback: defaultLocaleSlug,
  });

  return getCanonicalSlug({
    draft,
    defaultLocaleSlug: subPath,
    localizedSlugs,
    fillSlugOptions: getFillSlugOptions({ draft }),
  });
};

/**
 * Arguments shared by the normalization of an entry’s content in every locale.
 * @typedef {object} NormalizeContentArgs
 * @property {EntryDraft} draft Entry draft.
 * @property {EntryDraft['files']} files Files attached to the draft, keyed by blob URL.
 * @property {string} defaultLocaleSlug Default locale’s entry slug.
 * @property {FileChange[]} changes File changeset, which saved assets are added to.
 * @property {Asset[]} savingAssets List of assets to be saved.
 * @property {GetFieldArgs} getFieldArgs Arguments to get a field configuration.
 * @property {boolean} encodingEnabled Whether the file path encoding is enabled.
 * @property {AssetFolderInfo | undefined} globalAssetFolder Global asset folder, which a file is
 * saved to unless it’s associated with another folder. `undefined` without the global
 * `media_folder` option.
 * @property {boolean} dryRun Whether nothing is really being saved. See
 * {@link createSavingEntryData}.
 * @property {Asset[]} [reusedAssets] See {@link createSavingEntryData}.
 */

/**
 * Replace the blob URLs found in a field value with the paths of the assets they point to.
 * @param {NormalizeContentArgs & {
 * locale: InternalLocaleCode, slug: string, content: FlattenedEntryContent, keyPath: FieldKeyPath,
 * matches: RegExpExecArray[] }} args Arguments. `content` is modified in place, and `matches` are
 * the blob URLs found in the value.
 */
const replaceBlobURLs = async ({
  draft,
  files,
  defaultLocaleSlug,
  changes,
  savingAssets,
  getFieldArgs,
  encodingEnabled,
  globalAssetFolder: _globalAssetFolder,
  dryRun,
  reusedAssets,
  locale,
  slug,
  content,
  keyPath,
  matches,
}) => {
  const fieldArgs = { ...getFieldArgs, valueMap: content, keyPath };
  const field = getField(fieldArgs);
  const { defaultLocale } = getDraftI18nConfig(draft);

  // A file in a field holding the same value in every locale, i.e. a `duplicate` or `sync` field,
  // is stored once, in the default locale’s folder, rather than in each locale’s folder with the
  // `multiple_folders` or `multiple_root_folders` i18n structure. Every locale refers to it by the
  // same path. A file in a translatable field still goes to the folder of its own locale
  // @see https://sveltiacms.app/docs/media/internal/folders#multilingual-entries
  const isMirrored =
    locale !== defaultLocale &&
    !!field &&
    isDuplicatedField({ fieldConfig: field, getFieldArgs: fieldArgs });

  const replaceBlobArgs = {
    draft,
    defaultLocaleSlug,
    changes,
    savingAssets,
    // The default locale’s slug is used when the slug is omitted
    locale: isMirrored ? defaultLocale : locale,
    slug: isMirrored ? undefined : slug,
    keyPath,
    content,
    dryRun,
    reusedAssets,
    // Enable encoding for markdown fields to support embedded images
    encodingEnabled: RICH_TEXT_FIELD_TYPES.includes(field?.widget ?? '') || encodingEnabled,
  };

  // Replace blob URLs in File/Image fields with asset paths
  await Promise.all(
    matches.map(async ([blobURL]) => {
      const {
        file,
        folder = _globalAssetFolder,
        replace,
        subfolderPath,
        nameTemplate,
        metadata,
      } = files[blobURL] ?? {};

      // A blob URL only lives as long as the page, so one without the file it was made for, e.g.
      // left by a backup whose file couldn’t be stored, would be saved as a broken link
      if (!file) {
        throw new Error(
          `The file referenced in the "${field?.label ?? keyPath}" field is no longer available. ` +
            'Select the file again.',
        );
      }

      // A file can only be cached without a folder, and there is no global folder either, when
      // only a cloud media library is configured. The file has nowhere to go in the repository
      if (!folder) {
        throw new Error(`There is no asset folder to save the file "${file.name}" to`);
      }

      await replaceBlobURL({
        ...replaceBlobArgs,
        file,
        folder,
        replace,
        subfolderPath,
        nameTemplate,
        metadata,
        blobURL,
      });
    }),
  );
};

/**
 * Field types whose leading whitespace is part of the value: indentation in a Text field, or an
 * indented code block at the start of Markdown. Their values only lose trailing whitespace.
 */
const MULTILINE_FIELD_TYPES = ['text', ...RICH_TEXT_FIELD_TYPES];

/**
 * Remove the whitespace from a string value that the field it belongs to doesn’t need. A Code
 * field value is kept as is, as any whitespace can be significant in code, e.g. the indentation of
 * the first line in YAML or Python and the final newline. A Text, Markdown or rich text field value
 * keeps its leading whitespace. Any other value, including one that no field configuration
 * describes, is trimmed on both ends.
 * @param {object} args Arguments.
 * @param {GetFieldArgs} args.getFieldArgs Arguments to get a field configuration.
 * @param {FlattenedEntryContent} args.content Entry content.
 * @param {FieldKeyPath} args.keyPath Key path of the value.
 * @param {string} args.value Value.
 * @returns {string} Trimmed value.
 */
const trimValue = ({ getFieldArgs, content, keyPath, value }) => {
  const fieldArgs = { ...getFieldArgs, valueMap: content };
  const field = getField({ ...fieldArgs, keyPath });
  // A Code field that saves the language too stores the code below its own key path, e.g.
  // `code.code`, which no field configuration describes
  const parentKeyPath = getParentKeyPath(keyPath);

  const fieldType = field
    ? (field.widget ?? 'string')
    : parentKeyPath && getField({ ...fieldArgs, keyPath: parentKeyPath })?.widget;

  if (fieldType === 'code') {
    return value;
  }

  if (MULTILINE_FIELD_TYPES.includes(String(fieldType))) {
    return value.trimEnd();
  }

  return value.trim();
};

/**
 * Normalize a field value for saving: remove an undefined value, trim a string as the field needs
 * with {@link trimValue}, and replace the blob URLs in it with asset paths.
 * @param {NormalizeContentArgs & {
 * locale: InternalLocaleCode, slug: string, content: FlattenedEntryContent, keyPath: FieldKeyPath,
 * value: any }} args Arguments. `content` is modified in place.
 */
const normalizeFieldValue = async ({ keyPath, value, ...args }) => {
  const { content } = args;

  if (value === undefined) {
    delete content[keyPath];

    return;
  }

  if (typeof value !== 'string') {
    return;
  }

  content[keyPath] = trimValue({ getFieldArgs: args.getFieldArgs, content, keyPath, value });

  const matches = [...value.matchAll(getBlobRegex('g'))];

  if (!matches.length) {
    return;
  }

  await replaceBlobURLs({ ...args, keyPath, matches });
};

/**
 * Normalize an entry’s content in a locale for saving: add the canonical slug, then normalize each
 * field value.
 * @param {NormalizeContentArgs & {
 * locale: InternalLocaleCode, slug: string, content: FlattenedEntryContent,
 * canonicalSlug: string | undefined, canonicalSlugKey: string }} args Arguments. `content` is
 * modified in place.
 */
const normalizeLocaleContent = async ({ canonicalSlug, canonicalSlugKey, ...args }) => {
  const { content } = args;

  // Add the canonical slug only when it’s defined; if it’s undefined (e.g. the slug template
  // has no `| localize` filter), skip the assignment to avoid wiping a user-defined field
  // that happens to share the same key (e.g. `translationKey`).
  if (canonicalSlug !== undefined) {
    content[canonicalSlugKey] = canonicalSlug;
  }

  // Normalize data
  await Promise.all(
    Object.entries(content).map(([keyPath, value]) =>
      normalizeFieldValue({ ...args, keyPath, value }),
    ),
  );
};

/**
 * Create base saving entry data.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {EntrySlugVariants} args.slugs Entry slugs.
 * @param {boolean} [args.dryRun] See {@link createSavingEntryData}.
 * @param {Asset[]} [args.reusedAssets] See {@link createSavingEntryData}.
 * @param {Asset[]} [args.priorSavingAssets] See {@link createSavingEntryData}.
 * @returns {Promise<{ localizedEntryMap: LocalizedEntryMap, changes: FileChange[], savingAssets:
 * Asset[] }>} Localized entry map, file changeset and asset list.
 */
export const createBaseSavingEntryData = async ({
  draft,
  slugs,
  dryRun = false,
  reusedAssets,
  priorSavingAssets = [],
}) => {
  const { defaultLocaleSlug, localizedSlugs } = slugs;
  const _globalAssetFolder = globalAssetFolder.current;
  const { collection, collectionFile, currentLocales, currentValues, files } = draft;

  const {
    _i18n: {
      canonicalSlug: { key: canonicalSlugKey },
    },
  } = collectionFile ?? collection;

  /** @type {FileChange[]} */
  const changes = [];
  // Starts with the files already being saved along, so an identical file isn’t saved twice, and
  // another one doesn’t take the same name
  /** @type {Asset[]} */
  const savingAssets = [...priorSavingAssets];
  const { encode_file_path: encodingEnabled = false } = cmsConfig.current?.output ?? {};
  const getFieldArgs = getDraftFieldArgs(draft, { keyPath: '', valueMap: {} });
  const canonicalSlug = getNestedCanonicalSlug({ draft, slugs }) ?? slugs.canonicalSlug;
  const slugKey = getSlugKey({ collection, isIndexFile: draft.isIndexFile });

  // With the `slug_field` option, the localized files are linked by their shared name, so a
  // canonical slug written before is removed. A field with the same name is the user’s
  // Without a default locale file in the save, the key is all that links the files to it
  const staleKey =
    slugKey &&
    currentLocales[draft.defaultLocale] &&
    !draft.fields.some(({ name }) => name === canonicalSlugKey)
      ? canonicalSlugKey
      : undefined;

  /** @type {NormalizeContentArgs} */
  const normalizeArgs = {
    draft,
    files,
    defaultLocaleSlug,
    changes,
    savingAssets,
    getFieldArgs,
    encodingEnabled,
    globalAssetFolder: _globalAssetFolder,
    dryRun,
    reusedAssets,
  };

  const localizedEntryMap = Object.fromEntries(
    await Promise.all(
      Object.entries(currentValues).map(async ([locale, valueMap]) => {
        // Normalize a copy, so the draft keeps its blob URLs until the save has gone through. If
        // the commit fails, a retry then saves the files again, rather than committing the entry
        // with paths to files that never reached the repository
        // @see https://github.com/sveltia/sveltia-cms/issues/1012
        // The internal properties the editor adds to list items, like `__sc_item_id`, are left out:
        // they’re not part of the content, and would otherwise reach the event hooks and the stores
        // Values of fields hidden by their `condition` option aren’t saved, though the draft keeps
        // them. They’re dropped before the files in them would be saved
        const content = getVisibleValues(draft, locale, filterRealValues(valueMap));
        const localizedSlug = localizedSlugs?.[locale];
        const slug = localizedSlug ?? defaultLocaleSlug;
        const path = createEntryPath({ draft, locale, slug });

        if (!currentLocales[locale]) {
          return [locale, { path }];
        }

        if (staleKey) {
          delete content[staleKey];
        }

        // The default locale’s property, if any, is left as it is
        if (slugKey && locale !== draft.defaultLocale) {
          const urlSlug = slugs.urlSlugs?.[locale];

          setUrlSlug({ content, slugKey, urlSlug, fileSlug: defaultLocaleSlug });
        }

        await normalizeLocaleContent({
          ...normalizeArgs,
          locale,
          slug,
          content,
          canonicalSlug,
          canonicalSlugKey,
        });

        return [locale, { slug, path, content: toRaw(content) }];
      }),
    ),
  );

  return { localizedEntryMap, changes, savingAssets: savingAssets.slice(priorSavingAssets.length) };
};

/**
 * Remove the locales turned off in the draft from the saving entry, once the file changes have been
 * worked out. Such a locale only carries the path of its file, so the change plan can delete the
 * file, but the entry saved to the stores has no file in that locale anymore — or never had one, if
 * the locale was turned on and off again before the first save. Left in, the path would count as
 * one of the entry’s files: deleting the entry later in the same session would delete a file that
 * no longer exists, which the Git services refuse, and the entry would look changed when compared
 * with the same entry read back from the repository.
 * @param {Entry} entry Saving entry.
 * @returns {Entry} Entry with the locales that have content only.
 */
export const removeDisabledLocales = (entry) => ({
  ...entry,
  locales: Object.fromEntries(
    Object.entries(entry.locales).filter(([, { content }]) => content !== undefined),
  ),
});

/**
 * Get the item that a change to an entry applies to, if the entry is stored in a file with the
 * other entries of an entry collection. The item is identified by its position, and by the content
 * the user has seen, so that the change doesn’t apply to another item if the array has changed.
 * The content is taken from the entry in the store, as the given entry can be a copy with the
 * change already made to it, e.g. a reference to a renamed asset or entry. Without one, the given
 * entry stands in, which the item then has to match.
 * @param {Entry | undefined} entry Existing entry. `undefined` for a new entry, which is added to
 * the end of the array.
 * @returns {Pick<FileChange, 'arrayItem'>} Properties to add to the change.
 */
export const getArrayItemTarget = (entry) => {
  if (entry?.arrayIndex === undefined) {
    return {};
  }

  const { locales } = allEntries.current.find(({ id }) => id === entry.id) ?? entry;

  return { arrayItem: { index: entry.arrayIndex, locales } };
};

/**
 * Plan the file change for the entry draft, specifically for a single-file entry.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Entry} args.savingEntry Entry to be saved.
 * @param {boolean} [args.recreate] Whether to write the entry anew, because someone else has
 * deleted it since the draft was opened. See {@link createSavingEntryData}.
 * @returns {EntryFilePlan} Planned change.
 */
export const planSingleFileChange = ({ draft, savingEntry, recreate = false }) => {
  const { collection, originalEntry, collectionFile } = draft;
  const isNew = draft.isNew || recreate;

  const {
    _i18n: { defaultLocale },
  } = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  const { slug, path } = savingEntry.locales[defaultLocale];
  const previousPath = isNew ? undefined : originalEntry?.locales[defaultLocale]?.path;
  // Comparing the paths rather than the slugs also catches an entry moved with the path editor,
  // which leaves the slug alone
  const renamed = !isNew && !!previousPath && previousPath !== path;

  return {
    action: isNew ? 'create' : renamed ? 'move' : 'update',
    slug,
    path,
    previousPath: renamed ? previousPath : undefined,
    currentPath: previousPath,
    ...(isArrayFileCollection(collection) && !isNew ? getArrayItemTarget(originalEntry) : {}),
  };
};

/**
 * Plan the file change for the entry draft, specifically for a multi-file entry.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Entry} args.savingEntry Entry to be saved.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {boolean} [args.recreate] Whether to write the entry anew, because someone else has
 * deleted it since the draft was opened. See {@link createSavingEntryData}.
 * @returns {EntryFilePlan | undefined} Planned change, or `undefined` if there’s no file to save
 * or delete for the locale.
 */
export const planMultiFileChange = ({ draft, savingEntry, locale, recreate = false }) => {
  const { originalLocales, currentLocales, originalEntry } = draft;
  const isNew = draft.isNew || recreate;
  const { slug, path } = savingEntry.locales[locale] ?? {};
  const previousPath = isNew ? undefined : originalEntry?.locales[locale]?.path;

  if (currentLocales[locale]) {
    const renamed = !isNew && !!originalLocales[locale] && !!previousPath && previousPath !== path;

    return {
      action: isNew || !originalLocales[locale] ? 'create' : renamed ? 'move' : 'update',
      slug,
      path,
      previousPath: renamed ? previousPath : undefined,
      currentPath: previousPath,
    };
  }

  if (!isNew && originalLocales[locale]) {
    // Delete the file where it is now. The path built for the disabled locale follows the new slug
    // and folder, so it points elsewhere once the entry is renamed or moved in the same save
    return {
      action: 'delete',
      slug: originalEntry?.locales[locale]?.slug ?? slug,
      path: /** @type {string} */ (previousPath),
      currentPath: previousPath,
    };
  }

  return undefined;
};

/**
 * Call the event hooks that can update an entry before its file changes are built: `preSave`, and
 * then `prePublish` if the commit publishes the entry straight to the configured branch.
 * @param {object} args Arguments.
 * @param {boolean} args.directPublish Whether the commit publishes the entry, with no pull request.
 * @param {Entry} args.entry Entry, which the hooks may update.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file, if any.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file.
 * @param {boolean} [args.isNew] Whether the entry is being created rather than updated.
 * @throws {Error} When a hook throws, which stops the save.
 */
const callBeforeCommitHooks = async ({ directPublish, isIndexFile = false, ...args }) => {
  await callEventHooks({ type: 'preSave', ...args });

  if (directPublish) {
    const { entry, collection } = args;
    const previousContents = Object.values(entry.locales).map(({ content }) => content);

    await callEventHooks({ type: 'prePublish', ...args });

    // The permalink stored with the entry can depend on a field the hooks have changed, like a date
    if (
      Object.values(entry.locales).some(({ content }, index) => content !== previousContents[index])
    ) {
      entry.locales = refreshPermalinks({ collection, isIndexFile, entry }).locales;
    }
  }
};

/**
 * Record the paths of the entry being saved on the live site. See {@link recordSitePaths}.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Entry} args.savingEntry Entry to be saved.
 * @returns {Entry} Entry with the properties updated.
 */
const recordDraftSitePaths = ({ draft, savingEntry }) => {
  const { collection, isIndexFile, isNew, originalEntry, currentLocales } = draft;
  const { defaultLocale } = collection._i18n;

  return recordSitePaths({
    collection,
    isIndexFile,
    originalEntry: isNew ? undefined : originalEntry,
    entry: savingEntry,
    // With the default locale disabled, the values the other locales share with it are only in the
    // draft
    defaultContent: currentLocales[defaultLocale]
      ? undefined
      : getVisibleValueSnapshot(draft, defaultLocale),
  });
};

/**
 * Values and files of an entry to be saved, before its references are updated and its files built.
 * @typedef {object} PreparedEntryData
 * @property {Record<InternalLocaleCode, FlattenedEntryContent>} draftValues Copy of the values in
 * the draft.
 * @property {LocalizedEntryMap} localizedEntryMap Localized entry map.
 * @property {FileChange[]} changes Changes saving the files added to the entry.
 * @property {Asset[]} savingAssets Files added to the entry.
 */

/**
 * Prepare the values and files of an entry to be saved. It’s the first step of
 * {@link createSavingEntryData}, taken beforehand for every file of an entry with companion files,
 * as the names the moved assets get depend on the files added to any of them.
 * @param {object} args Arguments. See {@link createSavingEntryData}.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {EntrySlugVariants} args.slugs Entry slugs.
 * @param {boolean} [args.dryRun] Whether to only work out what a save would write.
 * @param {Asset[]} [args.reusedAssets] List the stored assets referred to are added to.
 * @param {Asset[]} [args.priorSavingAssets] Files already being saved in the same commit.
 * @returns {Promise<PreparedEntryData>} Prepared data.
 */
export const prepareSavingEntryData = async ({ draft, ...args }) => {
  // Hashing large files takes a while, and the user can go on editing the entry
  const draftValues = Object.fromEntries(
    Object.entries(draft.currentValues).map(([locale, valueMap]) => [locale, { ...valueMap }]),
  );

  return { draftValues, ...(await createBaseSavingEntryData({ draft, ...args })) };
};

/**
 * Create saving entry data.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {EntrySlugVariants} args.slugs Entry slugs.
 * @param {boolean} [args.recreate] Whether to write the entry anew, as if it were new, because
 * someone else has deleted it since the draft was opened and the user has chosen to save anyway.
 * Its files are then created rather than updated, moved or deleted, as none of them exists anymore.
 * @param {boolean} [args.runPreSave] Whether to call the `preSave` event hooks. It’s `false` for an
 * entry created from a Relation field, which is only saved along with the entry referring to it;
 * the hooks are then called by {@link preparePendingEntryCommit} at that point. It also holds back
 * the `prePublish` hooks.
 * @param {boolean} [args.directPublish] Whether the save publishes the entry straight to the
 * configured branch, in which case the `prePublish` event hooks are called after the `preSave`
 * ones. An entry saved to a pull request gets them when the pull request is published instead.
 * @param {ImageReplacement[]} [args.otherReplacements] Images replaced in the entries saved along
 * with the entry.
 * @param {boolean} [args.dryRun] Whether to only work out what a save would write, e.g. for the
 * live preview. Nothing remembered about the files or the save is changed. The event hooks are
 * left out with `runPreSave`.
 * @param {Asset[]} [args.reusedAssets] List the stored assets referred to instead of saving an
 * identical file again are added to, each with the blob URL of that file.
 * @param {Asset[]} [args.priorSavingAssets] Files already being saved in the same commit, e.g. by
 * another file of the same entry, which are referred to rather than saved again.
 * @param {PreparedEntryData} [args.prepared] Data from {@link prepareSavingEntryData}, if the step
 * has been taken already.
 * @param {EntryAssetMovePlan} [args.assetMovePlan] Plan of the assets moved along with an entry
 * with companion files. It’s worked out from the entry itself by default.
 * @param {(entry: Entry) => Entry} [args.updateLinks] Function updating the links in the entry to
 * the pages that go to another URL with the save.
 * @returns {Promise<{ savingEntry: Entry, savingAssets: Asset[], changes: FileChange[],
 * updatedByHooks: boolean }>} Saving entry, assets and file changes, and whether the event hooks
 * have updated the content.
 */
export const createSavingEntryData = async ({
  draft,
  slugs,
  recreate = false,
  runPreSave = true,
  directPublish = false,
  otherReplacements = [],
  dryRun = false,
  reusedAssets,
  priorSavingAssets,
  prepared,
  assetMovePlan,
  updateLinks = (entry) => entry,
}) => {
  const { id, collection, collectionFile } = draft;
  const { defaultLocaleSlug } = slugs;
  // A file/singleton collection keeps its file configuration on the collection file
  const entryCollection = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);
  const { defaultLocale } = entryCollection._i18n;

  const { draftValues, localizedEntryMap, changes, savingAssets } =
    prepared ??
    (await prepareSavingEntryData({ draft, slugs, dryRun, reusedAssets, priorSavingAssets }));

  // An entry may have no file in the default locale, e.g. when only `hello.fr.md` exists. Another
  // locale then stands in for it, just like when the entry is read from the repository
  const { path } =
    localizedEntryMap[defaultLocale] ??
    Object.values(localizedEntryMap).find(({ content }) => content) ??
    Object.values(localizedEntryMap)[0];

  const subPath = getFileSubPath({
    collection: entryCollection,
    path,
    fallback: defaultLocaleSlug,
  });

  // In a collection with nested entries, an entry is identified by its path within the collection
  // folder rather than by a file name, so that’s also the slug the entry gets when it’s read back
  // from the repository, unless its `path` option has the slug along with other segments. Use it
  // here as well, or the entry saved in this session would differ from the same entry after a
  // reload, and so would the references to an entry being renamed.
  const nested = hasNestedEntries(collection);
  const { subPath: subPathTemplate } = entryCollection._file;

  /** @type {Entry} */
  let savingEntry = {
    id,
    slug: nested ? getSlug({ subPath, subPathTemplate }) : defaultLocaleSlug,
    subPath,
    // An entry stored in a file with the other entries keeps its position, while a new one gets
    // one once the file is saved
    ...(draft.isNew || draft.originalEntry?.arrayIndex === undefined
      ? {}
      : { arrayIndex: draft.originalEntry.arrayIndex }),
    locales: Object.fromEntries(
      Object.entries(localizedEntryMap).map(([locale, localizedEntry]) => [
        locale,
        nested
          ? {
              ...localizedEntry,
              slug: getSlug({
                subPath: getFileSubPath({
                  collection: entryCollection,
                  path: localizedEntry.path,
                  fallback: defaultLocaleSlug,
                }),
                subPathTemplate,
              }),
            }
          : localizedEntry,
      ]),
    ),
  };

  // The references to the entry’s own assets by an absolute path filled with its values, e.g.
  // `/blog/{{slug}}/images/photo.jpg`, follow a renamed slug or a move of the entry. An entry
  // someone else has deleted is written anew, from references the user has seen
  savingEntry = await rewriteEntryAssetReferences({
    collection,
    collectionFile,
    isIndexFile: draft.isIndexFile,
    originalEntry: draft.isNew || recreate ? undefined : draft.originalEntry,
    savingEntry,
    changes,
    ...(assetMovePlan ? { plan: assetMovePlan } : {}),
  });

  savingEntry = await updateReplacedImages({
    draft,
    draftValues,
    savingEntry,
    changes,
    savingAssets,
    otherReplacements,
  });

  // The entry’s path on the live site is only known now that it has its real slug and file path,
  // and its blob URLs have been replaced, which a field in the path can hold
  savingEntry = recordDraftSitePaths({ draft, savingEntry });

  const contentsBeforeHooks = Object.values(savingEntry.locales).map(({ content }) => content);

  if (runPreSave) {
    await callBeforeCommitHooks({
      directPublish,
      entry: savingEntry,
      collection,
      collectionFile,
      isIndexFile: draft.isIndexFile,
      isNew: draft.isNew,
    });
  }

  // A hook updating the entry replaces the content of the locales
  const updatedByHooks = Object.values(savingEntry.locales).some(
    ({ content }, index) => content !== contentsBeforeHooks[index],
  );

  // A hook can also change the entry’s path on the live site
  savingEntry = updateLinks(savingEntry);

  changes.push(
    ...(await buildEntryFileChanges({
      draft,
      config: entryCollection,
      _file: resolveFileConfig({ collection, collectionFile, isIndexFile: draft.isIndexFile }),
      entry: savingEntry,
      // The previous SHAs are only needed to commit the files
      cacheDB: dryRun ? undefined : resolveCacheDB(),
      dryRun,
      /**
       * Plan the change to a file of the entry.
       * @param {InternalLocaleCode} [locale] Locale of the file, or `undefined` for the single
       * file.
       * @returns {EntryFilePlan | undefined} Planned change.
       */
      planChange: (locale) =>
        locale === undefined
          ? planSingleFileChange({ draft, savingEntry, recreate })
          : planMultiFileChange({ draft, savingEntry, locale, recreate }),
    })),
  );

  return { savingEntry, savingAssets, changes, updatedByHooks };
};

/**
 * Prepare an entry created or edited from a Relation field for the commit of the entry referring to
 * it: call the `preSave` event hooks, and the `prePublish` ones if the commit publishes it, which
 * are held back until then, so they don’t run for an entry that is discarded along with the draft.
 * The images in the entry whose files are replaced in another entry of the commit are updated as
 * well, and so are the links to the pages that go to another URL with the commit. If any of this
 * updates the entry, its file changes are built again from the updated content, each the same way
 * as before: created for a new entry, and updated for an existing one; the other changes, like the
 * assets uploaded with the entry, are kept. The pending entry itself is left as is, so a retry
 * after a failed commit starts over from it.
 * @param {PendingEntry} pendingEntry Pending entry.
 * @param {object} [options] Options.
 * @param {ImageReplacement[]} [options.otherReplacements] Images replaced in the other entries of
 * the commit.
 * @param {boolean} [options.directPublish] Whether the commit publishes the entry straight to the
 * configured branch.
 * @param {(entry: Entry) => Entry} [options.updateLinks] Function updating the links in the entry.
 * @returns {Promise<PendingEntry>} Pending entry to commit.
 */
export const preparePendingEntryCommit = async (
  pendingEntry,
  { otherReplacements = [], directPublish = false, updateLinks = (entry) => entry } = {},
) => {
  const { collectionName, entry, changes, baseEntry } = pendingEntry;

  const { locales } = await updateImagesInSavingEntry({
    replacements: otherReplacements,
    entry,
    collectionName,
  });

  const isNew = !baseEntry;
  // Quick-add only creates and edits entries in an entry collection, see `getCreatableCollection()`
  // and `canEditEntry()`
  const collection = /** @type {InternalEntryCollection} */ (getCollection(collectionName));

  /** @type {Entry} */
  let savingEntry = {
    ...entry,
    locales: Object.fromEntries(
      Object.entries(locales).map(([locale, localizedEntry]) => [locale, { ...localizedEntry }]),
    ),
  };

  await callBeforeCommitHooks({ directPublish, entry: savingEntry, collection, isNew });
  savingEntry = updateLinks(savingEntry);

  // A hook updating the entry replaces the content of the locales
  const updated = Object.entries(savingEntry.locales).some(
    ([locale, { content }]) => content !== entry.locales[locale].content,
  );

  if (!updated) {
    return pendingEntry;
  }

  const { defaultLocale } = collection._i18n;
  const entryPaths = new Set(Object.values(entry.locales).map(({ path }) => path));

  const fileChanges = await buildEntryFileChanges({
    // A synthetic draft holding the properties read by `formatEntryData()`
    draft: { collection, collectionName, fields: collection.fields, isIndexFile: false },
    config: collection,
    _file: resolveFileConfig({ collection }),
    entry: savingEntry,
    cacheDB: resolveCacheDB(),
    /**
     * Plan the change to a file of the entry, the same as the one planned when the entry was added.
     * @param {InternalLocaleCode} [locale] Locale of the file, or `undefined` for the single
     * file.
     * @returns {EntryFilePlan | undefined} Planned change, or `undefined` if the entry has no file
     * in the locale.
     */
    planChange: (locale) => {
      const localizedEntry = savingEntry.locales[locale ?? defaultLocale];

      if (!localizedEntry) {
        return undefined;
      }

      const { slug, path } = localizedEntry;

      // An existing entry has a change planned for each of its files when it’s added: an update,
      // or a creation for a locale turned on. It’s never a move, see `isPendingEntryMoved()`
      const { action } = isNew
        ? { action: /** @type {const} */ ('create') }
        : /** @type {FileChange} */ (changes.find((change) => change.path === path));

      // The file is looked up to update it, unless it’s to be created
      return { action, slug, path, currentPath: action === 'create' ? undefined : path };
    },
  });

  return {
    ...pendingEntry,
    entry: savingEntry,
    changes: [...changes.filter(({ path }) => !entryPaths.has(path)), ...fileChanges],
  };
};
