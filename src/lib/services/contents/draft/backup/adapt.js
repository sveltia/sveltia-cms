import { allAssetFolders, getAssetFolder, globalAssetFolder } from '$lib/services/assets/folders';
import { getCollection } from '$lib/services/contents/collection';
import { normalizeContentMap } from '$lib/services/contents/draft/create/normalize';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * AssetFolderInfo,
 * CompanionFileBackup,
 * Entry,
 * EntryDraft,
 * EntryDraftBackup,
 * EntryFileMap,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 */

/**
 * Pick the properties with the given keys.
 * @template T
 * @param {Record<string, T>} object Object.
 * @param {string[]} keys Keys to keep.
 * @returns {Record<string, T>} New object.
 */
const pick = (object, keys) =>
  Object.fromEntries(Object.entries(object).filter(([key]) => keys.includes(key)));

/**
 * Find the asset folder that stands for the given one in the current configuration, so a file isn’t
 * uploaded to a folder that is no longer used.
 * @param {AssetFolderInfo | undefined} folder Folder as it was when the backup was made.
 * @returns {AssetFolderInfo | undefined} The folder configured for the same collection, file, field
 * or component, or else for the collection, or else the global folder.
 */
const getCurrentAssetFolder = (folder) => {
  if (!folder) {
    return folder;
  }

  const { collectionName, fileName, typedKeyPath, componentName, isIndexFile } = folder;

  return (
    allAssetFolders.current.find(
      (f) =>
        f.internalPath !== undefined &&
        f.collectionName === collectionName &&
        f.fileName === fileName &&
        f.typedKeyPath === typedKeyPath &&
        f.componentName === componentName &&
        !!f.isIndexFile === !!isIndexFile,
    ) ??
    (collectionName ? getAssetFolder({ collectionName }) : undefined) ??
    globalAssetFolder.current ??
    folder
  );
};

/**
 * Check whether the entry a backup was made from is stored where the entry is now. The files can be
 * elsewhere if the collection’s folder, path or i18n structure has been changed along with the
 * files.
 * @param {Entry} baseEntry Entry the backup was made from.
 * @param {Entry} originalEntry Entry as it is now.
 * @returns {boolean} Result.
 */
const isStoredAtSamePath = (baseEntry, originalEntry) =>
  Object.entries(baseEntry.locales).every(
    ([locale, { path }]) => originalEntry.locales[locale]?.path === path,
  );

/**
 * Fit the backups of the companion files to the current configuration, leaving out a file that is
 * no longer configured.
 * @param {CompanionFileBackup[]} companionFiles Backups.
 * @param {EntryDraft} draft Main draft.
 * @returns {CompanionFileBackup[]} Backups to restore.
 */
const adaptCompanionBackups = (companionFiles, draft) =>
  companionFiles.flatMap((fileBackup) => {
    const fileDraft = draft.companionFiles?.find(({ name }) => name === fileBackup.name)?.draft;

    return fileDraft
      ? [
          /** @type {any} */ (
            // eslint-disable-next-line no-use-before-define
            adaptBackup({ backup: /** @type {any} */ (fileBackup), draft: fileDraft })
          ),
        ]
      : [];
  });

/**
 * Fit a backup made with another version of the CMS configuration to the current one, so the draft
 * it’s restored to can be edited and saved. As much as possible is kept: only what has no place in
 * the current configuration is left out, such as a locale that has been removed. The values are
 * reconciled with the current fields the same way as those in the file of an existing entry.
 * @param {object} args Arguments.
 * @param {EntryDraftBackup} args.backup Backup. Its values are modified in place.
 * @param {EntryDraft} args.draft Draft the backup is to be restored to, made with the current
 * configuration.
 * @returns {EntryDraftBackup} Backup to restore.
 */
export const adaptBackup = ({ backup, draft }) => {
  const {
    companionFiles,
    baseEntry,
    currentPath,
    pathPicked,
    currentSlugs,
    files,
    pendingEntries = [],
    ...rest
  } = backup;

  const { fields, defaultLocale, originalEntry, originalLocales, originalPath } = draft;
  // Every locale in the configuration, enabled or not
  const locales = Object.keys(originalLocales);

  /** @type {Record<InternalLocaleCode, boolean>} */
  const currentLocales = {
    ...getSnapshot(draft.currentLocales),
    ...pick(backup.currentLocales, locales),
  };

  const currentValues = pick(backup.currentValues, locales);
  const heldValues = pick(backup.heldValues ?? {}, locales);
  const [[firstLocale, firstValues] = []] = Object.entries(backup.currentValues);

  // None of the locales is left, as when i18n support has been turned on or off
  if (firstLocale && firstValues && !Object.keys(currentValues).length) {
    currentValues[defaultLocale] = firstValues;
    currentLocales[defaultLocale] = true;

    if (backup.heldValues?.[firstLocale]) {
      heldValues[defaultLocale] = backup.heldValues[firstLocale];
    }
  }

  // Fill in the fields added since, as with an existing entry
  normalizeContentMap({ fields, contentMap: currentValues, defaultLocale });

  return {
    ...rest,
    currentLocales,
    currentValues,
    heldValues,
    currentSlugs: {
      ...getSnapshot(draft.currentSlugs),
      // The slugs of an existing entry can be shared by the locales or not, depending on the
      // configuration
      ...pick(currentSlugs, originalEntry ? Object.keys(draft.originalSlugs) : [...locales, '_']),
    },
    // Only a collection with the `meta.path` option has a path
    ...(originalPath !== undefined && currentPath !== undefined ? { currentPath, pathPicked } : {}),
    files: /** @type {EntryFileMap} */ (
      Object.fromEntries(
        Object.entries(files).map(([blobURL, item]) => [
          blobURL,
          { ...item, folder: getCurrentAssetFolder(item.folder) },
        ]),
      )
    ),
    // An entry created from a Relation field can’t be saved to a collection that is gone
    pendingEntries: pendingEntries.filter(({ collectionName }) => !!getCollection(collectionName)),
    ...(baseEntry && originalEntry && isStoredAtSamePath(baseEntry, originalEntry)
      ? { baseEntry }
      : {}),
    ...(companionFiles ? { companionFiles: adaptCompanionBackups(companionFiles, draft) } : {}),
  };
};
