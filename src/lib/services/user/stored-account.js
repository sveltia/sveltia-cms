/**
 * The signed-in user stored in the browser, which all the tabs share. A tab keeps the account it
 * has signed in with in memory, so it has to check the stored one before writing, or it would bring
 * back a session that has ended in another tab.
 */

import { isObject } from '@sveltia/utils/object';
import { LocalStorage } from '@sveltia/utils/storage';

import { USER_STORAGE_KEY } from '$lib/services/user/constants';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { User } from '$lib/types/private';
 */

/**
 * Check whether two users may be signed in to the same host. A user stored before the host was
 * recorded may be.
 * @param {Record<string, any>} a User.
 * @param {Record<string, any>} b Another user.
 * @returns {boolean} Result.
 */
const isSameHost = (a, b) => !a.apiOrigin || !b.apiOrigin || a.apiOrigin === b.apiOrigin;

/**
 * Check whether two users are the same account. The ID tells them apart, so a user renamed on the
 * host is still the same one. A Sveltia CMS Additions account has no ID here, so the username does.
 * @param {Record<string, any>} a User.
 * @param {Record<string, any>} b Another user.
 * @returns {boolean} Result.
 */
export const isSameAccount = (a, b) => {
  if (a.backendName !== b.backendName || !isSameHost(a, b)) {
    return false;
  }

  const hasIdA = a.id !== undefined && a.id !== null;
  const hasIdB = b.id !== undefined && b.id !== null;

  if (hasIdA || hasIdB) {
    return hasIdA && hasIdB && a.id === b.id;
  }

  return a.login === b.login;
};

/**
 * Check whether the stored value was left by an explicit sign-out.
 * @param {any} stored Stored value.
 * @returns {boolean} Result.
 */
export const isSignedOutMarker = (stored) => isObject(stored) && stored.signedOut === true;

/**
 * Check whether the session of the given account has ended elsewhere: the user has signed out, or
 * another account of the same backend and host has signed in. Another backend or host, which may be
 * another CMS install on this origin, an empty object, and the user stored without a token while a
 * sign-in popup is open don’t end the session.
 * @param {any} stored Stored value.
 * @param {User} account Signed-in user.
 * @returns {boolean} Result.
 */
export const isSessionEnded = (stored, account) =>
  isSignedOutMarker(stored) ||
  (isObject(stored) &&
    isNonEmptyString(stored.token) &&
    stored.backendName === account.backendName &&
    isSameHost(stored, account) &&
    !isSameAccount(stored, account));

/**
 * Read the stored user.
 * @returns {Promise<any>} Stored value, or `undefined` if the storage can’t be read.
 */
export const readStoredUser = async () => {
  try {
    return await LocalStorage.get(USER_STORAGE_KEY);
  } catch {
    return undefined;
  }
};

/**
 * Check whether the session of the given account has ended elsewhere. See {@link isSessionEnded}.
 * @param {User} account Signed-in user.
 * @returns {Promise<boolean>} Result. `false` if the storage can’t be read.
 */
export const isSessionEndedInStorage = async (account) =>
  isSessionEnded(await readStoredUser(), account);

/**
 * Check whether the stored value is the user stored without a token while a sign-in popup is open,
 * which stays if the popup is closed.
 * @param {any} stored Stored value.
 * @param {User} account Signed-in user.
 * @returns {boolean} Result. `false` for another backend.
 */
const isSignInStub = (stored, account) =>
  stored.backendName === account.backendName && !stored.token;

/**
 * Save changes to the signed-in user, but only if the storage still holds the same account, or if a
 * sign-in popup has stored a user without a token over it.
 * @param {User} account Signed-in user.
 */
export const updateStoredAccount = async (account) => {
  try {
    const stored = await LocalStorage.get(USER_STORAGE_KEY);

    if (
      isObject(stored) &&
      !isSignedOutMarker(stored) &&
      (isSameAccount(stored, account) || isSignInStub(stored, account))
    ) {
      await LocalStorage.set(USER_STORAGE_KEY, account);
    }
  } catch {
    //
  }
};
