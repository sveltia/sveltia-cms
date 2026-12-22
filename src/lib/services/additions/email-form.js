import { EMAIL_SIGN_IN_METHOD } from '$lib/services/additions/email-link';
import {
  isLockedOutWithoutEmailLink,
  isLockedOutWithoutProvider,
} from '$lib/services/additions/user-form';

/**
 * Helpers of the Sign-In section of the Administration page, mostly its email settings, which only
 * work with what they’re given.
 */

/**
 * @import { saveSignInSettings } from '$lib/services/additions/site-settings';
 * @import { AdditionsEmailStatus } from '$lib/services/additions/users.svelte';
 * @import { AdditionsUsersState, SignUpRule } from '$lib/services/additions/users.svelte';
 */

/**
 * Sign-in settings as edited in the Sign-In section.
 * @typedef {object} SignInFormValues
 * @property {boolean} enabled Whether people can sign in with the Git host.
 * @property {SignUpRule[]} rules Sign-up rules for the Git host.
 * @property {boolean} emailEnabled Whether people can sign in with a link sent by email.
 * @property {string} senderAddress Address emails come from.
 * @property {string} senderName Display name of the sender.
 * @property {boolean} emailOnlyPage Whether the sign-in page only asks for the email address to
 * send a link to.
 * @property {string} emailProvider What sends email: `platform`, or an email provider, e.g.
 * `resend`.
 * @property {string} emailApiKey New API key of the email provider, if any.
 * @property {boolean} signUpsAllowed Whether sign-up rules create accounts.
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

/**
 * Check whether the email sender has been edited since it was saved.
 * @param {Pick<SignInFormValues, 'senderAddress' | 'senderName'>} values Form values.
 * @param {AdditionsEmailStatus} [status] Saved status, or `undefined` for an older release of the
 * service, which can’t send email.
 * @returns {boolean} Result.
 */
export const isSenderChanged = ({ senderAddress, senderName }, status) =>
  senderAddress.trim() !== (status?.sender?.address ?? '') ||
  senderName.trim() !== (status?.sender?.name ?? '');

/**
 * Count the active users who could no longer sign in with the settings as edited: those without a
 * password who lose the Git host, and can’t get a link by email either, and those without a
 * password or an account on the Git host who lose the link sent by email. Only a method that is
 * being turned off counts.
 * @param {Pick<SignInFormValues, 'enabled' | 'emailEnabled' | 'senderAddress'>} values Form
 * values.
 * @param {Pick<AdditionsUsersState, 'users' | 'signInMethods'>} saved Saved users and settings.
 * @param {object} options Options.
 * @param {string} options.provider Git host’s provider ID, e.g. `github`.
 * @param {boolean} options.sendable Whether email can be sent once the settings are saved.
 * @returns {{ provider: number, email: number }} Number of users locked out by turning off the Git
 * host, and the link sent by email.
 */
export const countLockedOutUsers = (
  { enabled, emailEnabled, senderAddress },
  { users, signInMethods },
  { provider, sendable },
) => {
  const emailLink = emailEnabled && sendable && !!senderAddress.trim();

  return {
    provider:
      !enabled && signInMethods[provider]
        ? users.filter((target) => isLockedOutWithoutProvider(target, { emailLink })).length
        : 0,
    email:
      !emailEnabled && signInMethods[EMAIL_SIGN_IN_METHOD]
        ? users.filter(isLockedOutWithoutEmailLink).length
        : 0,
  };
};

/**
 * Work out what to save from the Sign-In section. The sender is only sent once edited, so saving
 * the other settings doesn’t log it as changed, and the settings an older release of the service
 * lacks are left out.
 * @param {SignInFormValues} values Form values.
 * @param {Pick<AdditionsUsersState, 'email' | 'signInPage' | 'signUpPaused'>} saved Saved settings.
 * @param {object} options Options.
 * @param {string} options.provider Git host’s provider ID, e.g. `github`.
 * @param {string} options.cmsPage URL of this CMS page, which a link sent by email may then lead
 * to.
 * @returns {Parameters<typeof saveSignInSettings>[0]} Arguments for `saveSignInSettings()`.
 */
export const getSignInSettingsChanges = (
  values,
  { email, signInPage, signUpPaused },
  { provider, cmsPage },
) => {
  const { enabled, rules, emailEnabled, emailOnlyPage, emailProvider, signUpsAllowed } = values;
  const address = values.senderAddress.trim();
  const apiKey = values.emailApiKey.trim();

  const { providerChanged } = getEmailSettingsState({
    status: email,
    provider: emailProvider,
    apiKey,
  });

  return {
    signInMethods: {
      [provider]: enabled,
      ...(email ? { [EMAIL_SIGN_IN_METHOD]: emailEnabled } : {}),
    },
    signUpRules: rules.map(({ org, ...rest }) => ({ ...rest, org: org.trim() })),
    ...(email && isSenderChanged(values, email)
      ? { emailSender: address ? { address, name: values.senderName.trim() } : null }
      : {}),
    // Lets a link sent by email lead to this page, on this domain
    ...(email ? { cmsPage } : {}),
    ...(signInPage ? { signInPage: emailOnlyPage ? 'email' : 'default' } : {}),
    ...(email?.providers && providerChanged ? { emailProvider } : {}),
    ...(apiKey ? { emailApiKey: apiKey } : {}),
    // Only sent once changed, so saving the other settings doesn’t turn sign-ups back on or off
    ...(signUpPaused !== undefined && signUpsAllowed === signUpPaused
      ? { signUpPaused: !signUpsAllowed }
      : {}),
  };
};
