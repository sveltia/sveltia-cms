import { loadAdditions } from '$lib/services/app/additions';
import {
  signInToBackend,
  signOut as signOutFromBackend,
} from '$lib/services/backends/git/shared/auth';

/**
 * @import { AuthTokens, SignInOptions, User } from '$lib/types/private';
 */

/**
 * Create the sign-in and sign-out of a Git backend, which hand over to Sveltia CMS Additions when
 * it’s enabled: the service then signs the user in and hands out the token for the Git host.
 * @param {(tokens: AuthTokens) => Promise<User>} getUserProfile Get the user’s profile on the
 * Git host, for signing in to it directly.
 * @returns {{ signIn: (options: SignInOptions) => Promise<User | void>, signOut: () =>
 * Promise<void> }} Functions.
 */
export const createSignInFunctions = (getUserProfile) => ({
  /**
   * Sign in with the Git host’s API, or with Sveltia CMS Additions when it’s enabled.
   * @param {SignInOptions} options Options.
   * @returns {Promise<User | void>} User info, or nothing when finishing PKCE auth flow in a popup,
   * the sign-in flow cannot be started, or a Sveltia CMS Additions user must change their
   * password.
   * @throws {Error} When there was an authentication error.
   */
  signIn: async (options) => {
    const additions = await loadAdditions();

    return additions
      ? additions.signInWithAdditions(options)
      : signInToBackend({ options, getUserProfile });
  },
  /**
   * Sign out. With Sveltia CMS Additions, this ends the session there, revoking its token.
   * @returns {Promise<void>}
   */
  signOut: async () => {
    const additions = await loadAdditions();

    return additions ? additions.signOutFromAdditions() : signOutFromBackend();
  },
});
