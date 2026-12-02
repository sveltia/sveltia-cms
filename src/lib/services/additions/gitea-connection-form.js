import { getOAuthProperty, isOAuthComplete } from '$lib/services/additions/oauth-form';

/**
 * @import { GiteaConnection } from '$lib/services/additions/setup.svelte';
 */

/*
 * Helpers of the form connecting Sveltia CMS Additions to a Gitea or Forgejo instance, shown in the
 * setup wizard and in the Administration section, which only work with what they’re given.
 */

/**
 * Values of the Gitea or Forgejo connection form.
 * @typedef {object} GiteaFormValues
 * @property {string} url URL of the instance.
 * @property {string} repo Repository, as `owner/name`.
 * @property {string} editorLogin Username of the editor bot.
 * @property {string} editorPassword Password of the editor bot.
 * @property {string} viewerLogin Username of the viewer bot.
 * @property {string} viewerPassword Password of the viewer bot.
 * @property {string} clientId Client ID of the OAuth application.
 * @property {string} clientSecret Client secret of the OAuth application.
 * @property {boolean} removeOAuth Whether to remove the current OAuth application, which is only
 * offered when replacing a connection.
 */

/**
 * Create the values of the connection form. The passwords and the OAuth application are never
 * filled in, as the service doesn’t give them back.
 * @param {object} [prefill] Values to fill in.
 * @param {string} [prefill.url] URL of the instance.
 * @param {string} [prefill.repo] Repository.
 * @param {string} [prefill.editorLogin] Username of the editor bot.
 * @param {string} [prefill.viewerLogin] Username of the viewer bot.
 * @returns {GiteaFormValues} Values.
 */
export const createGiteaFormValues = ({
  url = '',
  repo = '',
  editorLogin = '',
  viewerLogin = '',
} = {}) => ({
  url,
  repo,
  editorLogin,
  editorPassword: '',
  viewerLogin,
  viewerPassword: '',
  clientId: '',
  clientSecret: '',
  removeOAuth: false,
});

/**
 * Check whether the connection form can be submitted: the instance, the repository and both bot
 * accounts are filled in, and the OAuth application is either empty or complete. The service
 * checks the rest, e.g. whether the bot accounts can be used.
 * @param {GiteaFormValues} values Values.
 * @returns {boolean} Result.
 */
export const isGiteaFormReady = (values) =>
  [values.url, values.repo, values.editorLogin, values.viewerLogin].every(
    (value) => !!value.trim(),
  ) &&
  !!values.editorPassword &&
  !!values.viewerPassword &&
  isOAuthComplete(values);

/**
 * Build the connection to send to the service from the form. The OAuth application is left out
 * when its fields are empty, which keeps the current one, and is `null` when it’s being removed.
 * Passwords are sent as typed, since spaces may be part of them.
 * @param {GiteaFormValues} values Values.
 * @returns {GiteaConnection} Connection.
 */
export const getGiteaConnection = (values) => ({
  url: values.url.trim(),
  repo: values.repo.trim(),
  editor: { login: values.editorLogin.trim(), password: values.editorPassword },
  viewer: { login: values.viewerLogin.trim(), password: values.viewerPassword },
  ...getOAuthProperty(values),
});
