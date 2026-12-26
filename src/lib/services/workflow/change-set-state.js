import { createRawState } from '$lib/services/utils/state.svelte';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

/**
 * @import { WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Open pull requests of the change sets, on the site and base branch being worked on.
 * @type {{ current: WorkflowPullRequest[] }}
 */
export const changeSetRequests = createRawState([]);

/**
 * Find the pull request of a change set.
 * @param {string} branch Branch of the set.
 * @returns {WorkflowPullRequest | undefined} Pull request, if it’s open.
 */
export const findChangeSetRequest = (branch) =>
  changeSetRequests.current.find((r) => r.branch === branch);

/**
 * Head of the change set being worked on as the user has seen it, which publishing and approving
 * are held to. A commit made here advances it; one made elsewhere takes a reload to be seen.
 * @type {{ current: string | undefined }}
 */
export const reviewedHead = createRawState();

/**
 * Heads the user has seen before the current one, which a listing that trails the branch still
 * reports.
 * @type {Set<string>}
 */
const earlierHeads = new Set();

/**
 * Take the given commit as the head of the change set the user has seen.
 * @param {string} sha Commit SHA.
 */
export const markHeadSeen = (sha) => {
  if (reviewedHead.current) {
    earlierHeads.add(reviewedHead.current);
  }

  reviewedHead.current = sha;
};

/**
 * Forget what has been seen of the change set, e.g. on signing out.
 */
export const resetSeenHeads = () => {
  earlierHeads.clear();
  reviewedHead.current = undefined;
};

/**
 * Check whether the pull request of the change set being worked on has moved on from what the user
 * has seen.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {boolean} Result.
 */
export const hasUnseenChanges = ({ headSHA }) =>
  !!reviewedHead.current &&
  headSHA !== reviewedHead.current &&
  !earlierHeads.has(/** @type {string} */ (headSHA));

/**
 * Prefix of the local storage keys marking a change set committed to here, whose pull request is
 * yet to be seen, and opened again if that has failed.
 */
const COMMIT_KEY_PREFIX = 'sveltia-cms.change-set-commit:';

/**
 * Remember that a change set has been committed to.
 * @param {string} branch Branch of the set.
 */
export const saveChangeSetCommit = (branch) => {
  try {
    globalThis.localStorage?.setItem(`${COMMIT_KEY_PREFIX}${branch}`, 'true');
  } catch {
    // Opening the pull request is then not retried
  }
};

/**
 * Forget the commits to a change set, once its pull request is known to have been opened. One that
 * is merged or closed later isn’t opened again.
 * @param {string} branch Branch of the set.
 */
export const clearChangeSetCommit = (branch) => {
  try {
    globalThis.localStorage?.removeItem(`${COMMIT_KEY_PREFIX}${branch}`);
  } catch {
    // Nothing has been saved either
  }
};

/**
 * Check whether a change set has been committed to in this browser.
 * @param {string} branch Branch of the set.
 * @returns {boolean} Result.
 */
export const hasChangeSetCommit = (branch) => {
  try {
    return !!globalThis.localStorage?.getItem(`${COMMIT_KEY_PREFIX}${branch}`);
  } catch {
    return false;
  }
};

/**
 * Prefix of the local storage keys holding the name of a change set until its pull request, whose
 * title it becomes, is open.
 */
const NAME_KEY_PREFIX = 'sveltia-cms.change-set:';

/**
 * Remember the name of a change set.
 * @param {string} branch Branch of the set.
 * @param {string} name Name.
 */
export const saveChangeSetName = (branch, name) => {
  try {
    globalThis.localStorage?.setItem(`${NAME_KEY_PREFIX}${branch}`, name);
  } catch {
    // The title is then made from the branch name
  }
};

/**
 * Get the name of a change set: the title of its pull request, or else the name it was created
 * with, or the ID in its branch name. An Open Authoring contributor’s set is listed without a pull
 * request, with the message of its last commit as the title, so that title is left out.
 * @param {string} branch Branch of the set.
 * @returns {string} Name.
 */
export const getChangeSetName = (branch) => {
  const request = findChangeSetRequest(branch);

  if (request && (request.number !== undefined || !openAuthoring.current)) {
    return request.title;
  }

  let name;

  try {
    name = globalThis.localStorage?.getItem(`${NAME_KEY_PREFIX}${branch}`);
  } catch {
    //
  }

  return name || branch.slice(branch.lastIndexOf('/') + 1);
};
