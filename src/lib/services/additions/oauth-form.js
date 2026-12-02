/*
 * The optional OAuth application of the forms connecting Sveltia CMS Additions to a Git host, which
 * the Gitea and GitLab forms share.
 */

/**
 * Fields of the optional OAuth application, which the connection forms share.
 * @typedef {object} OAuthFormValues
 * @property {string} clientId Client ID of the OAuth application.
 * @property {string} clientSecret Client secret of the OAuth application.
 * @property {boolean} removeOAuth Whether to remove the current OAuth application, which is only
 * offered when replacing a connection.
 */

/**
 * Check whether the OAuth application is either left empty or filled in completely. It doesn’t
 * matter when it’s being removed.
 * @param {OAuthFormValues} values Values.
 * @returns {boolean} Result.
 */
export const isOAuthComplete = ({ clientId, clientSecret, removeOAuth }) =>
  removeOAuth || !clientId.trim() === !clientSecret.trim();

/**
 * Get the OAuth application to send to the service: left out when its fields are empty, which
 * keeps the current one, `null` when it’s being removed, or the application when both fields are
 * filled in.
 * @param {OAuthFormValues} values Values.
 * @returns {{ oauth?: { client_id: string, client_secret: string } | null }} Property to spread
 * into the connection.
 */
export const getOAuthProperty = ({ clientId, clientSecret, removeOAuth }) => {
  const id = clientId.trim();
  const secret = clientSecret.trim();

  if (removeOAuth) {
    return { oauth: null };
  }

  return id && secret ? { oauth: { client_id: id, client_secret: secret } } : {};
};
