import { resolveCollectionAndFile } from '$lib/services/contents/collection/files';
import { buildDraft } from '$lib/services/contents/draft/create';
import { createCompanionFileDrafts } from '$lib/services/contents/draft/create/companion-files';
import { validateDraft } from '$lib/services/contents/draft/validate';
import { revealInvalidFields } from '$lib/services/contents/draft/validate/reveal';

/**
 * @import { EntryDraft, UnpublishedEntry, WorkflowStatus } from '$lib/types/private';
 */

/**
 * Check that the given unpublished entry is complete before it moves out of the drafting stage.
 * Required fields aren’t enforced while an entry is a draft, so an incomplete entry has to be
 * caught here instead: handing it over for review, marking it ready and publishing it are all steps
 * towards putting it on the site.
 *
 * The entry may be open in the editor, in which case the values being edited are what’s checked,
 * and the invalid fields are expanded to show the errors just as a failed save does. Otherwise —
 * the Editorial Workflow board — a throwaway draft is built from the entry’s saved content, leaving
 * the editor state alone.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Entry to check.
 * @param {EntryDraft | null} [args.draft] Draft open in the editor, if any.
 * @returns {Promise<boolean>} Whether the entry can move on. An entry whose collection is no longer
 * configured can’t be checked against anything, so it’s left alone.
 * @see https://github.com/decaporg/decap-cms/issues/464
 */
export const validateWorkflowEntry = async ({ entry, draft }) => {
  if (draft?.originalEntry?.id === entry.id) {
    return revealInvalidFields({ draft });
  }

  const { collectionName, fileName } = entry.workflow;
  const resolved = resolveCollectionAndFile(collectionName, fileName);

  if (!resolved) {
    return true;
  }

  const { collection, collectionFile } = resolved;
  const mainDraft = buildDraft({ collection, collectionFile, originalEntry: entry });

  // The companion files the entry has have to be complete as well. A missing one isn’t created by
  // publishing, so it isn’t checked
  const fileDrafts = (createCompanionFileDrafts({ draft: mainDraft, buildDraft }) ?? [])
    .map(({ draft: fileDraft }) => fileDraft)
    .filter(({ originalEntry }) => !!originalEntry);

  const results = await Promise.all(
    [mainDraft, ...fileDrafts].map((fileDraft) => validateDraft({ draft: fileDraft })),
  );

  return results.every(({ valid }) => valid);
};

/**
 * Check whether the given unpublished entry can be moved to the given status. Only moving it
 * towards publication requires it to be complete; it can always go back to the drafting stage.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Entry to move.
 * @param {WorkflowStatus} args.status New status.
 * @param {EntryDraft | null} [args.draft] Draft open in the editor, if any.
 * @returns {Promise<boolean>} Whether the entry can be moved.
 */
export const canMoveToStatus = async ({ entry, status, draft }) =>
  status === 'draft' || validateWorkflowEntry({ entry, draft });

/**
 * Check whether the given unpublished entry can be published. A pull request labelled ready
 * elsewhere — by another CMS, or by hand — may never have been checked, so the entry has to be
 * complete. A removal has no content to check; publishing it is what carries the deletion out.
 * @param {object} args Arguments.
 * @param {UnpublishedEntry} args.entry Entry to publish.
 * @param {EntryDraft | null} [args.draft] Draft open in the editor, if any.
 * @returns {Promise<boolean>} Whether the entry can be published.
 */
export const canPublish = async ({ entry, draft }) =>
  entry.workflow.status === 'pending_deletion' || validateWorkflowEntry({ entry, draft });
