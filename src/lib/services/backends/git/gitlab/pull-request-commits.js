/*
 * Listing the commits of a GitLab merge request.
 */

import { getMergeRequestPath } from '$lib/services/backends/git/gitlab/merge-requests';
import { repository } from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import {
  targetsBaseBranch,
  toPullRequestCommit,
} from '$lib/services/backends/git/shared/pull-request-commits';
import { readNumberedPages } from '$lib/services/utils/paging';

/**
 * @import { PullRequestCommitList, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Number of commits read per page, the most the API allows.
 */
const PAGE_SIZE = 100;
/**
 * Most pages of commits to read.
 */
const MAX_PAGES = 30;

/**
 * List the commits up to the first empty page. A page with fewer commits than asked for isn’t taken
 * for the last one, as an instance or a proxy could return smaller pages, and a list cut short
 * mustn’t pass for a complete one: it’s what tells whether the user is reviewing their own work.
 * @param {string} path Request path of the merge request.
 * @returns {Promise<{ results: Record<string, any>[], complete: boolean }>} Commits, and whether
 * the last page has been reached.
 */
const fetchCommitPages = (path) =>
  readNumberedPages(
    (page) =>
      /** @type {Promise<Record<string, any>[]>} */ (
        fetchAPI(`${path}/commits?per_page=${PAGE_SIZE}&page=${page}`)
      ),
    // Only an empty page holds fewer than one commit
    { pageSize: 1, maxPages: MAX_PAGES, delay: 0 },
  );

/**
 * List the commits of a merge request that aren’t on its target branch. GitLab updates them in the
 * background after a push, along with the head commit of the merge request.
 * @param {WorkflowPullRequest} mergeRequest Merge request.
 * @returns {Promise<PullRequestCommitList>} Commits.
 * @see https://docs.gitlab.com/api/merge_requests/#get-single-merge-request-commits
 */
export const fetchPullRequestCommits = async ({ number }) => {
  const path = getMergeRequestPath(number);

  const [item, { results, complete }] = await Promise.all([
    /** @type {Promise<Record<string, any>>} */ (fetchAPI(path)),
    fetchCommitPages(path),
  ]);

  return {
    headSHA: item.sha,
    commits: results.map((commit) =>
      toPullRequestCommit({
        sha: commit.id,
        authorName: commit.author_name,
        authorEmail: commit.author_email,
        message: commit.message,
      }),
    ),
    complete: targetsBaseBranch(item.target_branch, repository) && complete,
  };
};
