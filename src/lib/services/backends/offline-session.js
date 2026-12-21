import { NetworkError } from '$lib/services/utils/networking';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * State of a session started offline, from the files cached the last time, with the cached user
 * taken at their word:
 * - `none`: the session isn’t one, or no longer is.
 * - `offline`: nothing has been checked with the Git service yet.
 * - `resuming`: the user is being verified and the site data brought up to date.
 * - `failed`: the Git service couldn’t be reached, though the browser is online.
 * @typedef {'none' | 'offline' | 'resuming' | 'failed'} OfflineSessionStatus
 */

/**
 * Status of the offline session. Nothing can be committed while there is one.
 * @type {{ current: OfflineSessionStatus }}
 */
export const offlineSessionStatus = createRawState('none');

/**
 * Function that resumes the session, set by {@link startOfflineSession}.
 * @type {(() => Promise<boolean>) | undefined}
 */
let resume;
/**
 * The attempt to resume the session in progress, if any.
 * @type {Promise<boolean> | undefined}
 */
let pendingResume;

/**
 * Mark the session as one started offline.
 * @param {() => Promise<boolean>} resumeSession Function that verifies the user and brings the site
 * data up to date, then leaves the status as `none`, or as `failed` if the Git service couldn’t be
 * reached. It tells whether the user can carry on, which they can’t once refused or signed out.
 */
export const startOfflineSession = (resumeSession) => {
  resume = resumeSession;
  offlineSessionStatus.current = 'offline';
};

/**
 * Forget the offline session, e.g. when the user signs out.
 */
export const endOfflineSession = () => {
  resume = undefined;
  offlineSessionStatus.current = 'none';
};

/**
 * Resume the session, if it was started offline. A second call gets the attempt in progress.
 * @returns {Promise<boolean>} Whether the user and the site data have been verified.
 */
export const resumeOfflineSession = async () => {
  if (offlineSessionStatus.current === 'none') {
    return true;
  }

  if (!pendingResume) {
    offlineSessionStatus.current = 'resuming';
    pendingResume = /** @type {() => Promise<boolean>} */ (resume)().finally(() => {
      pendingResume = undefined;
    });
  }

  return pendingResume;
};

/**
 * Make sure the user and the site data have been verified before something is committed, resuming
 * the session first if it was started offline.
 * @returns {Promise<void>}
 * @throws {NetworkError} When the Git service still can’t be reached, or the user has been refused
 * or has signed out in the meantime.
 */
export const ensureVerifiedSession = async () => {
  if (!(await resumeOfflineSession())) {
    throw new NetworkError('The session has been started offline.');
  }
};
