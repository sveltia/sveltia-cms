import { fetchWithSession } from '$lib/services/additions/session-api';

/**
 * An event of the audit log of Sveltia CMS Additions, as its API returns it.
 * @typedef {object} AuditEvent
 * @property {number} id ID, which grows with time.
 * @property {string} at Date and time.
 * @property {{ id: string, username: string | null, name: string | null } | null} actor User who
 * did it. `null` for the admin secret or the service itself; a user without a username has been
 * deleted since.
 * @property {string} action What happened, e.g. `user.update`.
 * @property {string | null} target What it happened to, e.g. a user ID.
 * @property {string | null} [target_username] Username of the target, if it’s a user who still
 * exists. Missing from releases of the service that don’t give it.
 * @property {Record<string, any> | null} meta Extra details.
 */

/**
 * Fetch a page of the audit log, the newest events first.
 * @param {object} [options] Options.
 * @param {number} [options.before] ID of the oldest event loaded so far, to fetch the page of
 * events older than it.
 * @returns {Promise<{ events: AuditEvent[], hasMore: boolean }>} Events and whether there are older
 * ones than those returned.
 * @throws {Error} When the service refuses the request, e.g. because the user isn’t an admin.
 */
export const fetchAuditEvents = async ({ before } = {}) => {
  const { events, has_more: hasMore } = await fetchWithSession(
    before === undefined ? '/v1/audit' : `/v1/audit?before=${before}`,
  );

  return { events, hasMore };
};

/**
 * Get the name to show for the user who did an event.
 * @param {AuditEvent} event Event.
 * @returns {string} Username, the ID of a user who has been deleted since, or an empty string if it
 * wasn’t a user.
 */
export const getAuditActorLabel = ({ actor }) => actor?.username ?? actor?.id ?? '';

/**
 * Get the details of an event as a short text.
 * @param {AuditEvent} event Event.
 * @returns {string} The details as JSON, or an empty string if there are none.
 */
export const getAuditDetails = ({ meta }) =>
  meta && Object.keys(meta).length ? JSON.stringify(meta) : '';

/**
 * Get what to show for what an event happened to.
 * @param {AuditEvent} event Event.
 * @returns {string} Username of a user, otherwise the target as recorded, or an empty string if
 * there’s none.
 */
export const getAuditTargetLabel = ({ target, target_username: username }) =>
  username ?? target ?? '';
