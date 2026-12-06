import { _ } from '@sveltia/i18n';

import { getAdditionsProvider, getAdditionsProviderLabel } from '$lib/services/app/additions';
import { encodeMagicLinkData } from '$lib/services/user/magic-link';

/**
 * @import { AdditionsProviderAccount, AdditionsUser } from '$lib/services/additions/users.svelte';
 */

/*
 * Helpers of the user form and list on the Users page, which only work with what they’re given.
 */

/**
 * Roles, from the most to the least privileged.
 */
export const ROLES = /** @type {const} */ (['admin', 'editor', 'viewer']);

/**
 * Roles a sign-up rule can give: anyone but an admin, who is always added by another admin.
 */
export const SIGN_UP_ROLES = /** @type {const} */ (['editor', 'viewer']);

/**
 * Characters of a generated password, without the ones that are easy to mix up, such as `0` and
 * `o`, or `1` and `l`, since an admin passes the password on by hand.
 */
// cspell:disable-next-line
const PASSWORD_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/**
 * Generate a temporary password: four groups of four characters, about 80 bits of randomness, easy
 * to read out or type. The user has to change it at the first sign-in.
 * @returns {string} Password, e.g. `kq7m-x2pd-9vbt-h4wn`.
 */
export const generatePassword = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length])
    .join('')
    .replace(/(.{4})(?=.)/g, '$1-');

/**
 * Changes to a user made in the Edit User dialog.
 * @typedef {object} UserChanges
 * @property {string} [name] Name.
 * @property {string | null} [email] Email, or `null` to remove it.
 * @property {string} [role] Role.
 * @property {string | null} [account] Username on the Git host, e.g. GitHub, or `null` to stop
 * signing in with it.
 */

/**
 * Values of the user form.
 * @typedef {object} UserFormValues
 * @property {string} name Name.
 * @property {string} username Username.
 * @property {string} email Email.
 * @property {string} role Role.
 * @property {string} account Username on the Git host, e.g. GitHub.
 * @property {boolean} emailOnly Whether a new user signs in with a link sent by email instead of a
 * temporary password.
 */

/**
 * A temporary password to show once, with the user it belongs to.
 * @typedef {object} IssuedPassword
 * @property {string} username Username.
 * @property {string} name Name.
 * @property {string} email Email, or an empty string without one.
 * @property {string} password Temporary password.
 * @property {boolean} reset Whether the password has been reset, rather than the user added.
 */

/**
 * Get the account a user signs in with on the Git host the site uses, e.g. GitHub, which the
 * service keys by the provider ID.
 * @param {AdditionsUser} target User.
 * @returns {AdditionsProviderAccount | null | undefined} Account, if the user has one.
 */
export const getProviderAccount = (target) =>
  /** @type {Record<string, any>} */ (target)[getAdditionsProvider()];

/**
 * Get the values of an empty user form, to add a user.
 * @param {object} [options] Options.
 * @param {boolean} [options.emailOnly] Whether the new user signs in with a link sent by email by
 * default, e.g. on a site whose sign-in page only offers that.
 * @returns {UserFormValues} Values.
 */
export const getEmptyUserFormValues = ({ emailOnly = false } = {}) => ({
  name: '',
  username: '',
  email: '',
  role: 'editor',
  account: '',
  emailOnly,
});

/**
 * Check whether the Add User form has what a new user needs: a username and a name, and an email
 * address for someone who signs in with a link sent to it, unless they sign in with the Git host.
 * @param {UserFormValues} values Form values.
 * @returns {boolean} Whether the user can be added.
 */
export const isNewUserReady = (values) =>
  !!values.username.trim() &&
  !!values.name.trim() &&
  (!values.emailOnly || !!values.email.trim() || !!values.account.trim());

/**
 * Get the details of a new user from the Add User form, as the service takes them: usernames are
 * lower case, and a username on the Git host, if any, or signing in with a link sent by email,
 * replaces the password.
 * @param {UserFormValues} values Form values.
 * @returns {{ username: string, name: string, email: string, role: 'admin' | 'editor' | 'viewer',
 * account?: string, emailOnly: boolean }} New user.
 */
export const getNewUser = ({ username, name, email, role, account, emailOnly }) => ({
  username: username.trim().toLowerCase(),
  name: name.trim(),
  email: email.trim(),
  role: /** @type {'admin' | 'editor' | 'viewer'} */ (role),
  account: account.trim() || undefined,
  emailOnly: emailOnly && !!email.trim() && !account.trim(),
});

/**
 * Get the values of the user form for an existing user, to edit them.
 * @param {AdditionsUser} target User.
 * @returns {UserFormValues} Values.
 */
export const getUserFormValues = (target) => ({
  name: target.name,
  username: target.username,
  email: target.email ?? '',
  role: target.role,
  account: getProviderAccount(target)?.login ?? '',
  emailOnly: false,
});

/**
 * Check whether a user can sign in a certain way.
 * @param {AdditionsUser} target User.
 * @param {string} method Method: `password`, `email` for a link sent by email, or the provider ID.
 * @returns {boolean} Result, `false` if an older release of the service doesn’t say.
 */
const hasSignInMethod = (target, method) => !!target.sign_in_methods?.includes(method);

/**
 * Check whether a user can only sign in with their account on the Git host, so it can’t be removed
 * without locking them out. Resetting their password gives them another way in.
 * @param {AdditionsUser} target User.
 * @returns {boolean} Result.
 */
export const isProviderOnly = (target) =>
  !!getProviderAccount(target) && !hasSignInMethod(target, 'password');

/**
 * Check whether an active user could no longer sign in once signing in with a link sent by email is
 * turned off: they have neither a password nor an account on the Git host.
 * @param {AdditionsUser} target User.
 * @returns {boolean} Result.
 */
export const isLockedOutWithoutEmailLink = (target) =>
  !target.disabled &&
  !!target.sign_in_methods &&
  !hasSignInMethod(target, 'password') &&
  !getProviderAccount(target);

/**
 * Check whether an active user could no longer sign in once signing in with the Git host is turned
 * off: they have no password, and can’t get a link by email either.
 * @param {AdditionsUser} target User.
 * @param {object} options Options.
 * @param {boolean} options.emailLink Whether people can sign in with a link sent by email.
 * @returns {boolean} Result.
 */
export const isLockedOutWithoutProvider = (target, { emailLink }) =>
  !target.disabled && isProviderOnly(target) && !(emailLink && target.email);

/**
 * Work out what has been changed in the Edit User dialog, so only that is sent. Emails and
 * usernames on the Git host are compared case-insensitively, as the service treats them.
 * @param {AdditionsUser} target User being edited.
 * @param {UserFormValues} values Form values.
 * @param {object} options Options.
 * @param {boolean} options.includeAccount Whether the form shows the username on the Git host.
 * @returns {UserChanges} Changes, empty if there are none.
 */
export const getUserChanges = (target, values, { includeAccount }) => {
  /** @type {UserChanges} */
  const changes = {};
  const name = values.name.trim();
  const email = values.email.trim() || null;
  const account = values.account.trim() || null;

  if (name !== target.name) {
    changes.name = name;
  }

  if (email?.toLowerCase() !== target.email?.toLowerCase()) {
    changes.email = email;
  }

  if (values.role !== target.role) {
    changes.role = values.role;
  }

  if (
    includeAccount &&
    account?.toLowerCase() !== getProviderAccount(target)?.login.toLowerCase()
  ) {
    changes.account = account;
  }

  return changes;
};

/**
 * Check whether the Edit User form can be saved: it has changes and a name, and doesn’t take the
 * account on the Git host away from a user who can only sign in with it, who would be locked out.
 * @param {AdditionsUser} target User being edited.
 * @param {UserFormValues} values Form values.
 * @param {UserChanges} changes Changes, from {@link getUserChanges}.
 * @returns {boolean} Whether the changes can be saved.
 */
export const canSaveUserChanges = (target, values, changes) =>
  !!values.name.trim() &&
  !!Object.keys(changes).length &&
  !(isProviderOnly(target) && changes.account === null);

/**
 * Get how a user signs in, e.g. “Password, GitHub (mona), Email link”, or “None” for someone who
 * can’t sign in at all, e.g. as signing in with a link sent by email, the only way they had, has
 * been turned off.
 * @param {AdditionsUser} target User.
 * @returns {string} Label, empty if an older release of the service doesn’t say.
 */
export const getSignInMethodsLabel = (target) => {
  const account = getProviderAccount(target);

  const labels = [
    ...(hasSignInMethod(target, 'password') ? [_('additions.users.methods.password')] : []),
    ...(account
      ? [
          _('additions.users.methods.provider', {
            values: { service: getAdditionsProviderLabel(), login: account.login },
          }),
        ]
      : []),
    ...(hasSignInMethod(target, 'email') ? [_('additions.users.methods.email')] : []),
  ];

  if (!labels.length && target.sign_in_methods) {
    return _('additions.users.methods.none');
  }

  return labels.join(', ');
};

/**
 * Build a `mailto:` link that opens the admin’s email app with a message giving a user their
 * username and temporary password, and a magic link to the CMS that fills them in on the sign-in
 * form, like the one a QR code sign-in uses, for the admin to review and send:
 * one for a user who has just been added, another for one whose password has been reset.
 * The service itself never sends email. The values are plain text, so the bidi isolates the
 * localized strings wrap them in are removed, or they’d end up in a password copied from the email.
 * @param {object} args Arguments.
 * @param {string} args.email Recipient’s email address.
 * @param {string} args.name Recipient’s name.
 * @param {string} args.username Username.
 * @param {string} args.password Temporary password.
 * @param {string} args.appName Name of the CMS, e.g. its custom title.
 * @param {string} args.signInURL URL of the CMS, where they sign in, without a hash.
 * @param {boolean} [args.reset] Whether the password has been reset, rather than the user added.
 * @returns {string} `mailto:` URL.
 */
export const getCredentialsEmailURL = ({
  email,
  name,
  username,
  password,
  appName,
  signInURL,
  reset = false,
}) => {
  // Opening it fills in the sign-in form, like a QR code sign-in, without signing in
  const url = `${signInURL}#/signin/${encodeMagicLinkData({ username, password })}`;

  /**
   * Localize a line of the message as plain text.
   * @param {string} key Message key, under `additions.users.credentials_email`.
   * @returns {string} Text.
   */
  const text = (key) =>
    _(`additions.users.credentials_email.${key}`, {
      values: { name, username, password, app: appName, url },
    }).replace(/[\u2068\u2069]/g, '');

  const kind = reset ? 'reset' : 'new';

  // Line breaks are CRLF, as `mailto:` bodies take them; the localized strings have none
  const body = [
    text('greeting'),
    '',
    text(`${kind}.message`),
    '',
    text('sign_in_link'),
    text('username'),
    text('password'),
  ].join('\r\n');

  // `@` is kept as is, as some email apps don’t decode it in the address
  const address = encodeURIComponent(email).replace('%40', '@');
  const subject = encodeURIComponent(text(`${kind}.subject`));

  return `mailto:${address}?subject=${subject}&body=${encodeURIComponent(body)}`;
};

/**
 * Parse the allowed domains as an admin types them, one per line or separated by commas.
 * @param {string} text Text.
 * @returns {string[]} Hostnames.
 */
export const parseAllowedDomains = (text) =>
  text
    .split(/[\n,]/)
    .map((domain) => domain.trim())
    .filter(Boolean);

/**
 * Format the allowed domains to edit, one per line, as `parseAllowedDomains()` reads them back.
 * @param {string[]} domains Hostnames.
 * @returns {string} Text.
 */
export const formatAllowedDomains = (domains) => domains.join('\n');

/**
 * Get the status of a user to show on the Users page.
 * @param {AdditionsUser} target User.
 * @returns {'disabled' | 'temporary_password' | 'waiting_for_sign_in' | 'active'} Status.
 */
export const getUserStatus = (target) => {
  if (target.disabled) {
    return 'disabled';
  }

  if (target.must_change_password) {
    return 'temporary_password';
  }

  // Someone who can only sign in with the account on the Git host an admin named
  if (getProviderAccount(target)?.waiting_for_sign_in && !hasSignInMethod(target, 'password')) {
    return 'waiting_for_sign_in';
  }

  return 'active';
};
