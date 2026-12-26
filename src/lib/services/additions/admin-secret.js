/**
 * Generate an admin secret for the operator of Sveltia CMS Additions to set on the service, as
 * `openssl rand -base64 32` would, for those without a terminal. It’s made in the browser, and
 * neither sent nor stored anywhere.
 * @returns {string} 32 random bytes in standard Base64, 44 characters.
 */
export const generateAdminSecret = () => crypto.getRandomValues(new Uint8Array(32)).toBase64();
