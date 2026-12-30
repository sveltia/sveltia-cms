import { LocalStorage } from '@sveltia/utils/storage';

import { USER_STORAGE_KEY } from '$lib/services/user/constants';
import { isSameAccount, updateStoredAccount } from '$lib/services/user/stored-account';

/**
 * @import { User } from '$lib/types/private';
 */

/**
 * @type {{ account: User | null | undefined }}
 */
export const user = $state({ account: undefined });

$effect.root(() => {
  /**
   * User persisted last, to tell a new session from a change to the current one.
   * @type {User | undefined}
   */
  let persisted;

  $effect(() => {
    // Taken right away, so that a change to any of the properties runs this again
    const _user = $state.snapshot(user.account);
    const previous = persisted;

    persisted = _user ?? undefined;

    (async () => {
      try {
        if (_user) {
          // A new session is stored as is. A change to the current one is only stored while it’s
          // still there, as the user may have signed out, or another one may have signed in, on
          // another tab
          if (previous && isSameAccount(previous, _user)) {
            await updateStoredAccount(_user);
          } else {
            await LocalStorage.set(USER_STORAGE_KEY, _user);
          }
        } else if (_user === null) {
          await LocalStorage.delete(USER_STORAGE_KEY);
        }
      } catch {
        //
      }
    })();
  });
});
