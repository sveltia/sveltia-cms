import { suspendAutoDuplication } from '$lib/services/contents/draft';
import { clearHeldValues } from '$lib/services/contents/draft/held-values';
import { updateObject } from '$lib/services/contents/draft/update/list';
import { replaceLocaleValues } from '$lib/services/contents/draft/update/replace';
import { adaptRevision, getEntryContentMap } from '$lib/services/contents/entry/revisions/adapt';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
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
  const { collection, isIndexFile, fields, defaultLocale, originalValues, originalLocales } = draft;
  // Plain copies, as a value kept in a state, e.g. an empty list, can’t be cloned
  let revisionContent = getSnapshot(getEntryContentMap(revisionEntry));
  const slugKey = getSlugKey({ collection, isIndexFile });

  if (slugKey) {
    const { canonicalSlug } = getDraftI18nConfig(draft);
    const slugKeys = [slugKey, canonicalSlug.key];

    // The slugs aren’t restored, so the properties holding them aren’t reported as dropped
    revisionContent = Object.fromEntries(
      Object.entries(revisionContent).map(([locale, content]) => [
        locale,
        Object.fromEntries(Object.entries(content).filter(([key]) => !slugKeys.includes(key))),
      ]),
    );
  }

  return adaptRevision({
    revisionContent,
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
  Object.keys(draft.heldValues ?? {}).forEach((locale) => {
    clearHeldValues(draft, locale);
  });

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
