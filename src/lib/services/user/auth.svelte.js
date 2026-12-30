import { _ } from '@sveltia/i18n';
import { isObject } from '@sveltia/utils/object';
import { LocalStorage } from '@sveltia/utils/storage';

import {
  getAdditions,
  isAdditionsEnabled,
  loadAdditions,
  requireAdditions,
  takeEmailLinkCode,
} from '$lib/services/app/additions';
import { getConnectionErrorKey, offline, onReconnect } from '$lib/services/app/connectivity';
import { goto, parseLocation } from '$lib/services/app/navigation';
import { getServiceWorkerPath } from '$lib/services/app/service-worker/registration';
import { backend, backendName, selectBackend } from '$lib/services/backends';
import { getAPIOrigin } from '$lib/services/backends/git/shared/api-origin';
import { NOT_COLLABORATOR_ERROR_MESSAGE } from '$lib/services/backends/git/shared/errors';
import { createStaleCheck } from '$lib/services/backends/git/shared/head';
import { loadCachedFiles } from '$lib/services/backends/git/shared/offline';
import { TokenRefreshRefusedError } from '$lib/services/backends/git/shared/token-refresh-error';
import { loadRepositoryData } from '$lib/services/backends/load';
import {
  endOfflineSession,
  offlineSessionStatus,
  resumeOfflineSession,
  startOfflineSession,
} from '$lib/services/backends/offline-session';
import { discardSiteData, stopLoadingSiteData } from '$lib/services/backends/unload';
import { cmsConfig } from '$lib/services/config';
import { resetPrivateConfig } from '$lib/services/config/private';
import { prepareCustomFieldDefaults } from '$lib/services/contents/fields/custom/defaults';
import { MODEL_PREF_KEYS } from '$lib/services/integrations/ai/model-pref-keys';
import { user } from '$lib/services/user/account.svelte';
import {
  LEGACY_USER_STORAGE_KEYS,
  SIGNED_OUT_USER,
  USER_STORAGE_KEY,
} from '$lib/services/user/constants';
import { dismissPendingPrompts } from '$lib/services/user/dismiss-prompts';
import { decodeMagicLinkData, pickMagicLinkPrefs } from '$lib/services/user/magic-link';
import { prefs, reloadPrefs, savePrefs } from '$lib/services/user/prefs.svelte';
import {
  isSameAccount,
  isSessionEnded,
  isSessionEndedInStorage,
  isSignedOutMarker,
  readStoredUser,
} from '$lib/services/user/stored-account';
import { isNetworkError } from '$lib/services/utils/networking';
import { createRawState, requestAnswer } from '$lib/services/utils/state.svelte';
import { finishLoadingUnpublishedEntries } from '$lib/services/workflow';

/**
 * @import {
 * BackendService,
 * InternalCmsConfig,
 * MagicLinkConfirmationRequest,
 * Preferences,
 * User,
 * } from '$lib/types/private';
 */

/**
 * Context of the sign-in error. `connection` means the server couldn’t be reached while signing in
 * automatically or loading the site data, so the user may well be signed in: they’re offered to try
 * again rather than the sign-in form.
 * @typedef {'authentication' | 'dataFetch' | 'connection'} SignInErrorContext
 */

const MAGIC_LINK_REGEX = /^\/signin\/(?<encodedData>.+)/;

export const auth = $state({
  /** @type {{ message: string, context: SignInErrorContext }} */
  signInError: { message: '', context: 'authentication' },
  /** Whether the user is not authenticated. */
  unauthenticated: true,
  /** Whether a sign-in is in progress. */
  signingIn: false,
  /**
   * A username and a temporary password from a magic link emailed to a Sveltia CMS Additions user,
   * to fill in the sign-in form with. The user still signs in, and then chooses their own password.
   * @type {{ username: string, password: string } | undefined}
   */
  emailedSignIn: undefined,
});

/**
 * The pending request asking the user whether to sign in to the account a magic link belongs to,
 * which the UI turns into a confirmation dialog. The link can be crafted by anyone, so it’s only
 * used once the user has recognized the account. It’s `undefined` while no request is outstanding.
 * @type {{ current: MagicLinkConfirmationRequest | undefined }}
 */
export const magicLinkConfirmation = createRawState();

/**
 * Names of the preferences that decide which AI service gets the user’s content, and whether search
 * words taken from it go to a web search service.
 * @type {(keyof Preferences)[]}
 */
const AI_PREF_KEYS = [
  'aiProviders',
  ...Object.values(MODEL_PREF_KEYS).flatMap(({ serviceKey, modelKey }) => [serviceKey, modelKey]),
  'assistantWebSearch',
];

/**
 * Remove the API keys and log-in credentials for integrations, such as translation services and
 * cloud storage, from the user preferences, so they don’t remain on the device once the user has
 * signed out. The deploy hook URL and its `Authorization` header go too, as either can carry a
 * secret that triggers a deployment. Other preferences, like the theme and language, are kept. This
 * is done on an explicit sign-out, but not when an expired or revoked token sends the user back to
 * the sign-in form, unless the credentials came with a magic link: see
 * {@link clearMagicLinkCredentials}.
 *
 * The user’s own AI providers hold no secret, so they’re kept as well. Those copied with a magic
 * link are removed along with the model choices that came with it, though: an endpoint that needs
 * no API key would otherwise keep receiving the content the user translates or asks the assistant
 * about.
 */
const clearIntegrationCredentials = () => {
  AI_PREF_KEYS.filter((key) => prefs.magicLinkPrefKeys?.includes(key)).forEach((key) => {
    delete prefs[key];
  });

  prefs.apiKeys = {};
  delete prefs.logins;
  delete prefs.deployHookURL;
  delete prefs.deployHookAuthHeader;
  delete prefs.magicLinkAccount;
  delete prefs.magicLinkPrefKeys;
};

/**
 * Remove the integration credentials copied with a magic link once the session it started has
 * ended, however it ended. Since anyone can craft a link, they may be someone else’s: left on the
 * device, they would carry over to the user’s own account, sending its uploads to someone else’s
 * cloud storage, its translations through someone else’s API keys and its deployments to someone
 * else’s hook. They’re kept as long as the link’s account is signed in, also on the next visit.
 * Checking the account, rather than only clearing them where a session ends, also covers another
 * tab, which doesn’t see the preferences this one has changed: signing in to another account there
 * leaves the credentials in storage until they’re loaded with that account’s session.
 * @param {User} [account] Account starting a session. Omit it when the session has ended.
 */
const clearMagicLinkCredentials = (account) => {
  const { magicLinkAccount } = prefs;

  if (
    magicLinkAccount &&
    (magicLinkAccount.backendName !== account?.backendName ||
      magicLinkAccount.id !== account?.id ||
      magicLinkAccount.login !== account?.login)
  ) {
    clearIntegrationCredentials();
  }
};

/**
 * Stop showing the signed-in user’s content.
 */
const clearSession = async () => {
  user.account = undefined;
  auth.unauthenticated = true;
  // Once the content is no longer shown, as it may depend on the collections in the file
  await resetPrivateConfig();
};

/**
 * Clear the cached user token so the sign-in form is shown on next load. The user caches left by
 * Netlify/Decap CMS, which may also hold a token, are removed as well, and so are the credentials
 * copied with a magic link. The private configuration file, if any, is dropped too, as it’s only
 * for signed-in users. After a failure, check {@link handleEndedSession} first: once the session
 * has ended in another tab, the stored user tells the other tabs so, or is another user. A sign-out
 * still stored is kept, and so is a user of another CMS install on this origin who has signed in
 * since this tab did.
 * @param {object} [options] Options.
 * @param {boolean} [options.signingOut] Whether the user has asked to sign out, which the other
 * tabs are told about.
 */
const clearUserCache = async ({ signingOut = false } = {}) => {
  clearMagicLinkCredentials();

  const { account } = user;
  const stored = await readStoredUser();
  const signedOut = signingOut || isSignedOutMarker(stored);
  const isOthers = !signingOut && !!account && !!stored?.token && !isSameAccount(stored, account);

  await Promise.all([
    isOthers ? undefined : LocalStorage.set(USER_STORAGE_KEY, signedOut ? SIGNED_OUT_USER : {}),
    ...LEGACY_USER_STORAGE_KEYS.map((key) => LocalStorage.delete(key)),
  ]);
  await clearSession();
};

/**
 * Discard everything left of a session that has been cleared.
 */
const discardSession = async () => {
  await selectBackend(undefined);
  discardSiteData();
  // A magic link still waiting for an answer would sign the user back in
  magicLinkConfirmation.current?.respond(false);
  // The next person to sign in starts on the content library, rather than on the page this user
  // left, which they may not be allowed to see, e.g. the Administration page. Nothing is shown at
  // that path until then, so the change isn’t announced
  goto('', { replaceState: true, notifyChange: false });
};

/**
 * Take the preferences another tab has saved after removing the integration credentials from them,
 * so this tab doesn’t write its own copy back. If they can’t be read, remove them here.
 */
const adoptStoredPrefs = async () => {
  if (!(await reloadPrefs())) {
    clearIntegrationCredentials();
  }
};

/**
 * Number of times another tab has ended the session, or signed out while no one was signed in here.
 * See {@link createSessionEndCheck}.
 */
let endedSessionCount = 0;

/**
 * Create a check telling whether the session has been ended from another tab since the call, so a
 * sign-in still on its way doesn’t bring it back.
 * @returns {() => boolean} Function returning `true` if it has.
 */
const createSessionEndCheck = () => {
  const count = endedSessionCount;

  return () => count !== endedSessionCount;
};

/**
 * Drop a sign-in to Sveltia CMS Additions waiting for a new password or new Git tokens, whose
 * session would otherwise stay usable in this tab. Call this with no account in the user store: the
 * session of the signed-in user has been ended by the tab they signed out from.
 */
const forgetPendingAdditionsSignIn = () => {
  getAdditions()?.signOutFromAdditions();
};

/**
 * The session being ended from another tab, if any. The sign-in form shown once the account is
 * cleared signs in automatically, possibly as another user, which has to wait until then.
 * @type {Promise<void> | undefined}
 */
let endingSession;

/**
 * End the session in this tab, as the user has signed out, or another one has signed in, on another
 * tab. Unlike {@link signOut}, the backend session is left alone, nothing is written to the stored
 * user, and there’s no redirect to the `logout_redirect_url`.
 * @returns {Promise<void>} Resolves once done. It never rejects.
 */
const endSessionFromElsewhere = () => {
  endedSessionCount += 1;
  stopLoadingSiteData();

  // This can happen at any time, unlike signing out, e.g. while an entry is being edited
  try {
    dismissPendingPrompts();
  } catch (ex) {
    // The session has to end all the same
    // eslint-disable-next-line no-console
    console.error('Failed to close the dialogs.', ex);
  }

  // The account is cleared before anything is awaited, so this doesn’t run twice
  const cleared = clearSession();

  auth.signingIn = false;
  forgetPendingAdditionsSignIn();
  // The preferences don’t wait for the rest, whose failure mustn’t leave the credentials behind
  endingSession = Promise.allSettled([cleared.finally(discardSession), adoptStoredPrefs()]).then(
    () => undefined,
  );

  return endingSession;
};

/**
 * Check whether the session has ended in another tab, ending it here as well if that hasn’t been
 * done yet, e.g. after a failure that may be because of it.
 * @param {() => boolean} isEnded Check returning `true` if it has been dealt with already.
 * @returns {Promise<boolean>} Result.
 */
const handleEndedSession = async (isEnded) => {
  if (isEnded()) {
    return true;
  }

  if (user.account && (await isSessionEndedInStorage(user.account))) {
    await endSessionFromElsewhere();

    return true;
  }

  return false;
};

/**
 * React to a change to the stored user made by another tab.
 * @param {any} stored Stored value.
 */
const onStoredUserChange = (stored) => {
  if (user.account) {
    if (isSessionEnded(stored, user.account)) {
      endSessionFromElsewhere();
    }
  } else if (isSignedOutMarker(stored)) {
    // An automatic sign-in may be getting ready with the cached user
    endedSessionCount += 1;
    // Someone not signed in here may still have the credentials in memory
    adoptStoredPrefs();
    forgetPendingAdditionsSignIn();
  }
};

globalThis.addEventListener?.('storage', ({ key, newValue }) => {
  if (key !== USER_STORAGE_KEY || !newValue) {
    return;
  }

  /** @type {any} */
  let stored;

  try {
    stored = JSON.parse(newValue);
  } catch {
    return;
  }

  onStoredUserChange(stored);
});

// A page restored from the back/forward cache has missed the `storage` events. A sign-out may have
// been replaced since, e.g. by someone else’s failed sign-in, so the session only goes on if it’s
// still the stored one. The preferences may have been changed as well. Without access to the
// storage, there’s nothing to compare
globalThis.addEventListener?.('pageshow', async ({ persisted }) => {
  const stored = persisted ? await readStoredUser() : undefined;

  if (stored === undefined) {
    return;
  }

  if (
    user.account &&
    (!isObject(stored) || isSignedOutMarker(stored) || !isSameAccount(stored, user.account))
  ) {
    endSessionFromElsewhere();
  } else {
    onStoredUserChange(stored);
    adoptStoredPrefs();
  }
});

/**
 * Check if a request has been refused as the token has expired or been revoked, or the user has no
 * access. 404 Not Found counts as well, as a service doesn’t tell whether a private repository
 * exists.
 * @param {any} ex Exception.
 * @returns {boolean} Result.
 * @see https://docs.github.com/en/rest/overview/troubleshooting-the-rest-api#404-not-found-for-an-existing-resource
 */
const isAccessRefused = (ex) => [401, 403, 404].includes(ex.cause?.status);

/**
 * Clear the cached token for authentication/access errors so the sign-in form is shown instead of a
 * dead-end error. Don’t clear for configuration errors like missing branches or repositories where
 * the credentials are still valid.
 * @param {Error} error Exception to check if it’s an authentication error.
 */
const clearUserCacheIfNeeded = async (error) => {
  const isAuthError =
    typeof (/** @type {any} */ (error?.cause)?.status) === 'number' ||
    error?.message === NOT_COLLABORATOR_ERROR_MESSAGE;

  if (isAuthError) {
    await clearUserCache();
  }
};

/**
 * Reset the sign-in error.
 */
export const resetError = () => {
  auth.signInError = { message: '', context: 'authentication' };
};

/**
 * Log an authentication error on the UI and in the browser console.
 * @param {Error} ex Exception.
 * @param {SignInErrorContext} [context] Context of the error.
 */
export const logError = (ex, context = 'authentication') => {
  const { name, cause } =
    /** @type {{ name: string, cause?: { message: string, unreachable?: boolean } }} */ (ex);

  // Sveltia CMS Additions has a message of its own for when it can’t be reached
  const connectionErrorKey = cause?.unreachable ? undefined : getConnectionErrorKey(ex);

  let message =
    (!connectionErrorKey && cause?.message) || _(connectionErrorKey ?? 'unexpected_error');

  if (name === 'NotFoundError') {
    message = _('sign_in_error.not_project_root');
  }

  if (name === 'AbortError') {
    message = _(
      backendName.current === 'local'
        ? 'sign_in_error.picker_dismissed'
        : 'sign_in_error.authentication_aborted',
    );
  }

  auth.signInError = { message, context };
  // eslint-disable-next-line no-console
  console.error(ex.name, ex.message, ex.cause);
};

/**
 * Log an error thrown while the data needed to show the app is being loaded. If the server couldn’t
 * be reached, the user is offered to try again, with the cached token still in place.
 * @param {Error} ex Exception.
 * @param {SignInErrorContext} context Context of any other error.
 */
const logLoadError = (ex, context) => {
  if (isNetworkError(ex)) {
    logError(ex, 'connection');
    // Trying again starts over with an automatic sign-in, which the sign-in form makes
    auth.unauthenticated = true;
  } else {
    logError(ex, context);
  }
};

/**
 * Parse a magic link URL to extract what it carries: the token and preferences of a QR code
 * sign-in, or the username and temporary password emailed to a Sveltia CMS Additions user, which
 * are kept in {@link auth} to fill in the sign-in form.
 * @returns {{ _user: { token: string } | undefined, copiedPrefs: Record<string, any> | undefined
 * }} Object containing the user token and copied preferences.
 */
export const parseMagicLink = () => {
  const { path } = parseLocation();
  const { encodedData } = path.match(MAGIC_LINK_REGEX)?.groups ?? {};

  if (!encodedData) {
    return { _user: undefined, copiedPrefs: undefined };
  }

  // Remove token from the URL
  goto('', { replaceState: true });

  /** @type {{ token: string } | undefined} */
  let _user = undefined;
  /** @type {Record<string, any> | undefined} */
  let copiedPrefs = undefined;

  try {
    const data = decodeMagicLinkData(encodedData);

    if (isObject(data) && typeof data.token === 'string') {
      _user = { token: data.token };

      if (isObject(data.prefs)) {
        copiedPrefs = data.prefs;
      }
    } else if (
      isObject(data) &&
      typeof data.username === 'string' &&
      typeof data.password === 'string'
    ) {
      auth.emailedSignIn = { username: data.username, password: data.password };
    }
  } catch {
    //
  }

  return { _user, copiedPrefs };
};

/**
 * Find cached user info, including a compatible Netlify/Decap CMS user object.
 * @returns {Promise<Record<string, any> | undefined>} Cached user info, or undefined if not found.
 */
export const getUserCache = async () => {
  /**
   * Check whether the given value is a cached user.
   * @param {any} value Stored value.
   * @returns {boolean} Result.
   */
  const isUserCache = (value) => isObject(value) && typeof value.backendName === 'string';

  // Read the keys one at a time, stopping at the first hit. The empty object left by signing out of
  // Sveltia CMS isn’t one, so a later sign-in with Netlify/Decap CMS is still picked up
  return [USER_STORAGE_KEY, ...LEGACY_USER_STORAGE_KEYS].reduce(async (previous, key) => {
    const found = await previous;

    if (found) {
      return found;
    }

    const value = await LocalStorage.get(key);

    return isUserCache(value) ? value : undefined;
  }, /** @type {Promise<Record<string, any> | undefined>} */ (Promise.resolve(undefined)));
};

/**
 * Get the name of the backend the given cached user signed in with. Netlify/Decap CMS calls the
 * local backend `proxy`, as it’s served by its local proxy server, while Sveltia CMS calls it
 * `local`; the other names are those of the `backend.name` option, which both use as is.
 * @param {Record<string, any> | undefined} _user Cached user info.
 * @returns {string | undefined} Backend name.
 */
const getCachedBackendName = (_user) =>
  _user?.backendName === 'proxy' ? 'local' : _user?.backendName;

/**
 * Select the backend with the given name, loading it if needed. A failure to load it, e.g. when the
 * chunk holding a Git backend can’t be fetched, is reported as a sign-in error.
 * @param {string} _backendName Backend name.
 * @param {(ex: Error) => void} onError Function to report the failure.
 * @returns {Promise<BackendService | undefined>} Selected backend service, or `undefined` if it
 * couldn’t be loaded or there’s no backend with the name.
 */
const trySelectBackend = async (_backendName, onError) => {
  try {
    return await selectBackend(_backendName);
  } catch (/** @type {any} */ ex) {
    onError(ex);

    return undefined;
  }
};

/**
 * Get the backend instance based on the cached user info or site config.
 * @param {Record<string, any> | undefined} _user Cached user info.
 * @returns {Promise<BackendService | undefined>} Backend instance to be used, or `undefined` if it
 * couldn’t be loaded.
 */
export const getBackend = async (_user) => {
  // Determine the backend name based on the user cache or site config. Use the local backend if the
  // user cache is found and the backend name is `local`, which is used by Sveltia CMS, or `proxy`,
  // which is used by Netlify/Decap CMS when running the local proxy server. Otherwise, simply use
  // the backend name from the site config. This is to ensure that the user is signed in with the
  // correct backend, especially when the user cache is from a different backend than the current
  // site config.
  const _backendName =
    getCachedBackendName(_user) === 'local'
      ? 'local'
      : /** @type {InternalCmsConfig} */ (cmsConfig.current).backend.name;

  return trySelectBackend(_backendName, (ex) => logLoadError(ex, 'authentication'));
};

/**
 * Verify the token passed with a magic link, and ask the user to confirm the account it belongs
 * to. Since anyone can craft a link, it could otherwise sign the user in to someone else’s account
 * without their knowledge, overwriting their session, and copy the settings in the link, such as a
 * deploy hook URL, to their device.
 * @param {string} token Token passed with the link.
 * @returns {Promise<User | undefined>} User info if the token is valid and the user has confirmed
 * the account, or `undefined` otherwise.
 */
export const confirmMagicLink = async (token) => {
  const _backend = await getBackend(undefined);

  if (!_backend) {
    return undefined;
  }

  /** @type {User | undefined} */
  let account = undefined;

  auth.signingIn = true;

  try {
    // The user store is left untouched, so an existing session stays cached until the user agrees
    // to replace it
    account = /** @type {User | undefined} */ (await _backend.signIn({ token, auto: true }));
  } catch {
    //
  }

  auth.signingIn = false;

  if (!account) {
    return undefined;
  }

  // An earlier link still waiting for an answer is declined
  const confirmed = await requestAnswer(
    magicLinkConfirmation,
    { account: /** @type {User} */ (account) },
    false,
  );

  return confirmed ? account : undefined;
};

/**
 * Copy the user preferences passed with a magic link. Only those the link builder puts in a link
 * are copied, with a value of the right type; see {@link pickMagicLinkPrefs}. The deploy hook URL
 * and its `Authorization` header are only copied together, so a link that has a URL but no header
 * can’t leave the header already on this device to be sent to the new URL. The integration
 * credentials are then marked as belonging to the account the link signs in to, which the link
 * itself can’t override. The AI preferences it has are noted as well, to tell them from the user’s
 * own.
 * @param {Record<string, any>} copiedPrefs Preferences passed with the link.
 * @param {User} account Account the link signs in to.
 */
export const copyMagicLinkPrefs = (copiedPrefs, account) => {
  const allowedPrefs = pickMagicLinkPrefs(copiedPrefs);

  // Credentials copied with an earlier link mustn’t stay for those this one lacks
  clearMagicLinkCredentials();

  if ('deployHookURL' in allowedPrefs) {
    delete prefs.deployHookAuthHeader;
  }

  Object.assign(prefs, allowedPrefs, {
    magicLinkAccount: { backendName: account.backendName, id: account.id, login: account.login },
  });

  const copiedKeys = AI_PREF_KEYS.filter((key) => key in allowedPrefs);

  if (copiedKeys.length) {
    prefs.magicLinkPrefKeys = copiedKeys;
  } else {
    delete prefs.magicLinkPrefKeys;
  }
};

/**
 * Check if the user info is cached, set the backend, and automatically start loading files if the
 * backend is Git-based and user’s auth token is found.
 */
export const signInAutomatically = async () => {
  await endingSession;
  resetError();

  // This tab was opened with a sign-in link Sveltia CMS Additions sent by email, which the user
  // has just asked for, so it takes the place of any cached user
  const emailLinkCode = isAdditionsEnabled() ? takeEmailLinkCode() : undefined;

  if (emailLinkCode) {
    // eslint-disable-next-line no-use-before-define
    await signInManually(
      /** @type {InternalCmsConfig} */ (cmsConfig.current).backend.name,
      undefined,
      {
        emailLinkCode,
      },
    );

    return;
  }

  const { _user: magicLinkUser, copiedPrefs } = parseMagicLink();
  /** @type {Record<string, any> | undefined} */
  let _user = magicLinkUser ? await confirmMagicLink(magicLinkUser.token) : undefined;
  // The account has been verified already if the user has accepted a magic link
  const verified = !!_user;
  // Created once any magic link has been answered, as the user signs in to it deliberately
  const isEnded = createSessionEndCheck();

  // Fall back to the cached user, which also covers a declined or invalid magic link
  _user ??= await getUserCache();

  // Initialize the backend, which is needed on the login page
  const _backend = await getBackend(_user);

  // An error left by a magic link, which needs the backend first, is no longer true if it has
  // loaded this time
  if (_backend) {
    resetError();
  }

  // Signed out on another tab while getting ready, so the cached user just read mustn’t be used
  if (isEnded()) {
    return;
  }

  // If no cached user info is found, simply return as we cannot sign in automatically
  if (!_user) {
    return;
  }

  // Loading the backend may have taken a while, so take the cached user as they are now, or leave
  // them alone if they have been replaced by someone else on another tab
  if (!verified) {
    const currentUser = await getUserCache();

    if (!currentUser || !isSameAccount(currentUser, _user)) {
      return;
    }

    _user = currentUser;
  }

  // A user cached with another backend, e.g. before the site moved from GitLab to GitHub, holds a
  // token for that service, which mustn’t be sent to the configured one. Netlify/Decap CMS doesn’t
  // use such a cache either. Clear it, so the sign-in page is shown
  // The same goes for a user cached before the site started or stopped using Sveltia CMS
  // Additions, whose session token, or GitHub refresh token, belongs to the other service. Only
  // Additions gives a user a role. The stub cached while a sign-in popup is open has no token yet
  // Likewise for a user cached with another host of the same backend, e.g. another CMS install on
  // this origin, or a site moved to GitHub Enterprise Server. A cache written before the host was
  // recorded is accepted, and gets it on sign-in. The backend has set up the API config by now
  if (
    !verified &&
    _backend &&
    (getCachedBackendName(_user) !== backendName.current ||
      (backendName.current !== 'local' && !!_user.token && !!_user.role !== isAdditionsEnabled()) ||
      (_backend.isGit && !!_user.apiOrigin && _user.apiOrigin !== getAPIOrigin()))
  ) {
    await clearUserCache();

    return;
  }

  if (!verified && _backend) {
    // Temporarily populate the `user` store with the cache, otherwise it’s not updated in
    // `refreshAccessToken`
    user.account = /** @type {User} */ (_user);

    const { token, refreshToken } = _user;

    auth.signingIn = true;

    try {
      _user = /** @type {User} */ (await _backend.signIn({ token, refreshToken, auto: true }));
    } catch (/** @type {any} */ ex) {
      if (await handleEndedSession(isEnded)) {
        return;
      }

      // eslint-disable-next-line no-use-before-define
      if (isNetworkError(ex) && (await signInOffline(_backend))) {
        return;
      }

      // The local backend may throw if the file handle permission is not given
      _user = undefined;
      user.account = undefined;

      // The token may still be valid, so don’t ask the user to sign in again
      if (isNetworkError(ex)) {
        logError(ex, 'connection');
      } else if (ex.cause?.gitUnavailable) {
        // Sveltia CMS Additions can’t hand out a Git token. Say why, and keep the stored session,
        // which works again once an admin has entered new tokens
        logError(ex);
      }
    }
  }

  // Signed out on another tab while signing in
  if (isEnded()) {
    return;
  }

  auth.signingIn = false;
  auth.unauthenticated = !_user;

  if (!_user || !_backend) {
    return;
  }

  // Use the cached user to start fetching files
  user.account = /** @type {User} */ (_user);
  // Someone already signed in has no use for the details of an emailed magic link, which would
  // otherwise fill in the sign-in form after they sign out
  auth.emailedSignIn = undefined;

  // Copy user preferences passed with QR code, or drop the credentials copied with a link to
  // another account
  if (verified && copiedPrefs) {
    copyMagicLinkPrefs(copiedPrefs, user.account);
  } else {
    clearMagicLinkCredentials(user.account);
  }

  try {
    await loadRepositoryData(_backend);
  } catch (/** @type {any} */ ex) {
    if (await handleEndedSession(isEnded)) {
      return;
    }

    // The API request may fail if the cached token has been expired or revoked. Then let the user
    // sign in again
    if (isAccessRefused(ex)) {
      auth.unauthenticated = true;
    } else {
      logLoadError(ex, 'dataFetch');
    }

    await clearUserCacheIfNeeded(ex);
  }
};

/**
 * Verify the cached user of a session started offline and bring the site data up to date, now that
 * the Git service may be reached. If it can’t, the session stays as it is, to be resumed later. If
 * it refuses the user, they’re asked to sign in again, and the cached content is no longer shown.
 * @param {BackendService} _backend Backend.
 * @returns {Promise<boolean>} Whether the session has been resumed.
 */
const resumeSession = async (_backend) => {
  const isStale = createStaleCheck();
  const { token, refreshToken } = /** @type {User} */ (user.account);

  try {
    const _user = /** @type {User | undefined} */ (
      await _backend.signIn({ token, refreshToken, auto: true })
    );

    if (isStale()) {
      return false;
    }

    // An admin of Sveltia CMS Additions has to replace the Git tokens first, which the sign-in page
    // offers on the next visit. The cached content stays until then
    if (!_user) {
      offlineSessionStatus.current = 'failed';

      return false;
    }

    user.account = _user;
    await loadRepositoryData(_backend);

    if (isStale()) {
      return false;
    }

    endOfflineSession();

    return true;
  } catch (/** @type {any} */ ex) {
    if (await handleEndedSession(isStale)) {
      return false;
    }

    if (
      ex instanceof TokenRefreshRefusedError ||
      isAccessRefused(ex) ||
      ex.message === NOT_COLLABORATOR_ERROR_MESSAGE
    ) {
      stopLoadingSiteData();
      discardSiteData();
      logError(ex, 'dataFetch');
      await clearUserCache();
    } else {
      // eslint-disable-next-line no-console
      console.error('Failed to resume the session.', ex);
      offlineSessionStatus.current = 'failed';
    }

    return false;
  }
};

/**
 * Start a session with the cached user and the files cached the last time, if the site has turned
 * on offline support with the `service_worker` option and the browser is offline. The session is
 * resumed once it’s back online.
 * @param {BackendService} _backend Backend.
 * @returns {Promise<boolean>} Whether the session has been started.
 */
const signInOffline = async (_backend) => {
  const { repository } = _backend;

  if (!offline.current || !repository || !getServiceWorkerPath(cmsConfig.current)) {
    return false;
  }

  const { branch } = repository;
  const isEnded = createSessionEndCheck();

  startOfflineSession(async () => {
    // The default branch may have been changed since, so it’s looked up again if not configured
    repository.branch = branch;

    return resumeSession(_backend);
  });

  try {
    // An entry can be opened as soon as the content is there
    await prepareCustomFieldDefaults();
    await loadCachedFiles(repository);
  } catch (ex) {
    if (isEnded()) {
      discardSiteData();

      return true;
    }

    // eslint-disable-next-line no-console
    console.error('Failed to load the cached files.', ex);
    endOfflineSession();
    repository.branch = branch;

    return false;
  }

  // Signed out on another tab meanwhile, so the files may have been loaded after the data of the
  // session was discarded
  if (isEnded()) {
    discardSiteData();

    return true;
  }

  // There are none to show, as they’re not cached
  finishLoadingUnpublishedEntries();
  auth.signingIn = false;
  auth.unauthenticated = false;

  return true;
};

// The user can keep working in the meantime, so nothing waits for this
onReconnect(() => {
  resumeOfflineSession();
});

/**
 * Sign in with the given backend.
 * @param {string} _backendName Backend name to be used.
 * @param {string} [token] Personal Access Token (PAT) to be used for authentication.
 * @param {object} [credentials] Credentials for Sveltia CMS Additions.
 * @param {string} [credentials.username] Username.
 * @param {string} [credentials.password] Password.
 * @param {string} [credentials.refreshToken] Session token, after the user has changed a temporary
 * password.
 * @param {string} [credentials.provider] Provider to sign in through instead, e.g. `github`.
 * @param {{ code: string, state: string }} [credentials.emailLinkCode] Code and state of a link
 * sent by email to sign in with instead.
 */
export const signInManually = async (_backendName, token, credentials = {}) => {
  resetError();

  // The sign-in form stays, so the user can try again or pick another option
  const _backend = await trySelectBackend(_backendName, logError);

  if (!_backend) {
    return;
  }

  let _user;

  // An account may be left in the store from a previous session whose data failed to load. It may
  // be someone else’s, so its tokens mustn’t be picked up while signing in, e.g. as renewed ones
  user.account = undefined;
  auth.signingIn = true;

  try {
    _user = await _backend.signIn({ token, auto: false, ...credentials });
  } catch (/** @type {any} */ ex) {
    auth.signingIn = false;
    auth.unauthenticated = true;

    if (!!token && ex.cause?.status === 401) {
      // If the user is signing in using a personal access token (PAT) and the token is invalid,
      // display a specific error message.
      logError(
        new Error('Invalid token', { cause: { message: _('sign_in_error.invalid_token') } }),
      );
    } else {
      logError(ex);
    }

    return;
  }

  auth.signingIn = false;
  auth.unauthenticated = !_user;

  if (!_user) {
    return;
  }

  clearMagicLinkCredentials(_user);
  // Signed in, so the details of an emailed magic link, if any, aren’t needed any more
  auth.emailedSignIn = undefined;
  user.account = _user;

  const isEnded = createSessionEndCheck();

  try {
    await loadRepositoryData(_backend);
  } catch (/** @type {any} */ ex) {
    if (await handleEndedSession(isEnded)) {
      return;
    }

    logLoadError(ex, 'dataFetch');
    await clearUserCacheIfNeeded(ex);
  }
};

/**
 * Replace the temporary password of a Sveltia CMS Additions user, then finish signing in with the
 * new session the change returns.
 * @param {string} _backendName Backend name to be used.
 * @param {string} newPassword New password.
 * @returns {Promise<boolean>} Whether the password was changed. Signing in afterwards reports its
 * own errors.
 */
export const signInWithNewPassword = async (_backendName, newPassword) => {
  resetError();

  /** @type {string} */
  let refreshToken;

  try {
    // Only offered with Sveltia CMS Additions
    await loadAdditions();
    refreshToken = await requireAdditions().changeTemporaryPassword(newPassword);
  } catch (/** @type {any} */ ex) {
    logError(ex);

    return false;
  }

  await signInManually(_backendName, undefined, { refreshToken });

  return true;
};

/**
 * Sign out from the current backend.
 */
export const signOut = async () => {
  // Read before the private configuration file, which may set it, is dropped
  const redirectURL = cmsConfig.current?.logout_redirect_url;

  stopLoadingSiteData();

  // A failure, e.g. an IndexedDB error, mustn’t keep the user signed in
  try {
    await backend.current?.signOut();
  } catch (/** @type {any} */ ex) {
    // eslint-disable-next-line no-console
    console.error(ex);
  }

  // Saved before the other tabs are told to read them
  clearIntegrationCredentials();
  await savePrefs();
  await clearUserCache({ signingOut: true });
  await discardSession();

  if (redirectURL) {
    window.location.href = redirectURL;
  }
};
