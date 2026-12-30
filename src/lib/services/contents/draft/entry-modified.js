import { untrack } from 'svelte';

import { isDraftModified } from '$lib/services/contents/draft';
import { getSavingFileDraft } from '$lib/services/contents/draft/companion-locales';
import { getFileDrafts, MAIN_FILE } from '$lib/services/contents/draft/file-drafts';
import { collectComputeFields } from '$lib/services/contents/draft/update/compute';
import { getValueMapSnapshots } from '$lib/services/contents/draft/value-map.svelte';
import { indexListItems } from '$lib/services/contents/entry/content-index';
import { getOrCreate } from '$lib/services/utils/cache';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * EntryDraft,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * ListItemIndex,
 * } from '$lib/types/private';
 */

/**
 * Snapshots of the original value maps, keyed by the reactive value map they were taken from. A
 * locale’s original values are only ever replaced as a whole — when the draft is saved, a locale
 * is enabled or a backup is restored — never changed in place, so a snapshot stays valid as long as
 * the map it was taken from is the one in the draft.
 * @type {WeakMap<FlattenedEntryContent, FlattenedEntryContent>}
 */
const originalValueSnapshots = new WeakMap();

/**
 * Get a snapshot of the original values of every locale of the given draft. Called from a
 * `$derived`, this only depends on which map each locale holds, not on every value in it.
 * @param {EntryDraft} draft Entry draft.
 * @returns {Record<InternalLocaleCode, FlattenedEntryContent>} Original values, keyed by locale.
 */
const getOriginalValueSnapshots = (draft) =>
  Object.fromEntries(
    Object.entries(draft.originalValues ?? {}).map(([locale, valueMap]) => [
      locale,
      // A locale enabled without any content yet has no original values
      valueMap
        ? getOrCreate(originalValueSnapshots, valueMap, () => untrack(() => getSnapshot(valueMap)))
        : valueMap,
    ]),
  );

/**
 * Get a copy of the given draft for `isDraftModified()` to compare, holding the shared value
 * map snapshots rather than the value map proxies. The check is recomputed on every keystroke, and
 * reading the values through the proxies would make it depend on every value of every locale, and
 * pay for each read. Pass it to {@link isEntryModified} as `prepare`.
 * @param {EntryDraft} draft Entry draft.
 * @returns {EntryDraft} Copy of the draft.
 */
export const getComparedDraft = (draft) => ({
  ...draft,
  originalValues: getOriginalValueSnapshots(draft),
  currentValues: getValueMapSnapshots(draft),
});

/**
 * Get a copy of the given draft with the original values of the Compute fields, which the editor
 * resolves by itself.
 * @param {EntryDraft} draft Draft.
 * @returns {EntryDraft} Copy.
 */
const restoreComputedValues = (draft) => {
  const { fields, currentValues, originalValues } = draft;

  /**
   * Restore the values of the Compute fields in a locale.
   * @param {[string, FlattenedEntryContent]} entry Locale and its current values.
   * @returns {[string, FlattenedEntryContent]} Locale and a copy of the values.
   */
  const restoreLocale = ([locale, valueMap]) => {
    const values = { ...valueMap };
    const original = originalValues[locale];
    const index = indexListItems(values);
    /**
     * Get the index of the list items in the content.
     * @returns {ListItemIndex} Index.
     */
    const getIndex = () => index;

    collectComputeFields({ fields, valueMap: values, getIndex, locale }).forEach(({ keyPath }) => {
      if (original && keyPath in original) {
        values[keyPath] = original[keyPath];
      } else {
        delete values[keyPath];
      }
    });

    return [locale, values];
  };

  return {
    ...draft,
    currentValues: Object.fromEntries(Object.entries(currentValues).map(restoreLocale)),
  };
};

/**
 * Check whether a companion file is to be written when the entry is saved: a new entry has all of
 * its files written, while the file of an existing entry is only written once it has been changed.
 * A file that doesn’t exist yet is only created once the user has edited it, so the values resolved
 * by the editor itself, which are those of Compute fields, don’t count.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {EntryDraft} args.fileDraft Companion file draft.
 * @param {(draft: EntryDraft) => EntryDraft} [args.prepare] Function to prepare a draft for the
 * comparison, e.g. with value map snapshots.
 * @returns {boolean} Result.
 */
export const isCompanionFileToSave = ({ draft, fileDraft, prepare = (value) => value }) => {
  if (draft.isNew) {
    return true;
  }

  if (fileDraft.originalEntry) {
    // A file in a locale turned off in the main draft is deleted
    return isDraftModified(getSavingFileDraft({ draft, fileDraft: prepare(fileDraft) }));
  }

  return !!fileDraft.interacted && isDraftModified(restoreComputedValues(prepare(fileDraft)));
};

/**
 * Get the files of an entry that exist or are going to be created by a save, which are those to be
 * validated. A companion file that doesn’t exist yet and hasn’t been edited is left out.
 * @param {EntryDraft} draft Main draft.
 * @returns {{ name: string, draft: EntryDraft }[]} Files, the main one first. A companion file
 * draft is given as a save would write it, see {@link getSavingFileDraft}.
 */
export const getFilesToValidate = (draft) =>
  getFileDrafts(draft)
    .filter(
      ({ name, draft: fileDraft }) =>
        name === MAIN_FILE ||
        !!fileDraft.originalEntry ||
        isCompanionFileToSave({ draft, fileDraft }),
    )
    .map((file) =>
      file.name === MAIN_FILE
        ? file
        : { ...file, draft: getSavingFileDraft({ draft, fileDraft: file.draft }) },
    );

/**
 * Check whether an entry has been modified: the main file, or any companion file that would be
 * written by a save.
 * @param {EntryDraft | null | undefined} draft Main draft.
 * @param {(draft: EntryDraft) => EntryDraft} [prepare] Function to prepare a draft for the
 * comparison, e.g. with value map snapshots.
 * @returns {boolean} Whether the entry has been modified. `false` if there is no draft.
 */
export const isEntryModified = (draft, prepare = (value) => value) => {
  if (!draft) {
    return false;
  }

  return (
    isDraftModified(prepare(draft)) ||
    (draft.companionFiles ?? []).some(({ draft: fileDraft }) =>
      isCompanionFileToSave({ draft, fileDraft, prepare }),
    )
  );
};
