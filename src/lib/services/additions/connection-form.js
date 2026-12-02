import {
  createGiteaFormValues,
  getGiteaConnection,
  isGiteaFormReady,
} from '$lib/services/additions/gitea-connection-form';
import {
  createGitLabFormValues,
  getGitLabConnection,
  isGitLabFormReady,
} from '$lib/services/additions/gitlab-connection-form';

/**
 * @import { GiteaFormValues } from '$lib/services/additions/gitea-connection-form';
 * @import { GitLabFormValues } from '$lib/services/additions/gitlab-connection-form';
 * @import { GiteaConnection, GitLabConnection } from '$lib/services/additions/setup.svelte';
 */

/*
 * The form connecting Sveltia CMS Additions to the site’s Git host, in the setup wizard and in the
 * Administration section: GitLab’s, with two tokens, or Gitea’s and Forgejo’s, with two bot
 * accounts.
 */

/**
 * Values of the connection form of the Git host.
 * @typedef {GiteaFormValues | GitLabFormValues} ConnectionFormValues
 */

/**
 * What the service is connected with, as far as the form can be filled in from it: the
 * credentials themselves are never given back.
 * @typedef {object} ConnectionPrefill
 * @property {string} [url] URL of the instance.
 * @property {string} [repository] Repository or project path.
 * @property {{ editor: string, viewer: string }} [bots] Usernames of the bot accounts, on Gitea
 * and Forgejo.
 */

/**
 * The connection form of a Git host.
 * @typedef {object} ConnectionForm
 * @property {(prefill?: ConnectionPrefill) => ConnectionFormValues} create Create the values,
 * filled in with what’s known.
 * @property {(values: ConnectionFormValues) => boolean} isReady Whether the form can be submitted.
 * @property {(values: ConnectionFormValues) => GiteaConnection | GitLabConnection} toRequest Build
 * the connection to send to the service.
 * @property {(values: ConnectionFormValues) => ConnectionFormValues} clearSecrets Get the values
 * without the credentials and the OAuth secret, which aren’t kept once sent.
 */

/**
 * GitLab’s form, with two tokens.
 * @type {ConnectionForm}
 */
const GITLAB_FORM = {
  /**
   * Create the values.
   * @param {ConnectionPrefill} [prefill] What’s known.
   * @returns {GitLabFormValues} Values.
   */
  create: ({ url, repository } = {}) => createGitLabFormValues({ url, project: repository }),
  /**
   * Check whether the form can be submitted.
   * @param {ConnectionFormValues} values Values.
   * @returns {boolean} Result.
   */
  isReady: (values) => isGitLabFormReady(/** @type {GitLabFormValues} */ (values)),
  /**
   * Build the connection to send.
   * @param {ConnectionFormValues} values Values.
   * @returns {GitLabConnection} Connection.
   */
  toRequest: (values) => getGitLabConnection(/** @type {GitLabFormValues} */ (values)),
  /**
   * Forget the tokens and the OAuth secret.
   * @param {ConnectionFormValues} values Values.
   * @returns {ConnectionFormValues} Values.
   */
  clearSecrets: (values) => ({ ...values, editorToken: '', viewerToken: '', clientSecret: '' }),
};

/**
 * Gitea’s and Forgejo’s form, with two bot accounts.
 * @type {ConnectionForm}
 */
const GITEA_FORM = {
  /**
   * Create the values.
   * @param {ConnectionPrefill} [prefill] What’s known.
   * @returns {GiteaFormValues} Values.
   */
  create: ({ url, repository, bots } = {}) =>
    createGiteaFormValues({
      url,
      repo: repository,
      editorLogin: bots?.editor,
      viewerLogin: bots?.viewer,
    }),
  /**
   * Check whether the form can be submitted.
   * @param {ConnectionFormValues} values Values.
   * @returns {boolean} Result.
   */
  isReady: (values) => isGiteaFormReady(/** @type {GiteaFormValues} */ (values)),
  /**
   * Build the connection to send.
   * @param {ConnectionFormValues} values Values.
   * @returns {GiteaConnection} Connection.
   */
  toRequest: (values) => getGiteaConnection(/** @type {GiteaFormValues} */ (values)),
  /**
   * Forget the bots’ passwords and the OAuth secret.
   * @param {ConnectionFormValues} values Values.
   * @returns {ConnectionFormValues} Values.
   */
  clearSecrets: (values) => ({
    ...values,
    editorPassword: '',
    viewerPassword: '',
    clientSecret: '',
  }),
};

/**
 * Get the connection form of a Git host.
 * @param {string} provider ID of the Git host, e.g. `gitlab` or `forgejo`.
 * @returns {ConnectionForm} Form.
 */
export const getConnectionForm = (provider) => (provider === 'gitlab' ? GITLAB_FORM : GITEA_FORM);
