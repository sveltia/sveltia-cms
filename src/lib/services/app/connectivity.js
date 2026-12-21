import { _ } from '@sveltia/i18n';

import { isNetworkError } from '$lib/services/utils/networking';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * Check whether the browser says it’s offline.
 * @returns {boolean} Result.
 */
const isOffline = () => globalThis.navigator?.onLine === false;

/**
 * Whether the browser has no network connection. Only `true` tells something for sure: the browser
 * reports being online as long as there is any network, even one without internet access, so a
 * request can still fail, which {@link getConnectionErrorKey} covers. Being offline can be wrong as
 * well, in rare cases such as a virtual machine, so it’s a hint to the user and a reason to hold
 * off background requests, but never to refuse something the user has asked for.
 * @type {{ current: boolean }}
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine
 */
export const offline = createRawState(isOffline());

/**
 * Whether the user has dismissed the notice about being offline. It’s shown again the next time the
 * connection is lost.
 */
export const offlineNoticeDismissed = createRawState(false);

/**
 * Functions to call whenever the browser is back online.
 * @type {Set<() => void>}
 */
const reconnectCallbacks = new Set();

/**
 * Update {@link offline} as the connection is lost or restored.
 */
const updateState = () => {
  const wasOffline = offline.current;

  offline.current = isOffline();

  if (wasOffline && !offline.current) {
    offlineNoticeDismissed.current = false;
    [...reconnectCallbacks].forEach((callback) => callback());
  }
};

globalThis.addEventListener?.('online', updateState);
globalThis.addEventListener?.('offline', updateState);
// A suspended page can miss the events, e.g. an installed app in the background on a phone, or a
// page restored from the back/forward cache, so check again once the page is shown
globalThis.addEventListener?.('pageshow', updateState);
globalThis.addEventListener?.('visibilitychange', updateState);

/**
 * Call the given function whenever the browser is back online.
 * @param {() => void} callback Function to call.
 * @returns {() => void} Function to stop listening.
 */
export const onReconnect = (callback) => {
  reconnectCallbacks.add(callback);

  return () => {
    reconnectCallbacks.delete(callback);
  };
};

/**
 * Get the key of the message to show when something has failed because the server couldn’t be
 * reached.
 * @param {any} ex Error.
 * @returns {'connection_error.offline' | 'connection_error.unreachable' | undefined} I18n key, or
 * `undefined` if the error has nothing to do with the connection.
 */
export const getConnectionErrorKey = (ex) => {
  if (!isNetworkError(ex)) {
    return undefined;
  }

  return offline.current ? 'connection_error.offline' : 'connection_error.unreachable';
};

/**
 * Get the message saying what has failed, followed by the reason if the server couldn’t be reached.
 * @param {string} failureKey I18n key of the message saying what has failed.
 * @param {string | undefined} reasonKey I18n key from {@link getConnectionErrorKey}, if any.
 * @returns {string} Localized message.
 */
export const getFailureMessage = (failureKey, reasonKey) =>
  reasonKey ? `${_(failureKey)} ${_(reasonKey)}` : _(failureKey);
