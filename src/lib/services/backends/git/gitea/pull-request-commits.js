/*
 * Listing the commits of a Gitea/Forgejo pull request.
 */

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchPages } from '$lib/services/backends/git/gitea/api';
import { repository } from '$lib/services/backends/git/gitea/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { toPullRequestCommit } from '$lib/services/backends/git/shared/pull-request-commits';
import { getPullRequestPath } from '$lib/services/backends/git/shared/repository';

/**
 * @import { PullRequestCommitList, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * List the commits of a pull request that aren’t on its base branch.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<PullRequestCommitList>} Commits.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetPullRequestCommits
 */
export const fetchPullRequestCommits = async ({ number }) => {
  const path = getPullRequestPath(repository, number);

  const [item, { items, complete }] = await Promise.all([
    /** @type {Promise<Record<string, any>>} */ (fetchAPI(path)),
    // The signatures and files of the commits aren’t needed, and take the instance long to read
    fetchPages(`${path}/commits?verification=false&files=false`),
  ]);

  return {
    headSHA: item.head?.sha,
    commits: items.map(({ sha, commit }) =>
      toPullRequestCommit({
        sha,
        authorName: commit?.author?.name,
        authorEmail: commit?.author?.email,
        message: commit?.message,
      }),
    ),
    // A pull request moved to another target branch lists what that branch lacks, which can leave
    // out commits the configured branch doesn’t have
    complete: item.base?.ref === getBaseBranch(repository) && complete,
  };
};
