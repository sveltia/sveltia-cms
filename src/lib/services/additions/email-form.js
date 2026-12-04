/**
 * Helpers of the email settings in the Sign-In section of the Administration page, which only work
 * with what they’re given.
 */

/**
 * @import { AdditionsEmailStatus } from '$lib/services/additions/users.svelte';
 */

/**
 * Names of what can send email, which are product names, so they aren’t translated.
 * @type {Record<string, string>}
 */
const EMAIL_PROVIDER_LABELS = {
  platform: 'Cloudflare Email Service',
  resend: 'Resend',
  postmark: 'Postmark',
};

/**
 * Get the name of what can send email.
 * @param {string} id ID, e.g. `resend`.
 * @returns {string} Name, or the ID for one this release doesn’t know, e.g. one a newer release of
 * the service adds.
 */
export const getEmailProviderLabel = (id) => EMAIL_PROVIDER_LABELS[id] ?? id;

/**
 * What the email settings, as edited, mean.
 * @typedef {object} EmailSettingsState
 * @property {boolean} providerChanged Whether another provider has been chosen than the saved one.
 * @property {boolean} apiKeyMissing Whether the chosen provider needs an API key that hasn’t been
 * entered or saved.
 * @property {boolean} sendable Whether email can be sent once the settings are saved, as far as
 * the page can tell.
 * @property {string} unavailableKey Key of the message saying why email can’t be sent, or an empty
 * string if it can, or if a provider only lacks its API key, which is asked for next to it.
 */

/**
 * Work out what the email settings, as edited, mean.
 * @param {object} args Arguments.
 * @param {AdditionsEmailStatus} [args.status] Saved status, or `undefined` for an older release of
 * the service, which can’t send email.
 * @param {string} args.provider Chosen provider: `platform`, or an email provider, e.g. `resend`.
 * @param {string} args.apiKey API key entered, if any.
 * @returns {EmailSettingsState} State.
 */
export const getEmailSettingsState = ({ status, provider, apiKey }) => {
  const providerChanged = provider !== (status?.provider ?? 'platform');

  const apiKeyMissing =
    provider !== 'platform' && !apiKey.trim() && (providerChanged || !status?.api_key_set);

  // An older release of the service only says whether the platform can send
  const sendable =
    provider === 'platform' ? (status?.platform_available ?? !!status?.available) : !apiKeyMissing;

  /** @type {string} */
  let unavailableKey = '';

  if (!sendable && provider === 'platform') {
    unavailableKey = status?.providers
      ? 'additions.users.sign_in.email_unavailable_providers'
      : 'additions.users.sign_in.email_unavailable';
  }

  return { providerChanged, apiKeyMissing, sendable, unavailableKey };
};
