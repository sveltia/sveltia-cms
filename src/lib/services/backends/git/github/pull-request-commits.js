/*
 * Listing the commits of a GitHub pull request.
 */

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { repository } from '$lib/services/backends/git/github/repository';
import { fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { toPullRequestCommit } from '$lib/services/backends/git/shared/pull-request-commits';

/**
 * @import { PullRequestCommitList, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Most commits GitHub lists for a pull request. A list that reaches it may have been cut short.
 * @see https://docs.github.com/en/rest/pulls/pulls#list-commits-on-a-pull-request
 */
const MAX_COMMITS = 250;
/**
 * Number of commits read per query, the most the API allows.
 */
const PAGE_SIZE = 100;

const COMMITS_QUERY = `
  query($owner: String!, $repo: String!, $number: Int!, $cursor: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        baseRefName
        headRefOid
        commits(first: ${PAGE_SIZE}, after: $cursor) {
          totalCount
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            commit {
              oid
              message
              author {
                name
                email
              }
            }
          }
        }
      }
    }
  }
`;

/**
 * List the commits of a pull request that aren’t on its base branch.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<PullRequestCommitList>} Commits.
 * @see https://docs.github.com/en/graphql/reference/pulls
 */
export const fetchPullRequestCommits = async ({ number }) => {
  /** @type {PullRequestCommitList['commits']} */
  const commits = [];
  /** @type {string | undefined} */
  let cursor;
  /** @type {Record<string, any>} */
  let pullRequest;
  /** @type {string | undefined} */
  let headSHA;
  let moved = false;

  do {
    ({
      repository: { pullRequest },
      // eslint-disable-next-line no-await-in-loop
    } = await fetchGraphQL(COMMITS_QUERY, { number, cursor }));

    // A push between two pages leaves a list of neither head
    moved ||= headSHA !== undefined && headSHA !== pullRequest.headRefOid;
    headSHA = pullRequest.headRefOid;

    commits.push(
      ...pullRequest.commits.nodes.map((/** @type {any} */ { commit }) =>
        toPullRequestCommit({
          sha: commit.oid,
          authorName: commit.author?.name,
          authorEmail: commit.author?.email,
          message: commit.message,
        }),
      ),
    );

    cursor = pullRequest.commits.pageInfo.endCursor;
  } while (pullRequest.commits.pageInfo.hasNextPage && commits.length < MAX_COMMITS);

  const { totalCount, pageInfo } = pullRequest.commits;

  return {
    headSHA: moved ? undefined : headSHA,
    commits,
    // A pull request moved to another target branch lists what that branch lacks, which can leave
    // out commits the configured branch doesn’t have
    complete:
      pullRequest.baseRefName === getBaseBranch(repository) &&
      !pageInfo.hasNextPage &&
      totalCount < MAX_COMMITS &&
      commits.length === totalCount,
  };
};
