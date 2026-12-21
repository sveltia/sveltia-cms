import { _ } from '@sveltia/i18n';

import { offline, offlineNoticeDismissed } from '$lib/services/app/connectivity';
import { backend } from '$lib/services/backends';
import { offlineSessionStatus } from '$lib/services/backends/offline-session';

/**
 * What the notice about the connection says and offers.
 * @typedef {object} OfflineNotice
 * @property {'info' | 'warning'} status Infobar status.
 * @property {string} message Localized message.
 * @property {boolean} dismissible Whether the user can dismiss the notice.
 * @property {boolean} canRetry Whether to offer to resume the session again.
 */

/**
 * Get the notice to show about the connection, if any: while the browser is offline, unless the
 * user has dismissed it, and then until a session started offline has been resumed, as nothing can
 * be saved yet.
 * @returns {OfflineNotice | undefined} Notice, or `undefined` if there’s nothing to tell.
 */
export const getOfflineNotice = () => {
  const { current: sessionStatus } = offlineSessionStatus;
  const { isGit, label: service } = backend.current ?? {};

  if (!offline.current) {
    if (sessionStatus === 'none') {
      return undefined;
    }

    const failed = sessionStatus === 'failed';

    return {
      status: failed ? 'warning' : 'info',
      message: _(`offline_notice.${failed ? 'failed' : 'resuming'}`, { values: { service } }),
      dismissible: false,
      canRetry: failed,
    };
  }

  if (offlineNoticeDismissed.current) {
    return undefined;
  }

  /** @type {'cached' | 'remote' | 'local'} */
  let key = 'cached';

  if (sessionStatus === 'none') {
    // The local and test backends save the changes to the device
    key = isGit ? 'remote' : 'local';
  }

  return {
    status: 'warning',
    message: _(`offline_notice.${key}`),
    dismissible: true,
    canRetry: false,
  };
};
