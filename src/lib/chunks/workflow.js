/**
 * Entry point of the `workflow` chunk, built separately from the main bundle and loaded on demand,
 * as only a site with Editorial Workflow enabled needs it: the pull request handling of the GitHub
 * backend, which the service exposes through `getLazyWorkflowService()`, the operations on the
 * unpublished entries, which `operations.js` calls, the workflow page, which `PageLoader`
 * renders, and the Review dialog and panel of the entry editor.
 * The Gitea/Forgejo and GitLab backends keep their pull request handling in their own
 * chunks. The modules it shares with the rest of the app come from the main bundle, see
 * `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=workflow';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { default as githubWorkflow } from '$lib/services/backends/git/github/workflow';
export { default as ReviewDialog } from '$lib/components/workflow/reviews/review-dialog.svelte';
export { default as ReviewPanelBody } from '$lib/components/workflow/reviews/review-panel-body.svelte';
export { default as WorkflowPage } from '$lib/components/workflow/workflow-page.svelte';
export {
  checkForWorkflowChanges,
  loadUnpublishedEntries,
  reloadUnpublishedEntries,
} from '$lib/services/workflow/load';
export {
  discardAssetRequest,
  publishAssetRequest,
  saveAssetRequest,
} from '$lib/services/workflow/asset-requests';
export { syncChangeSetRequest } from '$lib/services/workflow/change-sets';
export { prepareScheduledPublish } from '$lib/services/workflow/prepare-schedule';
export { publishReviewedEntry, publishWorkflowEntry } from '$lib/services/workflow/publish';
export { loadReviewActivity } from '$lib/services/workflow/reviews/load';
export {
  addComment as addReviewComment,
  fetchReviewerCandidates,
  replyToComment,
  replyToThread,
  resolveComment,
  resolveThread,
  setReviewerRequest,
  submitEntryReview,
  submitRequestReview,
} from '$lib/services/workflow/reviews/submit';
export {
  deleteWorkflowEntries,
  discardWorkflowEntries,
  discardWorkflowEntry,
} from '$lib/services/workflow/removal';
export { buildRenameChanges } from '$lib/services/workflow/rename-changes';
export { saveWorkflowChanges } from '$lib/services/workflow/save';
export { updateWorkflowStatus } from '$lib/services/workflow/status';

registerChunkStrings(strings);
