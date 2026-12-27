import { getCollection } from '$lib/services/contents/collection';
import {
  getCollectionCompanions,
  getCompanionFileEntries,
} from '$lib/services/contents/collection/companions';
import { setHostDraft } from '$lib/services/contents/draft/host-draft';

/**
 * @import { CompanionFileDraft, EntryDraft, InternalEntryCollection } from '$lib/types/private';
 */

/**
 * Create the draft of each companion file of an entry, to be edited along with the main draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {(args: any) => EntryDraft} args.buildDraft Function building a draft. Passed in, as the
 * module providing it imports this one.
 * @param {EntryDraft} [args.previous] Draft being replaced, if the same entry is opened again. Its
 * view state is carried over to the new companion drafts.
 * @param {boolean} [args.keepExtraValues] Whether the values of rich text editor components are
 * carried over as well, as the content is the same.
 * @returns {CompanionFileDraft[] | undefined} Companion file drafts, or `undefined` if the entry
 * has no companion files. The index file of a collection has none. An unpublished Editorial
 * Workflow entry gets the versions of the files its pull request holds.
 */
export const createCompanionFileDrafts = ({ draft, buildDraft, previous, keepExtraValues }) => {
  const { collection, collectionName, originalEntry, isIndexFile } = draft;

  if (collection._type !== 'entry' || isIndexFile) {
    return undefined;
  }

  const companions = getCollectionCompanions(collectionName);

  if (!companions.length) {
    return undefined;
  }

  const entries = originalEntry ? getCompanionFileEntries(collectionName, originalEntry) : [];

  return companions.map(({ name, label, collectionName: companionCollectionName }, index) => {
    const previousDraft = previous?.companionFiles?.find((file) => file.name === name)?.draft;

    const fileDraft = buildDraft({
      collection: /** @type {InternalEntryCollection} */ (getCollection(companionCollectionName)),
      originalEntry: entries[index]?.entry ?? {},
      isIndexFile: false,
      expanderStates: previousDraft?.expanderStates,
      fieldGroupSelections: previousDraft?.fieldGroupSelections,
      extraValues: keepExtraValues ? previousDraft?.extraValues : undefined,
    });

    // The preview, the assistant and the slug editor are about the main file only, which gives the
    // other files their slug
    fileDraft.canPreview = false;
    fileDraft.canLivePreview = false;
    fileDraft.canUseAssistant = false;
    fileDraft.slugEditor = Object.fromEntries(
      Object.keys(fileDraft.slugEditor).map((locale) => [locale, false]),
    );

    setHostDraft(fileDraft, draft);

    return { name, label, draft: fileDraft };
  });
};
