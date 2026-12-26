/**
 * @import { User } from '$lib/types/private';
 */

/**
 * Names of the backends that have no account: whoever uses the browser is the same user.
 * @type {string[]}
 */
const NO_ACCOUNT_BACKEND_NAMES = ['local', 'test-repo'];

/**
 * Get the key that keeps the data a user leaves in the browser, such as the draft backups, apart
 * from that of anyone else signing in to the same repository. It’s made from an ID that doesn’t
 * change, never from a token or email address, as it ends up in the name of an IndexedDB store.
 * @param {User | null | undefined} account Signed-in user.
 * @returns {string | undefined} Key, or `undefined` if nobody is signed in or who it is isn’t known
 * yet, e.g. with the user cached while a sign-in popup is open. Nothing is read or stored then.
 */
export const getUserScope = (account) => {
  if (!account) {
    return undefined;
  }

  const { backendName, additionsUserId, role, id, login } = account;

  if (NO_ACCOUNT_BACKEND_NAMES.includes(backendName)) {
    return 'local';
  }

  // A Sveltia CMS Additions user has a role. One cached by an earlier version has no ID, which is
  // only known once the session has been verified
  if (role) {
    return additionsUserId ? `additions-${encodeURIComponent(additionsUserId)}` : undefined;
  }

  // A service that leaves out the ID, or gives an empty one, mustn’t put everyone in the same store
  if ((typeof id === 'number' && id > 0) || (typeof id === 'string' && id !== '')) {
    return `id-${encodeURIComponent(id)}`;
  }

  return login ? `login-${encodeURIComponent(login)}` : undefined;
};
