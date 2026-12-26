import { _ } from '@sveltia/i18n';

import { getConnectionErrorKey, getFailureMessage } from '$lib/services/app/connectivity';
import { isBranchOverridden } from '$lib/services/backends/branch-selection';

/**
 * @import { RepositoryPath } from '$lib/types/private';
 */

/**
 * Message of the error thrown when the signed-in user doesn’t have access to the repository. The
 * sign-in flow checks for it to clear the cached credentials, so it has to stay the same across all
 * backends.
 */
export const NOT_COLLABORATOR_ERROR_MESSAGE = 'Not a collaborator of the repository';

/**
 * Error whose message is localized, to be shown to the user as is. It’s the `cause` of an error
 * created with {@link createLocalizedError}, which tells it apart from the `cause` of an API error:
 * a plain object with the response status and the server’s own message, in English.
 */
class LocalizedError extends Error {}

/**
 * Create an error whose message is meant for developers and whose cause carries a localized message
 * to be shown to the user.
 * @param {string} message Error message in English.
 * @param {string} key Localized string key for the cause.
 * @param {Record<string, any>} [values] Values to be interpolated into the localized string.
 * @returns {Error} Error.
 */
export const createLocalizedError = (message, key, values) =>
  new Error(message, { cause: new LocalizedError(values ? _(key, { values }) : _(key)) });

/**
 * Create the error to throw when the last commit on the configured branch can’t be retrieved,
 * because the repository or the branch can’t be found.
 * @param {'repository_not_found' | 'branch_not_found'} key I18n key of the message to show.
 * @param {{ repo: string, branch?: string }} values Repository name, and the branch name for a
 * missing branch, to show in the message.
 * @returns {Error} Error.
 */
export const createLastCommitError = (key, values) =>
  createLocalizedError('Failed to retrieve the last commit hash.', key, {
    ...values,
    // The message is rendered as Markdown, and a branch from the URL can have characters that
    // would turn into a link. `.` is escaped too, to keep `www.example.com` from becoming one
    ...(values.branch !== undefined &&
      isBranchOverridden() && {
        branch: values.branch.replace(/[\\`*_[\]()<>&!#~|.:@]/g, '\\$&'),
      }),
  });

/**
 * Get the message to show the user when something has failed. An error created with
 * {@link createLocalizedError} says what went wrong, which may be something trying again wouldn’t
 * change. An API error’s own message isn’t meant for the user, so any other error gets the generic
 * message given, followed by the reason if the server couldn’t be reached.
 * @param {any} ex Error.
 * @param {string} fallback I18n key of the message for any other error.
 * @returns {string} Localized message.
 */
export const getErrorMessage = (ex, fallback) =>
  (ex?.cause instanceof LocalizedError && ex.cause.message) ||
  getFailureMessage(fallback, getConnectionErrorKey(ex));

/**
 * Create the error to throw when the signed-in user can’t see the configured repository, or their
 * token can’t be used to read it. It carries the shared message, which the sign-in flow looks for
 * to drop the cached credentials, so the user gets the sign-in form rather than the same error on
 * every reload.
 * @param {string} repo Repository name.
 * @returns {Error} Error to throw.
 */
export const createNoAccessError = (repo) =>
  createLocalizedError(NOT_COLLABORATOR_ERROR_MESSAGE, 'repository_no_access', { repo });

/**
 * Create the error to throw when the signed-in user can read the configured repository but can’t
 * push to it, e.g. a collaborator with the read or triage role on GitHub, or the Reporter role on
 * GitLab. It carries the shared message, so the sign-in flow drops the cached credentials just like
 * it does when the user has no access at all, but tells the user it’s write access that’s missing.
 * @param {string} repo Repository name.
 * @returns {Error} Error to throw.
 */
export const createNoWriteAccessError = (repo) =>
  createLocalizedError(NOT_COLLABORATOR_ERROR_MESSAGE, 'repository_no_write_access', { repo });

/**
 * Create the error to throw when the signed-in user can’t push to the configured repository: one
 * saying write access is missing if they can at least read it, or one saying there is no access at
 * all otherwise. See {@link createNoWriteAccessError} and {@link createNoAccessError}.
 * @param {string} repo Repository name.
 * @param {boolean} [canRead] Whether the user can read the repository.
 * @returns {Error} Error to throw.
 */
export const createPermissionError = (repo, canRead) =>
  canRead ? createNoWriteAccessError(repo) : createNoAccessError(repo);

/**
 * Create the error to throw when the configured repository couldn’t be read while checking the
 * signed-in user’s access to it. A refusal means the user has no access, and the shared message is
 * what the sign-in flow looks for to drop the cached credentials, so the user gets the sign-in form
 * rather than the same error on every reload. Anything else, like a rate limit, an outage or a
 * network error, leaves the question unanswered. Reading that as “no access” would clear the
 * credentials and sign the user out over something passing, so it’s reported as a failed check.
 * @param {RepositoryPath} repository Configured repository.
 * @param {number | undefined} status HTTP status the request was refused with. `undefined` for a
 * request that wasn’t answered, or one whose status doesn’t tell, like a rate limit answered with a
 * 403.
 * @returns {Error} Error.
 */
export const toRepositoryAccessError = ({ owner, repo }, status) => {
  // A 401 means the token has expired or been revoked, and a 403 that it lacks the scope. A private
  // repository answers someone without access with a 404, so its existence isn’t leaked; a mistyped
  // name can’t be told apart from that, but the message names the repository it looked for
  if (status === 401 || status === 403 || status === 404) {
    return createNoAccessError(repo);
  }

  return createLocalizedError(
    'Failed to check the repository permission.',
    'open_authoring.permission_check_failed',
    { repo: `${owner}/${repo}` },
  );
};
