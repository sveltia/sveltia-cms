import { getOAuthProperty, isOAuthComplete } from '$lib/services/additions/oauth-form';
import { DATE_FORMAT_OPTIONS, getDateTimeFormatter } from '$lib/services/utils/date';

/**
 * @import { GitLabConnection } from '$lib/services/additions/setup.svelte';
 */

/*
 * Helpers of the form connecting Sveltia CMS Additions to a GitLab project, shown in the setup
 * wizard and in the Administration section, which only work with what they’re given.
 */

/**
 * Values of the GitLab connection form.
 * @typedef {object} GitLabFormValues
 * @property {string} url URL of the instance.
 * @property {string} project Project path, e.g. `group/project`.
 * @property {string} editorToken Token with the Developer role.
 * @property {string} viewerToken Token with the Reporter role.
 * @property {string} clientId Client ID of the OAuth application.
 * @property {string} clientSecret Client secret of the OAuth application.
 * @property {boolean} removeOAuth Whether to remove the current OAuth application, which is only
 * offered when replacing a connection.
 */

/**
 * Create the values of the GitLab connection form. The tokens and the OAuth application are never
 * filled in, as the service doesn’t give them back.
 * @param {object} [prefill] Values to fill in.
 * @param {string} [prefill.url] URL of the instance.
 * @param {string} [prefill.project] Project path.
 * @returns {GitLabFormValues} Values.
 */
export const createGitLabFormValues = ({ url = '', project = '' } = {}) => ({
  url,
  project,
  editorToken: '',
  viewerToken: '',
  clientId: '',
  clientSecret: '',
  removeOAuth: false,
});

/**
 * Check whether the GitLab connection form can be submitted: the instance, the project and both
 * tokens are filled in, and the OAuth application is either empty or complete. The service checks
 * the rest, e.g. the tokens’ roles and scopes.
 * @param {GitLabFormValues} values Values.
 * @returns {boolean} Result.
 */
export const isGitLabFormReady = (values) =>
  [values.url, values.project, values.editorToken, values.viewerToken].every(
    (value) => !!value.trim(),
  ) && isOAuthComplete(values);

/**
 * Build the connection to send to the service from the form, with the OAuth application left out,
 * `null` or set as `getOAuthProperty()` says.
 * @param {GitLabFormValues} values Values.
 * @returns {GitLabConnection} Connection.
 */
export const getGitLabConnection = (values) => ({
  url: values.url.trim(),
  project: values.project.trim(),
  editor_token: values.editorToken.trim(),
  viewer_token: values.viewerToken.trim(),
  ...getOAuthProperty(values),
});

/**
 * Date options of a token’s expiry, which is a calendar date: it’s formatted in UTC, so it’s the
 * same day wherever the admin is.
 * @type {Intl.DateTimeFormatOptions}
 */
const EXPIRY_FORMAT_OPTIONS = { ...DATE_FORMAT_OPTIONS, timeZone: 'UTC' };

/**
 * Format the expiry date of a token, as the service gives it.
 * @param {string} date Date, as `YYYY-MM-DD`.
 * @param {string | null | undefined} locale Locale. Default: the user’s.
 * @returns {string} Formatted date, e.g. `Mar 1, 2027`.
 */
export const formatTokenExpiry = (date, locale) =>
  getDateTimeFormatter(locale, EXPIRY_FORMAT_OPTIONS).format(new Date(`${date}T00:00:00Z`));
