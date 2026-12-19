import { suspendAutoDuplication } from '$lib/services/contents/draft';
import { updateObject } from '$lib/services/contents/draft/update/list';
import { replaceLocaleValues } from '$lib/services/contents/draft/update/replace';
import { adaptRevision, getEntryContentMap } from '$lib/services/contents/entry/revisions/adapt';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import { EntryDraft, Entry } from '$lib/types/private';
 * @import { RevisionAdaptation } from '$lib/services/contents/entry/revisions/adapt';
 */

/**
 * Work out what restoring the given revision to the draft would do, by the current configuration.
 * The current content is that of the saved entry, as the draft was made from it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {Entry} args.revisionEntry Entry as it was in the revision.
 * @returns {RevisionAdaptation} Content to restore, with what was done to fit it.
 */
export const getRevisionAdaptation = ({ draft, revisionEntry }) => {
  const { fields, defaultLocale, originalValues, originalLocales } = draft;

  return adaptRevision({
    // Plain copies, as a value kept in a state, e.g. an empty list, can’t be cloned
    revisionContent: getSnapshot(getEntryContentMap(revisionEntry)),
    // Enabling a locale gives it original values too, though it hasn’t been saved yet
    currentContent: Object.fromEntries(
      Object.entries(getSnapshot(originalValues)).filter(([locale]) => originalLocales[locale]),
    ),
    fields,
    locales: Object.keys(originalLocales),
    defaultLocale,
  });
};

/**
 * Restore a revision of the entry to its draft, as unsaved changes the user can check and save,
 * which then makes a new commit with the content: no Git service can revert a single commit. The
 * entry stays where it is: its slug and path aren’t restored. Unsaved changes in the draft are
 * replaced, so the caller asks first.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {RevisionAdaptation} args.adaptation What to restore, from
 * {@link getRevisionAdaptation}.
 */
export const restoreRevision = ({ draft, adaptation }) => {
  suspendAutoDuplication(() => {
    // Start from the saved entry, so unsaved edits in a locale the revision doesn’t have go too
    Object.entries(draft.originalValues).forEach(([locale, valueMap]) => {
      if (draft.currentValues[locale]) {
        updateObject(draft.currentValues[locale], structuredClone(getSnapshot(valueMap)));
      }
    });

    draft.currentLocales = { ...draft.originalLocales };
    // The entry stays where it is now
    draft.currentSlugs = structuredClone(getSnapshot(draft.originalSlugs));
    draft.currentPath = draft.originalPath;

    Object.entries(adaptation.contentMap).forEach(([locale, content]) => {
      draft.currentLocales[locale] = true;
      replaceLocaleValues({ draft, locale, valueMap: structuredClone(content) });
    });
  });
};
