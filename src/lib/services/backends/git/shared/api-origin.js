import { getAdditionsURL, isAdditionsEnabled } from '$lib/services/app/additions';
import { apiConfig } from '$lib/services/backends/git/shared/api';

/**
 * Get the origin of the server that the cached session’s token is sent to: the Sveltia CMS
 * Additions service when it’s enabled, as the session token belongs to it, or else the REST API of
 * the configured Git host. It’s recorded on the cached user, so a token issued by one host is never
 * sent to another. Only the origin is kept, so a path change on the same host doesn’t sign the user
 * out.
 * @returns {string | undefined} Origin, or `undefined` if the API isn’t configured.
 */
export const getAPIOrigin = () => {
  const url = isAdditionsEnabled() ? getAdditionsURL() : apiConfig.restBaseURL;

  return url ? new URL(url, globalThis.location?.href).origin : undefined;
};
