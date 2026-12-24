import { _ } from '@sveltia/i18n';

import { isSquashMergeEnabled } from '$lib/services/backends/git/shared/workflow';
import { getWorkflowErrorMessage } from '$lib/services/workflow/errors';
import { isReviewedExternally } from '$lib/services/workflow/external-review';
import { getUnmovedEntry } from '$lib/services/workflow/recheck';
import { getWorkflowService } from '$lib/services/workflow/service';
import { updateWorkflowStatus } from '$lib/services/workflow/status';
import { canPublish } from '$lib/services/workflow/validate';
import { verifyReviewedEntry } from '$lib/services/workflow/verify-entry';

/**
 * @import { Entry, EntryDraft, UnpublishedEntry, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Get an entry ready to be published later, or a pending deletion ready to be carried out, at a
 * time scheduled with Sveltia CMS Additions, which then merges its pull request pinned to the
 * commit checked here. The checks are the ones made right before publishing, as the service
 * doesn’t read content: the entry has to be the version the user has reviewed, and the pull request
 * must hold nothing the CMS doesn’t show. An entry in the drafting stage is marked ready, as for
 * publishing, since the Git service won’t merge a draft pull request. The publish and unpublish
 * event hooks can’t fire, as no browser is involved at that time.
 * @param {UnpublishedEntry} entry Entry from the store.
 * @param {Entry | undefined} reviewed Version of the entry the user has reviewed. See
 * `publishReviewedEntry()` in `publish.js`.
 * @param {object} [options] Options.
 * @param {EntryDraft | null} [options.draft] Draft open in the editor, if any, to show what’s
 * missing in.
 * @returns {Promise<{ pullRequest: WorkflowPullRequest, mergeMethod: 'merge' | 'squash',
 * action: 'publish' | 'delete' }>} Pull request as checked, whose head commit is the one to merge,
 * how to merge it, as the `squash_merges` option says, and whether merging it publishes or deletes
 * the entry.
 * @throws {Error} When the entry can’t be published, e.g. it comes from a fork or is reviewed
 * externally, or the checks fail.
 */
export const prepareScheduledPublish = async (entry, reviewed, { draft } = {}) => {
  const { pullRequest, status } = entry.workflow;

  // An entry reviewed externally is merged on the Git service only, now or later
  if (pullRequest.fork || pullRequest.number === undefined || isReviewedExternally(entry)) {
    throw new Error('This entry cannot be scheduled to be published.');
  }

  // A draft may have been saved with required fields left empty
  if (!(await canPublish({ entry, draft }))) {
    throw new Error('The entry is incomplete.', {
      cause: { message: _('workflow.publish_blocked') },
    });
  }

  const current = getUnmovedEntry(entry);

  if (!current) {
    throw new Error('The entry has changed while being checked.', {
      cause: { message: _('workflow.publishing_entry_failed') },
    });
  }

  try {
    await verifyReviewedEntry(
      getWorkflowService(),
      current,
      /** @type {UnpublishedEntry | undefined} */ (reviewed)?.workflow?.pullRequest.headSHA,
    );
  } catch (/** @type {any} */ ex) {
    // Said in the terms of a refused publish, which the scheduling form shows as is
    throw new Error('The entry cannot be scheduled to be published.', {
      cause: { message: getWorkflowErrorMessage(ex, 'workflow.publishing_entry_failed') },
    });
  }

  return {
    pullRequest:
      status === 'draft'
        ? (await updateWorkflowStatus(current, 'pending_publish')).workflow.pullRequest
        : current.workflow.pullRequest,
    mergeMethod: isSquashMergeEnabled() ? 'squash' : 'merge',
    // Publishing a removal is what deletes the entry
    action: status === 'pending_deletion' ? 'delete' : 'publish',
  };
};
