import { _ } from '@sveltia/i18n';
import { LocalStorage } from '@sveltia/utils/storage';

import { CLIENT_ID, fetchAdditions, getErrorMessage } from '$lib/services/additions/api';
import { getAdditionsURL, getEmailLinkRedirectURL } from '$lib/services/app/additions';
import { createAuthSecrets } from '$lib/services/backends/git/shared/auth';

/**
 * Signing in to Sveltia CMS Additions with a link sent by email. The page asks for a link with a
 * PKCE challenge, and keeps the verifier in this browser. The link leads back to the CMS with a
 * one-time code, which only the verifier can exchange for a session, so the link only works in the
 * browser that asked for it. The tab the link opens signs in, and tells the tab that asked for it,
 * which signs in too.
 */

/**
 * A link asked for in this browser and not used yet.
 * @typedef {object} PendingEmailLink
 * @property {string} state Flow state, which the link carries back.
 * @property {string} codeVerifier PKCE verifier, which never leaves this browser.
 * @property {string} redirectURL Page the link leads to, which the code is tied to.
 * @property {string} serviceURL Service the link was asked for.
 * @property {number} expiresAt When the link stops working.
 */

/**
 * Sign-in method of a link sent by email, as the service lists it in `/version`.
 */
export const EMAIL_SIGN_IN_METHOD = 'email';

/**
 * Longest username or email address a link can be asked for with. The service has the same limit.
 */
export const MAX_LOGIN_LENGTH = 254;

/**
 * Local storage key of the links asked for and not used yet.
 */
const STORAGE_KEY = 'sveltia-cms.email-links';

/**
 * How long a link works. The service has the same limit.
 */
export const EMAIL_LINK_TTL = 15 * 60 * 1000;

/**
 * Most links kept at once, e.g. after asking again because the first email was slow to come.
 */
const MAX_PENDING_LINKS = 5;

/**
 * Get the links asked for in this browser, including those that have expired, which are kept for a
 * while, so opening one says it has expired.
 * @returns {Promise<PendingEmailLink[]>} Links, oldest first.
 */
const getPendingLinks = async () => {
  /** @type {unknown} */
  const links = await LocalStorage.get(STORAGE_KEY);

  return Array.isArray(links) ? links.filter((link) => typeof link?.state === 'string') : [];
};

/**
 * Get the name of the `BroadcastChannel` the tab a link opens sends the session over to the tab
 * that asked for it. It includes the flow’s `state`, so only the tab that knows it listens.
 * @param {string} state Flow state.
 * @returns {string} Name.
 */
const getChannelName = (state) => `sveltia-cms.email-link.${state}`;

/**
 * Ask the service to email a sign-in link to a user. The service answers the same whether or not
 * there is such a user, so this can’t tell whether a link was sent.
 * @param {string} login Username or email address.
 * @returns {Promise<string>} State of the flow, to listen for the sign-in with
 * {@link listenForEmailLink}.
 * @throws {Error} When the service refuses the request, e.g. after too many of them.
 */
export const requestEmailLink = async (login) => {
  const { csrfToken: state, codeVerifier, codeChallenge } = await createAuthSecrets();
  const redirectURL = getEmailLinkRedirectURL();

  /** @type {PendingEmailLink} */
  const link = {
    state,
    codeVerifier,
    redirectURL,
    serviceURL: getAdditionsURL(),
    expiresAt: Date.now() + EMAIL_LINK_TTL,
  };

  // Kept before asking, so the link works even if this tab is closed before the service answers
  await LocalStorage.set(STORAGE_KEY, [
    ...(await getPendingLinks()).slice(-(MAX_PENDING_LINKS - 1)),
    link,
  ]);

  try {
    await fetchAdditions('/v1/auth/email-link', {
      method: 'POST',
      body: {
        login,
        client_id: CLIENT_ID,
        redirect_uri: redirectURL,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      },
    });
  } catch (ex) {
    await LocalStorage.set(
      STORAGE_KEY,
      (await getPendingLinks()).filter((pending) => pending.state !== state),
    );

    throw ex;
  }

  return state;
};

/**
 * Exchange the code of a link sent by email for a session, and pass the session on to the tab that
 * asked for the link. The link can only be used once: it’s forgotten whatever the outcome.
 * @param {{ code: string, state: string }} args Code and state the link carried.
 * @returns {Promise<string>} Session token.
 * @throws {Error} When the link wasn’t asked for in this browser, or no longer works.
 */
export const redeemEmailLink = async ({ code, state }) => {
  const links = await getPendingLinks();
  const link = links.find((pending) => pending.state === state);

  // The expired ones go too
  await LocalStorage.set(
    STORAGE_KEY,
    links.filter((pending) => pending !== link && pending.expiresAt > Date.now()),
  );

  // Opened in another browser, or after the CMS was moved to another service
  if (!link || !code || link.serviceURL !== getAdditionsURL()) {
    throw new Error('The sign-in link was not asked for in this browser', {
      cause: { message: _('additions.email_link.other_browser') },
    });
  }

  if (link.expiresAt <= Date.now()) {
    throw new Error('The sign-in link has expired', {
      cause: { message: getErrorMessage('invalid_grant') },
    });
  }

  /** @type {string | undefined} */
  let sessionToken;

  try {
    ({ refresh_token: sessionToken } = await fetchAdditions('/v1/auth/token', {
      method: 'POST',
      body: {
        grant_type: 'authorization_code',
        client_id: CLIENT_ID,
        code,
        code_verifier: link.codeVerifier,
        redirect_uri: link.redirectURL,
      },
    }));
  } catch (/** @type {any} */ ex) {
    // The service may not have seen the code, so the link can be opened again. If it did, it says
    // the link has been used
    if (ex.cause?.unreachable) {
      await LocalStorage.set(STORAGE_KEY, [...(await getPendingLinks()), link]);
    }

    throw ex;
  }

  if (typeof sessionToken !== 'string' || !sessionToken) {
    throw new Error('Malformed token response', {
      cause: { message: getErrorMessage('') },
    });
  }

  const channel = new BroadcastChannel(getChannelName(state));

  channel.postMessage(sessionToken);
  channel.close();

  return sessionToken;
};

/**
 * Listen for the session that the tab a link opens sends over, once it has signed in.
 * @param {string} state State of the flow, which {@link requestEmailLink} returned.
 * @param {(sessionToken: string) => void} onSignIn Function called with the session token.
 * @returns {() => void} Function that stops listening.
 */
export const listenForEmailLink = (state, onSignIn) => {
  const channel = new BroadcastChannel(getChannelName(state));

  /**
   * Pass on the session token.
   * @param {MessageEvent} event Event.
   */
  channel.onmessage = ({ data }) => {
    if (typeof data === 'string' && data) {
      channel.close();
      onSignIn(data);
    }
  };

  return () => {
    channel.close();
  };
};
