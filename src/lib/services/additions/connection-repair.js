import { fetchAdditions } from '$lib/services/additions/api';
import { additionsAuth } from '$lib/services/additions/auth.svelte';
import { getAdditionsProvider } from '$lib/services/app/additions';

/**
 * @import { GiteaConnection, GitLabConnection } from '$lib/services/additions/setup.svelte';
 * @import { AdditionsConnectionStatus } from '$lib/services/additions/users.svelte';
 */

/*
 * Replacing the Git tokens from the sign-in page, for an admin who can’t be signed in to the CMS
 * because GitLab rejects the stored token: see `additionsAuth.connectionRepair`.
 */

/**
 * Send a request about the connection to the Git host, with the admin’s session.
 * @param {object} [options] Options.
 * @param {string} [options.method] HTTP method.
 * @param {Record<string, any>} [options.body] JSON body.
 * @returns {Promise<AdditionsConnectionStatus>} Connection status.
 * @throws {Error} When the service refuses the request. If the session has ended, or the user is no
 * longer an admin, the repair is given up, so the sign-in form comes back.
 */
const requestConnection = async ({ method, body } = {}) => {
  const { sessionToken } = /** @type {{ sessionToken: string }} */ (additionsAuth.connectionRepair);

  try {
    return await fetchAdditions(`/v1/settings/${getAdditionsProvider()}`, {
      method,
      body,
      token: sessionToken,
    });
  } catch (/** @type {any} */ ex) {
    if ([401, 403].includes(ex.cause?.status)) {
      additionsAuth.connectionRepair = undefined;
    }

    throw ex;
  }
};

/**
 * Get the connection to the Git host, to fill in the form with.
 * @returns {Promise<AdditionsConnectionStatus>} Connection status.
 * @throws {Error} When the service refuses the request.
 */
export const loadRepairConnection = () => requestConnection();

/**
 * Replace the connection to the Git host with one that has new tokens.
 * @param {GiteaConnection | GitLabConnection} connection Connection.
 * @returns {Promise<AdditionsConnectionStatus>} Connection status.
 * @throws {Error} When the service refuses it, e.g. because a token can’t be used.
 */
export const repairConnection = (connection) =>
  requestConnection({ method: 'PUT', body: connection });
