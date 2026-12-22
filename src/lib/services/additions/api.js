import { _ } from '@sveltia/i18n';

import { getAdditionsProviderLabel, getAdditionsURL } from '$lib/services/app/additions';
import { isSecureURL, NetworkError, sendRequest } from '$lib/services/utils/networking';
import { hasOrigin } from '$lib/services/utils/url';

/**
 * Client ID sent with a PKCE sign-in, through a provider or with a link sent by email. The service
 * doesn’t check it: it only lets the CMS use its existing OAuth code.
 */
export const CLIENT_ID = 'sveltia-cms';

/**
 * Provider-neutral error codes, which the service answers with for a Git host other than GitHub,
 * whose own codes predate them. Their messages name the host.
 */
const PROVIDER_ERROR_CODES = [
  'provider_error',
  'invalid_provider_login',
  'provider_user_not_found',
  'provider_account_taken',
  'rule_group_not_connected',
  'provider_not_set_up',
  'provider_sign_in_unavailable',
  'provider_access_required',
];

/**
 * Error codes of the connection to Gitea, Forgejo or GitLab the setup wizard and the
 * Administration page send, which tell the admin what to change.
 */
const CONNECTION_ERROR_CODES = [
  'invalid_url',
  'invalid_repository',
  'invalid_bot_credentials',
  'repository_not_found',
  'bot_is_admin',
  'bot_cannot_write',
  'bot_can_write',
  'same_bot',
  'provider_connection_exists',
  'tokens_pending',
  'invalid_token',
  'token_scope_missing',
  'token_cannot_write',
  'token_can_write',
  'token_is_maintainer',
  'project_not_found',
  'same_token',
];

/**
 * Error codes of signing in with a link sent by email, and of the email settings, which tell the
 * admin what to set up.
 */
const EMAIL_ERROR_CODES = [
  'invalid_grant',
  'invalid_email_code',
  'invalid_redirect_uri',
  'unknown_cms_page',
  'email_sign_in_unavailable',
  'invalid_email_sender',
  'email_unavailable',
  'no_email',
  'email_sender_not_verified',
  'email_recipient_not_allowed',
  'email_recipient_suppressed',
  'email_rate_limited',
  'email_send_failed',
  'email_api_key_rejected',
  'email_api_key_required',
  'invalid_email_api_key',
  'invalid_email_provider',
];

/**
 * Error codes answered with a message of another code, e.g. the code a sign-in through a provider
 * comes back with when the service isn’t connected to it yet, whose message names the Git host.
 * @type {Record<string, string>}
 */
const ERROR_CODE_ALIASES = { not_set_up: 'provider_not_set_up' };

/**
 * Error codes of the Sveltia CMS Additions API that have a localized message. Other errors fall
 * back to a generic message.
 */
const LOCALIZED_ERROR_CODES = [
  'unauthenticated',
  'wrong_admin_secret',
  'admin_secret_missing',
  'admin_secret_too_short',
  'admin_secret_weak',
  'wrong_previous_secret',
  'not_an_admin',
  'invalid_username',
  'last_admin',
  'cannot_disable_self',
  'cannot_delete_self',
  'username_taken',
  'email_taken',
  'invalid_name',
  'invalid_email',
  'invalid_domains',
  'current_origin_removed',
  'forbidden',
  'invalid_credentials',
  'invalid_credentials_input',
  'user_disabled',
  'too_many_attempts',
  'too_many_comments',
  'body_too_large',
  'wrong_password',
  'same_password',
  'data_key_locked',
  'data_key_changed',
  'not_configured',
  'origin_not_allowed',
  'github_app_missing',
  'invalid_private_key',
  'private_key_mismatch',
  'github_error',
  'invalid_github_login',
  'github_user_not_found',
  'github_account_taken',
  'invalid_rules',
  'invalid_rule_role',
  'rule_org_not_installed',
  'not_invited',
  'method_disabled',
  'access_denied',
  'github_app_not_set_up',
  'invalid_tenant_id',
  'invalid_tenant_name',
  'tenant_exists',
  ...PROVIDER_ERROR_CODES,
  ...CONNECTION_ERROR_CODES,
  ...EMAIL_ERROR_CODES,
];

/**
 * Get the localized message for an error returned by the API.
 * @param {string | undefined} _code Error code.
 * @param {string} [detail] Message the API gave, shown with the error of invalid credentials,
 * which can be about any of the values an admin saves.
 * @returns {string} Message.
 */
export const getErrorMessage = (_code, detail = '') => {
  const code = _code && (ERROR_CODE_ALIASES[_code] ?? _code);

  if (!code || !LOCALIZED_ERROR_CODES.includes(code)) {
    return _('additions.error.unexpected');
  }

  if (PROVIDER_ERROR_CODES.includes(code)) {
    return _(`additions.error.${code}`, { values: { provider: getAdditionsProviderLabel() } });
  }

  if (code === 'invalid_credentials_input') {
    // The service writes code in backticks, as in Markdown, which the message shows as text
    return detail
      ? _(`additions.error.${code}`, { values: { detail: detail.replaceAll('`', '') } })
      : _('additions.error.unexpected');
  }

  return _(`additions.error.${code}`);
};

/**
 * Send a request to the Sveltia CMS Additions API. An error carries the status and error code in
 * its `cause`, with a localized message the sign-in page shows, or `unreachable: true` if the
 * request couldn’t be sent at all. The request goes through `sendRequest()`, which refuses to send
 * the token over an insecure connection and sends a request without side effects again after a
 * transient error, while the API’s own error body is read here.
 * @param {string} path Path, e.g. `/v1/auth/session`.
 * @param {object} [options] Options.
 * @param {string} [options.method] HTTP method.
 * @param {Record<string, any>} [options.body] JSON body.
 * @param {string} [options.token] Session token.
 * @returns {Promise<any>} Parsed response.
 * @throws {Error} When the service can’t be reached or responds with an error.
 */
export const fetchAdditions = async (path, { method = 'GET', body, token } = {}) => {
  const url = `${getAdditionsURL()}${path}`;
  /** @type {Response} */
  let response;

  try {
    response = /** @type {Response} */ (
      await sendRequest(
        url,
        {
          method,
          headers: {
            Accept: 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          // Serialized by `sendRequest()`, which sets the content type
          ...(body ? { body: /** @type {any} */ (body) } : {}),
        },
        { responseType: 'raw' },
      )
    );
  } catch (/** @type {any} */ ex) {
    // `sendRequest()` refuses to send the token over plain HTTP, which is a configuration problem
    // rather than a network one
    const insecure = !!token && !isSecureURL(url);
    const ErrorClass = insecure ? Error : NetworkError;

    throw new ErrorClass('Sveltia CMS Additions could not be reached', {
      cause: {
        message: _(`additions.error.${insecure ? 'insecure_connection' : 'unreachable'}`),
        unreachable: true,
        error: ex,
      },
    });
  }

  /** @type {any} */
  let data;

  try {
    data = await response.json();
  } catch {
    data = undefined;
  }

  if (!response.ok) {
    /** @type {string | undefined} */
    let code = data?.error?.code;
    /** @type {string | undefined} */
    const detail = typeof data?.error?.message === 'string' ? data.error.message : undefined;

    // Sveltia CMS Additions 1.3 and earlier refuse malformed credentials with the code of a failed
    // sign-in, which is a 401
    if (code === 'invalid_credentials' && response.status === 400) {
      code = 'invalid_credentials_input';
    }

    throw new Error(detail ?? `Request failed with ${response.status}`, {
      cause: { status: response.status, code, message: getErrorMessage(code, detail) },
    });
  }

  return data;
};

/**
 * Check that a URL the service has returned points to GitHub, before the CMS links to it or sends
 * a form there. The service only ever returns github.com pages, so anything else is refused.
 * @param {unknown} url URL.
 * @returns {url is string} Whether it’s a GitHub page.
 */
export const isGitHubURL = (url) => hasOrigin(url, 'https://github.com');
