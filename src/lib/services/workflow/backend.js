import { createLazyMethods } from '$lib/services/api/lazy-module';
import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 * @import { WorkflowBackendService } from '$lib/types/private';
 */

/**
 * @typedef {typeof import('$lib/chunks/workflow')} WorkflowServices
 */

/**
 * Methods of a {@link WorkflowBackendService}.
 * @type {(keyof WorkflowBackendService)[]}
 */
const WORKFLOW_METHOD_NAMES = [
  'fetchPullRequests',
  'savePullRequest',
  'updateStatus',
  'approve',
  'withdrawApproval',
  'fetchBranchHead',
  'fetchMergeState',
  'fetchUnchangedPaths',
  'fetchPullRequestCommits',
  'publish',
  'discard',
  'createBranch',
  'openRequest',
  'deleteBranch',
  'fetchReviewStates',
  'fetchReviewActivity',
  'submitReview',
  'addReviewComment',
  'replyToThread',
  'resolveThread',
  'fetchReviewerCandidates',
  'setReviewerRequest',
];

/**
 * Loader of the `workflow` chunk, which holds the pull request handling of the backends bundled
 * with the app and the workflow page. Most sites don’t enable Editorial Workflow, so it’s only
 * fetched when it’s first needed, e.g. when the pull requests are listed after signing in.
 * @type {LazyModule<WorkflowServices>}
 */
export const workflowServices = createChunkModule('workflow');

/**
 * Get the Editorial Workflow implementation of a backend, whose methods load the `workflow` chunk
 * before calling their counterparts there, with the same arguments.
 * @param {'githubWorkflow'} name Name of the implementation in the chunk.
 * @returns {WorkflowBackendService} Implementation.
 */
export const getLazyWorkflowService = (name) =>
  /** @type {WorkflowBackendService} */ (
    createLazyMethods(workflowServices, (module) => module[name], WORKFLOW_METHOD_NAMES)
  );
