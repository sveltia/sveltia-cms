import { getUserProfile } from '$lib/services/backends/git/gitea/user';
import { createSignInFunctions } from '$lib/services/backends/git/shared/additions-auth';

/**
 * Get the URL of the page for creating a new Personal Access Token (PAT) on Gitea/Forgejo.
 * @param {string} instanceURL Base URL of the Gitea/Forgejo instance, e.g. `https://gitea.com` or
 * `https://example.com/gitea` for a self-hosted one under a subpath.
 * @returns {string} URL to create a new PAT.
 */
export const getTokenPageURL = (instanceURL) => `${instanceURL}/user/settings/applications`;

export const { signIn, signOut } = createSignInFunctions(getUserProfile);
