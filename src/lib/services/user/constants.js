/**
 * Local storage key of the signed-in user.
 */
export const USER_STORAGE_KEY = 'sveltia-cms.user';

/**
 * Local storage keys of the signed-in user written by Netlify/Decap CMS. The CMS reads these for
 * backward compatibility, so they have to be removed along with its own key.
 * @type {string[]}
 */
export const LEGACY_USER_STORAGE_KEYS = ['decap-cms-user', 'netlify-cms-user'];

/**
 * Value stored under {@link USER_STORAGE_KEY} by an explicit sign-out, which tells the other tabs
 * to end their sessions. Clearing the cached user for any other reason, e.g. a repository the user
 * can’t access, stores an empty object instead, which they ignore, as several CMS installs may
 * share an origin.
 */
export const SIGNED_OUT_USER = Object.freeze({ signedOut: true });
