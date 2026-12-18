import { getBlobRegex } from '@sveltia/utils/file';
import equal from 'fast-deep-equal';

import { createDisplayBlobURL } from '$lib/services/assets/info';
import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import { suspendAutoDuplication } from '$lib/services/contents/draft';
import { getSavableAssetMetadata } from '$lib/services/contents/draft/asset-metadata';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import { updateObject } from '$lib/services/contents/draft/update/list';
import { hasChildKeys, indexContent } from '$lib/services/contents/entry/content-index';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import { Entry, EntryDraft, EntryDraftBackup, EntryDraftValues } from '$lib/types/private';
 */

/**
 * Create a new blob URL for every file referenced in the given backup. The old URLs are dead once
 * the page has been reloaded. A file can be a copy of an asset in the repository, e.g. an SVG image
 * copied when the entry was duplicated, so the URLs are made for display.
 * @param {EntryDraftValues} backup Backup to restore.
 * @returns {Promise<Map<File, string>>} New blob URLs keyed by file. A file referenced more than
 * once gets one URL.
 */
const createFileURLs = async ({ currentValues, files }) => {
  /** @type {Set<File>} */
  const referencedFiles = new Set();

  Object.values(currentValues).forEach((valueMap) => {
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

  draft.originalEntry = baseEntry;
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
    currentSlugs,
    currentValues,
    files,
    assetMetadata = {},
    pendingEntries = [],
    prefilled = false,
  } = backup;

  // Created up front, because the draft is updated in one go below
  const fileURLs = await createFileURLs(backup);

  suspendAutoDuplication(() => {
    draft.currentLocales = currentLocales;
    draft.currentSlugs = currentSlugs;

    // Missing from a backup taken before the folder was stored, which then leaves the entry where
    // it is
    if (currentPath !== undefined) {
      draft.currentPath = currentPath;
    }

    // The restored values may have come from the URL
    if (prefilled) {
      draft.prefilled = true;
    }

    // The entries created from a Relation field are what the restored values refer to
    draft.pendingEntries = pendingEntries;
    // The metadata edits made to the assets the entry uses, those that can still be saved
    draft.assetMetadata = getSavableAssetMetadata(draft, assetMetadata);

    // Reconcile a stale manual-sort order field. The backup may have been taken before another
    // reorder/renumber operation rewrote this entry’s `order`. For existing entries, prefer the
    // value persisted on the live entry; for new entries, drop the field entirely so
    // `assignManualSortOrder` can compute a fresh value at save time. Without this, restoring an
    // old backup would clobber the latest order with a stale one.
    const orderKey = getOrderFieldKey(draft.collection);

    Object.entries(currentValues).forEach(([locale, valueMap]) => {
      if (orderKey && orderKey in valueMap) {
        const liveOrder = draft.originalEntry?.locales[locale]?.content?.[orderKey];

        if (liveOrder !== undefined) {
          valueMap[orderKey] = liveOrder;
        } else {
          delete valueMap[orderKey];
        }
      }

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

      if (draft.currentValues[locale]) {
        // The backup is the whole content, so replace the loaded content rather than merging the
        // backup into it. A merge can only add or overwrite keys, and the flattened keys of a list
        // shift when an item is removed or inserted, so a merge would leave the keys the backup no
        // longer has in place: after removing the first item, the stale trailing keys of every
        // shifted item would be saved as extra nested values
        // @see https://github.com/sveltia/sveltia-cms/issues/985
        updateObject(draft.currentValues[locale], valueMap);
      } else {
        draft.currentValues[locale] = createProxy({
          draft,
          locale,
          target: structuredClone(valueMap),
        });
      }

      const newValueMap = draft.currentValues[locale];
      const keys = Object.keys(newValueMap);
      // The loop only overwrites existing keys, so one index built up front stays valid throughout,
      // and the child lookup is constant time instead of a scan per key path
      const index = indexContent(newValueMap);

      keys.forEach((keyPath) => {
        const value = newValueMap[keyPath];

        // Remove an optional object field’s default `null` value when subfields are added
        // @see https://github.com/sveltia/sveltia-cms/issues/840
        if (value === null && hasChildKeys(index, keyPath)) {
          newValueMap[keyPath] = {};
        }
      });

      if (!draft.originalValues[locale]) {
        draft.originalValues[locale] = {};
      }
    });

    // After the order field has been reconciled with the entry as it is now
    restoreBaseEntry({ baseEntry, draft });
  });
};
