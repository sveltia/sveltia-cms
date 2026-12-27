/*
 * How the signed-in user appears on a pull request. With Sveltia CMS Additions, a user without a
 * linked Git account posts through a shared bot account, which the Git service takes for the
 * reviewer and often for the author of the pull request.
 */

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { user } from '$lib/services/user/account.svelte';

/**
 * @import { ReviewSignature } from '$lib/services/workflow/reviews/records';
 */

/**
 * Check whether what the signed-in user posts comes from the bot account of Sveltia CMS Additions.
 * @returns {boolean} Result.
 */
export const isBotSession = () => isAdditionsEnabled() && !user.account?.ownGitToken;

/**
 * Get who to record as the reviewer of a review posted through the bot account. The email address
 * is never used, as the record is published on the Git service.
 * @returns {ReviewSignature | undefined} Signature, or `undefined` for a session of their own.
 */
export const getReviewSignature = () => {
  if (!isBotSession()) {
    return undefined;
  }

  const { commitAuthor, name, login } = user.account ?? {};
  const displayName = commitAuthor?.name || name || login || 'Unknown user';

  return { name: displayName, login: login || displayName };
};

/**
 * Check whether a commit is the signed-in user’s, going by the email address of its author. This is
 * how a user posting through the bot account is told apart from the author of a pull request.
 * @param {string | undefined} email Email address of the commit author.
 * @returns {boolean} Result.
 */
export const isOwnCommitEmail = (email) => {
  const own = user.account?.commitAuthor?.email || user.account?.email;

  return !!email && !!own && email.toLowerCase() === own.toLowerCase();
};
