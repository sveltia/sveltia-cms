import { backend } from '$lib/services/backends';
import {
  compareCompanionFiles,
  compareEntries,
  detectEntryConflict,
} from '$lib/services/contents/draft/save/conflict';
import { getUnpublishedEntryByDraft } from '$lib/services/workflow';
import { getEntryPullRequest } from '$lib/services/workflow/entry-pull-request';
import { reloadUnpublishedEntries } from '$lib/services/workflow/operations';

/**
 * @import { Entry, EntryDraft, UnpublishedEntry } from '$lib/types/private';
 * @import { EntryConflict } from '$lib/services/contents/draft/save/conflict';
 */

/**
 * Compare the draft’s original entry with the entry as the pull request it’s saved to has it.
 * @param {EntryDraft} draft Draft of an existing entry.
 * @param {UnpublishedEntry | undefined} current Entry in the pull request, if still there.
 * @returns {EntryConflict | undefined} The conflict, if any.
 */
const compareWithPullRequest = (draft, current) =>
  compareEntries(/** @type {Entry} */ (draft.originalEntry), current) ??
  // The companion files the pull request holds can have been changed as well. A missing entry has
  // been reported by then
  compareCompanionFiles(draft, /** @type {Entry} */ (current));

/**
 * Find out whether the first save of a draft made from a published entry would overwrite someone
 * else’s change. The new branch starts from the latest commit, while the entry is written from the
 * draft, so a change made to the configured branch since the draft was opened would be undone by
 * publishing the pull request. That’s checked like a save without the workflow. If someone has
 * started a draft of the same entry meanwhile, the save goes onto its pull request instead, so the
 * draft is compared with the version there.
 * @param {EntryDraft} draft Draft of an existing entry that had no pull request when opened.
 * @returns {Promise<EntryConflict | undefined>} The conflict, if any.
 */
const detectFirstSaveConflict = async (draft) => {
  // This also checks the repository, which can be what lists the other pull request
  const conflict = await detectEntryConflict(draft);
  const current = getUnpublishedEntryByDraft(draft);

  return current ? compareWithPullRequest(draft, current) : conflict;
};

/**
 * Find out whether saving the given workflow draft would overwrite someone else’s change. An
 * entry’s branch is named after the entry, not the editor, so two people working on the same entry
 * share it, and a save goes on top of whatever the branch holds — including a commit made from
 * another tab, from the Git service, or by a colleague who opened the same entry.
 *
 * The branch head is a small request, and only a branch that has moved since this draft’s own last
 * commit costs the reload that reads the entry back. A new entry has nothing to overwrite. A
 * published entry without a pull request yet is checked against the configured branch, which also
 * brings the site data up to date. If the branch can’t be read, the comparison is skipped and the
 * commit that follows is left to fail on its own if the backend is really down.
 * @param {EntryDraft} draft Draft about to be saved.
 * @returns {Promise<EntryConflict | undefined>} The conflict, if any.
 */
export const detectWorkflowConflict = async (draft) => {
  const { isNew, originalEntry, collectionName, fileName } = draft;

  if (isNew || !originalEntry) {
    return undefined;
  }

  const pullRequest = getEntryPullRequest(originalEntry);

  if (!pullRequest) {
    return detectFirstSaveConflict(draft);
  }

  const { branch, headSHA } = pullRequest;
  const workflow = backend.current?.workflow;

  // Without a head on record there’s nothing to compare, so the save goes ahead rather than
  // reporting a conflict it can’t describe
  if (!branch || !headSHA || !workflow) {
    return undefined;
  }

  /** @type {string | undefined} */
  let head;

  try {
    head = await workflow.fetchBranchHead(branch);
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to check the workflow branch for changes.', ex);

    return undefined;
  }

  if (head === headSHA) {
    return undefined;
  }

  // The branch has moved, or gone, so read the pull requests again. A failure leaves the stores as
  // they were, and the comparison below with nothing to report
  try {
    // A reload already in flight may have listed the pull requests before the branch moved
    await reloadUnpublishedEntries({ fresh: true });
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to reload the unpublished entries.', ex);
  }

  // A branch that’s gone is what a pull request merged or closed outside the CMS leaves behind. The
  // reload has taken the pull request off the store, so the save starts a new one rather than
  // failing on the missing branch, and there’s nothing on the branch to save over
  if (!head) {
    return undefined;
  }

  const current = getUnpublishedEntryByDraft({ collectionName, fileName, originalEntry });

  return compareWithPullRequest(draft, current);
};
