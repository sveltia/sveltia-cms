import { getUserProfile } from '$lib/services/backends/git/gitlab/user';
import { createSignInFunctions } from '$lib/services/backends/git/shared/additions-auth';

/**
 * Get the URL of the page for creating a new Personal Access Token (PAT) on GitLab.
 * @param {string} instanceURL Base URL of the GitLab instance, e.g. `https://gitlab.com` or
 * `https://example.com/gitlab` for a self-hosted one under a subpath.
 * @returns {string} URL to create a new PAT.
 * @see https://docs.gitlab.com/user/profile/personal_access_tokens/
 */
export const getTokenPageURL = (instanceURL) => {
  const params = new URLSearchParams({
    name: 'Sveltia CMS',
    scopes: 'api,read_user',
  });

  return `${instanceURL}/-/user_settings/personal_access_tokens?${params}`;
};

export const { signIn, signOut } = createSignInFunctions(getUserProfile);
