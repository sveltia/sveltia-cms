import { _ } from '@sveltia/i18n';

/**
 * Error thrown when the service has refused to renew the user’s access token, so they have to sign
 * in again, as opposed to a refresh that has failed over something passing.
 */
export class TokenRefreshRefusedError extends Error {
  /**
   * Create an error.
   */
  constructor() {
    const message = _('sign_in_error.TOKEN_REFRESH_FAILED');

    super(message, { cause: { message } });
  }
}
