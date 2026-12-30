import { getBlobRegex } from '@sveltia/utils/file';
import equal from 'fast-deep-equal';

import { createDisplayBlobURL } from '$lib/services/assets/info';
import { suspendAutoDuplication } from '$lib/services/contents/draft';
import { getSavableAssetMetadata } from '$lib/services/contents/draft/asset-metadata';
import { setOriginalEntry } from '$lib/services/contents/draft/original-entry';
import { replaceLocaleValues } from '$lib/services/contents/draft/update/replace';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import { Entry, EntryDraft, EntryDraftBackup, EntryDraftValues } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Create a new blob URL for every file referenced in the given backup. The old URLs are dead once
 * the page has been reloaded. A file can be a copy of an asset in the repository, e.g. an SVG image
 * copied when the entry was duplicated, so the URLs are made for display.
 * @param {EntryDraftValues} backup Backup to restore.
 * @returns {Promise<Map<File, string>>} New blob URLs keyed by file. A file referenced more than
 * once gets one URL.
 */
const createFileURLs = async ({ currentValues, heldValues = {}, files }) => {
  /** @type {Set<File>} */
  const referencedFiles = new Set();

  [...Object.values(currentValues), ...Object.values(heldValues)].forEach((valueMap) => {
    Object.values(valueMap).forEach((value) => {
      if (typeof value === 'string') {
        [...value.matchAll(getBlobRegex('g'))].forEach(([blobURL]) => {
          const file = files[blobURL]?.file;

          if (file) {
            referencedFiles.add(file);
          }
        });
      }
    });
  });

  return new Map(
    await Promise.all(
      [...referencedFiles].map(
        async (file) => /** @type {[File, string]} */ ([file, await createDisplayBlobURL(file)]),
      ),
    ),
  );
};

/**
 * Put the draft back on the version of its entry the backup was made from, if the entry has been
 * changed since. The draft has been made from the entry as it is now, so saving the restored edits
 * would otherwise silently undo the other change: the entry would look unchanged since the draft
 * was opened. Now the editor tells the user about the change, and saving asks before overwriting
 * it, as if the draft had been open all along.
 * @param {object} args Arguments.
 * @param {Entry} [args.baseEntry] Entry the backup was made from. Missing from a backup of a new
 * entry, and from one taken before it was introduced.
 * @param {EntryDraft} args.draft Entry draft the backup is restored to.
 */
const restoreBaseEntry = ({ baseEntry, draft }) => {
  const { originalEntry, originalLocales } = draft;

  if (
    !baseEntry ||
    !originalEntry ||
    equal(baseEntry.locales, getSnapshot(originalEntry.locales))
  ) {
    return;
  }

  setOriginalEntry(draft, baseEntry);
  // The locales the entry had then, so a save doesn’t delete a locale added since, which the
  // backup knows nothing about
  draft.originalLocales = Object.fromEntries(
    Object.keys(originalLocales).map((locale) => [locale, !!baseEntry.locales[locale]?.content]),
  );
};

/**
 * Restore a draft backup to the given entry draft. It also restores the values of an entry draft
 * kept elsewhere, e.g. those of an entry added with a quick-add dialog, which is opened again.
 * @param {object} args Arguments.
 * @param {EntryDraftValues & Pick<EntryDraftBackup, 'pendingEntries' | 'baseEntry'>} args.backup
 * Backup to restore.
 * @param {EntryDraft} args.draft Entry draft to restore the backup to.
 */
export const restoreBackup = async ({ backup, draft }) => {
  const {
    baseEntry,
    currentLocales,
    currentPath,
    pathPicked,
    currentSlugs,
    currentValues,
    heldValues = {},
    files,
    assetMetadata = {},
    pendingEntries = [],
    prefilled = false,
  } = backup;

  // Created up front, because the draft is updated in one go below
  const fileURLs = await createFileURLs(backup);

  /**
   * Replace the blob URLs in the values with the new ones, and add the files to the draft.
   * @param {Record<FieldKeyPath, any>} valueMap Values, modified in place.
   */
  const replaceFileURLs = (valueMap) => {
    Object.entries(valueMap).forEach(([keyPath, value]) => {
      if (typeof value === 'string') {
        [...value.matchAll(getBlobRegex('g'))].forEach(([blobURL]) => {
          const cache = files[blobURL];
          const { file } = cache ?? {};

          if (!cache || !file) {
            return;
          }

          const newURL = /** @type {string} */ (fileURLs.get(file));

          // The first reference to the file decides its upload options
          draft.files[newURL] ??= cache;
          value = value.replaceAll(blobURL, newURL);
        });

        valueMap[keyPath] = value;
      }
    });
  };

  suspendAutoDuplication(() => {
    draft.currentLocales = currentLocales;
    draft.currentSlugs = currentSlugs;

    // Missing from a backup taken before the folder was stored, which then leaves the entry where
    // it is
    if (currentPath !== undefined) {
      draft.currentPath = currentPath;
      draft.pathPicked = pathPicked;
    }

    // The restored values may have come from the URL
    if (prefilled) {
      draft.prefilled = true;
    }

    // The entries created from a Relation field are what the restored values refer to
    draft.pendingEntries = pendingEntries;
    // The metadata edits made to the assets the entry uses, those that can still be saved
    draft.assetMetadata = getSavableAssetMetadata(draft, assetMetadata);

    Object.entries(currentValues).forEach(([locale, valueMap]) => {
      replaceFileURLs(valueMap);

      // The backup may have been taken before another reorder rewrote the entry’s manual sort
      // order, which is reconciled with the entry as it is now
      replaceLocaleValues({ draft, locale, valueMap });
    });

    // After the values, as writing a value drops the change held back from it
    Object.values(heldValues).forEach(replaceFileURLs);
    draft.heldValues = heldValues;

    // After the order field has been reconciled with the entry as it is now
    restoreBaseEntry({ baseEntry, draft });
  });
};
