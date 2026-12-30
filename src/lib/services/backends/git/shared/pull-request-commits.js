/*
 * What the Git backends share to list the commits of a pull request.
 */

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { getBotCoAuthors } from '$lib/services/utils/commit-author';

/**
 * @import { PullRequestCommitList } from '$lib/types/private';
 */

/**
 * Get a commit of a pull request from its author and message. Everyone credited counts, as it’s
 * what tells whether the user is reviewing their own work, so a line added to the message can’t
 * hide the person the commit was made for.
 * @param {object} args Arguments.
 * @param {string} args.sha Commit SHA.
 * @param {string | null | undefined} args.authorName Author name.
 * @param {string | null | undefined} args.authorEmail Author email address.
 * @param {string | null | undefined} args.message Commit message.
 * @returns {PullRequestCommitList['commits'][number]} Commit.
 */
export const toPullRequestCommit = ({ sha, authorName, authorEmail, message }) => ({
  sha,
  authorEmails: [
    authorEmail,
    ...getBotCoAuthors({ name: authorName }, message).map(({ email }) => email),
  ].flatMap((email) => (email ? [email] : [])),
});

/**
 * Check whether a pull request still goes to the branch the CMS is configured with. A pull request
 * moved to another target branch lists what that branch lacks, which can leave out commits the
 * configured branch doesn’t have. A branch that isn’t known doesn’t count as the configured one.
 * @param {string | undefined} targetBranch Target branch of the pull request.
 * @param {{ branch?: string, baseBranch?: string }} repository Repository info.
 * @returns {boolean} Result.
 */
export const targetsBaseBranch = (targetBranch, repository) =>
  !!targetBranch && targetBranch === getBaseBranch(repository);
