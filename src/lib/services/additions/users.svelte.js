import { getSiteId } from '$lib/services/additions/auth.svelte';
import { derivePrehash } from '$lib/services/additions/kdf';
import { fetchWithSession } from '$lib/services/additions/session-api';
import { generatePassword } from '$lib/services/additions/user-form';
import { getAdditionsProvider } from '$lib/services/app/additions';
import { cmsConfig } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';
import { isSameAccount } from '$lib/services/user/stored-account';
import { createGeneration } from '$lib/services/utils/generation';

/**
 * @import { UserChanges } from '$lib/services/additions/user-form';
 */

/**
 * Account a user signs in with on the Git host, e.g. GitHub.
 * @typedef {object} AdditionsProviderAccount
 * @property {string} login Username there.
 * @property {boolean} waiting_for_sign_in Whether the user hasn’t signed in with it yet.
 */

/**
 * A user as the Sveltia CMS Additions API returns it. The account the user signs in with on the
 * Git host, an {@link AdditionsProviderAccount} or `null`, comes under the provider ID, e.g.
 * `github`; see `getProviderAccount()`.
 * @typedef {object} AdditionsUser
 * @property {string} id ID.
 * @property {string} username Username.
 * @property {string} name Display name.
 * @property {string | null} email Email.
 * @property {'admin' | 'editor' | 'viewer'} role Role.
 * @property {boolean} disabled Whether the user is disabled.
 * @property {boolean} must_change_password Whether the user still has a temporary password.
 * @property {string} created_at Creation date.
 * @property {string | null} [last_sign_in_at] Last sign-in date.
 * @property {number} [pending_token_revocations] Tokens for the Git host still to be revoked.
 * @property {string[]} [sign_in_methods] How the user can sign in: `password`, or the provider ID,
 * e.g. `github`.
 * @property {string | null} [sign_up_rule] ID of the sign-up rule that created the user, until an
 * admin adopts them.
 */

/**
 * A rule that creates an account for a member of an organization on the Git host who signs in
 * without one.
 * @typedef {object} SignUpRule
 * @property {string} [id] ID, given by the service.
 * @property {string} type Type, e.g. `github_org`, or `gitlab_group` for a GitLab group; see
 * `getAdditionsRuleType()`. Rules of another provider are ignored by the service.
 * @property {string} org Organization.
 * @property {'editor' | 'viewer'} role Role of the accounts it creates.
 */

/**
 * GitHub settings and their state, as the API checks them with GitHub.
 * @typedef {object} AdditionsGitHubStatus
 * @property {'not_registered' | 'key_missing' | 'key_rejected' | 'not_installed' | 'suspended' |
 * 'unreachable' | 'ok'} status Connection state.
 * @property {{ id: number, slug: string, owner: string, html_url: string, settings_url: string }
 * | null} app Registered app.
 * @property {{ owner: string, name: string } | null} installation Repository the app is installed
 * on.
 * @property {{ name: string, protection: 'protected' | 'bypassed' | 'unprotected' } | null}
 * default_branch Default branch and whether rulesets protect it from force pushes and deletion.
 * @property {string[]} [missing_permissions] Permissions the app asks for that the installation
 * hasn’t accepted, e.g. `checks` and `deployments` on an app created before deploy previews needed
 * them. Missing from versions of the service that don’t check them.
 * @property {string | null} [installation_url] Installation’s settings page on GitHub.
 */

/**
 * Connection to a Gitea or Forgejo instance, or a GitLab project, and its state, as the API checks
 * it with the instance.
 * @typedef {object} AdditionsConnectionStatus
 * @property {'not_connected' | 'credentials_missing' | 'credentials_rejected' | 'unreachable' |
 * 'ok'} status Connection state.
 * @property {string} [reason] Error code of a bot account the instance doesn’t accept.
 * @property {string} [url] URL of the instance.
 * @property {string} [repository] Repository, as `owner/name`.
 * @property {boolean} [repository_tokens] Whether the tokens are limited to the repository.
 * @property {boolean} [repository_tokens_unverified] Whether the service couldn’t confirm that the
 * tokens are limited to the repository, on Forgejo or a connection saved before it was checked.
 * @property {{ editor: string, viewer: string }} [bots] Usernames of the bot accounts, on Gitea
 * and Forgejo.
 * @property {{ editor: { username: string, expires_at: string | null }, viewer: { username: string,
 * expires_at: string | null } }} [tokens] Users the tokens belong to and the tokens’ expiry, on
 * GitLab.
 * @property {boolean | null} [default_branch_writable] Whether the editor token can push to the
 * default branch, which GitLab protects so only Maintainers can by default.
 * @property {boolean} [oauth] Whether people can sign in through an OAuth application.
 * @property {string} [default_branch] Default branch.
 */

/**
 * Whether Sveltia CMS Additions can send email.
 * @typedef {object} AdditionsEmailStatus
 * @property {boolean} available Whether something can send email: the platform, e.g. as the
 * Cloudflare binding is configured, or an email provider with its API key.
 * @property {{ address: string, name: string } | null} sender Address emails come from, and its
 * display name, which may be empty, if an admin has set one.
 * @property {string} [provider] What sends email: `platform`, or an email provider, e.g. `resend`.
 * Missing in an older release of the service, which only sends through the platform.
 * @property {string[]} [providers] What can be chosen to send email.
 * @property {boolean} [platform_available] Whether the platform can send email.
 * @property {boolean} [api_key_set] Whether the email provider’s API key is saved.
 */

/**
 * State of the Users page.
 * @typedef {object} AdditionsUsersState
 * @property {AdditionsUser[]} users Users.
 * @property {string[]} allowedDomains Allowed domains.
 * @property {'user' | 'bot'} commitAuthor Who appears as the author of the commits: the person, or
 * the app with the person as co-author.
 * @property {Record<string, boolean>} signInMethods Sign-in methods besides the password, keyed by
 * provider ID, e.g. `{ github: true }`.
 * @property {SignUpRule[]} signUpRules Sign-up rules.
 * @property {boolean | undefined} signUpPaused Whether no account is created by a sign-up rule,
 * e.g. since Start Over unlinked every account, or `undefined` for an older release of the service,
 * which can’t pause them.
 * @property {'default' | 'email' | undefined} signInPage Layout of the sign-in page: `default`, or
 * `email` with only the email address to send a link to, or `undefined` for an older release of
 * the service, which has no such setting.
 * @property {AdditionsEmailStatus | undefined} email Whether the service can send email, and from
 * whom, which signing in with a link sent by email needs, or `undefined` for an older release of
 * the service, which can’t.
 * @property {string[]} cmsPages CMS pages a sign-in link sent by email may lead to, one per
 * domain, each the page an admin last saved the sign-in settings from there.
 * @property {Record<string, 'public' | 'none'>} limitedRuleGroups Groups of the sign-up rules whose
 * members the service can see only some of, `public` ones, or `none` of, e.g. as the bot isn’t a
 * member of a Gitea organization, keyed by the group as saved.
 * @property {{ current: string, latest: string } | undefined} update Newer release of the service,
 * if there is one.
 * @property {boolean} updateChecked Whether the check for a newer release has been done, or is
 * being done, so it’s done once a session rather than whenever the Administration page opens.
 * @property {boolean} loaded Whether the settings have been loaded, which are edited from a copy of
 * them.
 * @property {AdditionsGitHubStatus | undefined} github GitHub settings and their state.
 * @property {AdditionsConnectionStatus | undefined} connection Connection to a Gitea or Forgejo
 * instance and its state.
 */

/**
 * Get the sign-in methods besides the password before they’re loaded: signing in with the Git host
 * is off. The configuration isn’t known yet when this module is loaded, which then leaves them
 * empty.
 * @returns {Record<string, boolean>} Methods.
 */
const getDefaultSignInMethods = () =>
  cmsConfig.current ? { [getAdditionsProvider()]: false } : {};

/**
 * Get the state of the Users page before anything is loaded.
 * @returns {AdditionsUsersState} State.
 */
const getInitialState = () => ({
  users: [],
  allowedDomains: [],
  commitAuthor: 'user',
  signInMethods: getDefaultSignInMethods(),
  signUpRules: [],
  signUpPaused: undefined,
  signInPage: undefined,
  email: undefined,
  cmsPages: [],
  limitedRuleGroups: {},
  update: undefined,
  updateChecked: false,
  loaded: false,
  github: undefined,
  connection: undefined,
});

/**
 * State of the Users page.
 */
export const additionsUsers = $state(getInitialState());

/**
 * Generation of the users and settings, which is bumped once they’ve been forgotten, so a request
 * still in flight when the admin signs out doesn’t bring them back.
 */
const generation = createGeneration();

/**
 * Derive the prehash of a password for a user, which is all the service ever sees of it.
 * @param {string} username Username.
 * @param {string} password Password.
 * @returns {Promise<string>} Prehash.
 */
const getPrehash = async (username, password) =>
  derivePrehash({ siteId: await getSiteId(), username, password });

/**
 * Load the site settings: the allowed domains, the commit author, the sign-in methods and the
 * sign-up rules.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the request, e.g. because the user isn’t an admin.
 */
export const loadSiteSettings = async () => {
  const isCurrent = generation.capture();
  const settings = await fetchWithSession('/v1/settings');

  if (!isCurrent()) {
    return;
  }

  // An older release of the service lacks the newer settings; the CMS is updated on its own, and
  // may run ahead of it
  Object.assign(additionsUsers, {
    allowedDomains: settings.allowed_domains ?? [],
    commitAuthor: settings.commit_author ?? 'user',
    signInMethods: settings.sign_in_methods ?? getDefaultSignInMethods(),
    signUpRules: settings.sign_up_rules ?? [],
    signUpPaused: settings.sign_up_paused,
    signInPage: settings.sign_in_page,
    email: settings.email,
    cmsPages: settings.cms_pages ?? [],
    limitedRuleGroups: settings.limited_rule_groups ?? {},
    loaded: true,
  });
};

/**
 * Load the users, and again after a change, whether it succeeded or not, so the page shows what the
 * service has, e.g. the previous role after a refused change.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the request, e.g. because the user isn’t an admin.
 */
const refreshUsers = async () => {
  const isCurrent = generation.capture();
  const { users } = await fetchWithSession('/v1/users');

  if (isCurrent()) {
    additionsUsers.users = users;
  }
};

/**
 * Load the users and the site settings, which the Users section needs to add and edit users.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the request, e.g. because the user isn’t an admin.
 */
export const loadUsers = async () => {
  await Promise.all([refreshUsers(), loadSiteSettings()]);
};

/**
 * Run a change, then load the users again, even if the change failed. Whether the change worked is
 * what’s reported: the list failing to load afterwards doesn’t make it fail, nor replace its error.
 * An admin who has just given up the role can’t list the users any more, so it isn’t tried.
 * @param {() => Promise<void>} change Change.
 * @returns {Promise<void>}
 */
const changeUsers = async (change) => {
  try {
    await change();
  } finally {
    if (user.account?.role === 'admin') {
      try {
        await refreshUsers();
      } catch {
        // The list shows what it had; the next change or visit loads it again
      }
    }
  }
};

/**
 * Create a user, who signs in with a generated temporary password, with the account on the Git
 * host the admin names, or with a link sent to their email address.
 * @param {object} args Arguments.
 * @param {string} args.username Username.
 * @param {string} args.name Display name.
 * @param {string} [args.email] Email.
 * @param {'admin' | 'editor' | 'viewer'} args.role Role.
 * @param {string} [args.account] Username on the Git host, e.g. GitHub. The user then signs in
 * with that account instead of a password.
 * @param {boolean} [args.emailOnly] Whether the user signs in with a link sent to their email
 * address instead of a password, which needs signing in with such a link to be on.
 * @returns {Promise<string>} Temporary password, which the admin passes on to the user, or an empty
 * string for a user without one. It’s shown once and never stored.
 * @throws {Error} When the service refuses the request, e.g. because the username is taken.
 */
export const createUser = async ({ username, name, email, role, account, emailOnly = false }) => {
  const password = account || (emailOnly && email) ? '' : generatePassword();

  await changeUsers(async () => {
    await fetchWithSession('/v1/users', {
      method: 'POST',
      body: {
        username,
        name,
        email: email || null,
        role,
        ...(account ? { [getAdditionsProvider()]: account } : {}),
        ...(password ? { prehash: await getPrehash(username, password) } : {}),
      },
    });
  });

  return password;
};

/**
 * Change a user’s name, email, role, account on the Git host or status. Changing the role or
 * disabling the user revokes their tokens for the Git host on the service.
 * @param {string} id User ID.
 * @param {UserChanges & { disabled?: boolean, adopted?: boolean }} changes Changes. `adopted`
 * stops checking a user created by a sign-up rule against it.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the change, e.g. for the last admin.
 */
export const updateUser = async (id, changes) => {
  const currentUser = user.account;

  const isSelf =
    additionsUsers.users.find((target) => target.id === id)?.username === currentUser?.login;

  // The service takes the account on the Git host under the provider ID
  const { account, ...rest } = changes;

  await changeUsers(async () => {
    await fetchWithSession(`/v1/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { ...rest, ...(account !== undefined ? { [getAdditionsProvider()]: account } : {}) },
    });

    // An admin who changes their own details sees the change straight away, e.g. losing this page
    // with another role, or the new name in the account menu and the Account settings panel. It’s
    // not for someone else who has signed in meanwhile
    if (isSelf && currentUser && user.account && isSameAccount(user.account, currentUser)) {
      const { name, email, role } = changes;

      user.account = {
        ...user.account,
        ...(name ? { name } : {}),
        ...(email !== undefined ? { email: email ?? undefined } : {}),
        ...(role ? { role: /** @type {any} */ (role) } : {}),
      };
    }
  });
};

/**
 * Reset a user’s password to a generated temporary one, which signs them out everywhere.
 * @param {AdditionsUser} target User.
 * @returns {Promise<string>} Temporary password.
 * @throws {Error} When the service refuses the request.
 */
export const resetPassword = async (target) => {
  const password = generatePassword();

  await changeUsers(async () => {
    await fetchWithSession(`/v1/users/${encodeURIComponent(target.id)}/password`, {
      method: 'POST',
      body: { prehash: await getPrehash(target.username, password) },
    });
  });

  return password;
};

/**
 * Sign a user out everywhere, which also revokes their GitHub tokens.
 * @param {string} id User ID.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the request.
 */
export const signOutUser = async (id) => {
  await changeUsers(async () => {
    await fetchWithSession(`/v1/users/${encodeURIComponent(id)}/sessions`, { method: 'DELETE' });
  });
};

/**
 * Delete a user.
 * @param {string} id User ID.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the request, e.g. for the last admin.
 */
export const deleteUser = async (id) => {
  await changeUsers(async () => {
    await fetchWithSession(`/v1/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
  });
};

/**
 * Keep the users and site settings an admin has loaded for as long as they’re signed in. Whoever
 * signs in next, maybe on the same tab, doesn’t see them, nor a form enabled as if they were
 * loaded.
 * @returns {() => void} Function that forgets them.
 */
export const startUsers = () => () => {
  generation.bump();
  Object.assign(additionsUsers, getInitialState());
};
