import { user } from '$lib/services/user/account.svelte';

/**
 * @import { WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Check whether the signed-in user is the author of the given pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {boolean} Result. `false` if the Git service doesn’t tell who the author is.
 */
export const isPullRequestAuthor = ({ author }) =>
  !!author?.login && author.login === user.account?.login;
