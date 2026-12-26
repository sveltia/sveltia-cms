import { getServiceInfo } from '$lib/services/additions/auth.svelte';
import { fetchWithSession } from '$lib/services/additions/session-api';
import { additionsUsers } from '$lib/services/additions/users.svelte';
import { getAdditionsProvider } from '$lib/services/app/additions';
import { compareVersions, getLatestVersion } from '$lib/services/app/update';
import { user } from '$lib/services/user/account.svelte';

/**
 * @import { SignUpRule } from '$lib/services/additions/users.svelte';
 */

/*
 * Settings of the site on Sveltia CMS Additions, which an admin changes on the Administration page,
 * and the check for a newer release of the service. They’re kept with the users in
 * `additionsUsers`, as they’re loaded together.
 */

/**
 * Replace the allowed domains.
 * @param {string[]} allowedDomains Hostnames, possibly with a `*` wildcard.
 * @returns {Promise<void>}
 * @throws {Error} When the list is invalid, or would no longer allow this site.
 */
export const saveAllowedDomains = async (allowedDomains) => {
  const { allowed_domains: saved } = await fetchWithSession('/v1/settings', {
    method: 'PATCH',
    body: { allowed_domains: allowedDomains },
  });

  additionsUsers.allowedDomains = saved;
};

/**
 * Choose who appears as the author of the commits. Other users get the change with their next
 * GitHub token, within an hour; the admin who makes it sees it straight away.
 * @param {'user' | 'bot'} mode `user` for the person, `bot` for the app, with the person as
 * co-author.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the change.
 */
export const saveCommitAuthor = async (mode) => {
  const { commit_author: saved } = await fetchWithSession('/v1/settings', {
    method: 'PATCH',
    body: { commit_author: mode },
  });

  additionsUsers.commitAuthor = saved;

  if (user.account?.commitAuthor) {
    user.account = { ...user.account, commitAuthor: { ...user.account.commitAuthor, mode: saved } };
  }
};

/**
 * Save the sign-in methods, the sign-up rules and the email sender.
 * @param {object} args Arguments.
 * @param {Record<string, boolean>} args.signInMethods Sign-in methods besides the password, keyed
 * by provider ID, e.g. `{ github: true }`, and `email` for a link sent by email. The service only
 * takes the site’s own provider.
 * @param {SignUpRule[]} args.signUpRules Sign-up rules.
 * @param {{ address: string, name: string } | null} [args.emailSender] Address emails come from,
 * and its display name, or `null` for none. Left out, it stays as it is, e.g. with an older
 * release of the service, which can’t send email.
 * @param {string} [args.cmsPage] URL of this CMS page, which a sign-in link sent by email may then
 * lead to. Left out with an older release of the service.
 * @param {'default' | 'email'} [args.signInPage] Layout of the sign-in page. Left out with an
 * older release of the service, which has no such setting.
 * @param {string} [args.emailProvider] What sends email: `platform`, or an email provider, e.g.
 * `resend`. Left out to leave it as it is.
 * @param {string} [args.emailApiKey] Email provider’s API key, which is never given back. Left out
 * to keep the saved one.
 * @param {boolean} [args.signUpPaused] Whether no account is created by a sign-up rule. Left out to
 * leave it as it is.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses them, e.g. for an organization the app isn’t installed
 * on, or the link sent by email without a sender.
 */
export const saveSignInSettings = async ({
  signInMethods,
  signUpRules,
  emailSender,
  cmsPage,
  signInPage,
  emailProvider,
  emailApiKey,
  signUpPaused,
}) => {
  const {
    sign_in_methods: methods,
    sign_up_rules: rules,
    sign_up_paused: paused,
    sign_in_page: page,
    email,
    cms_pages: cmsPages,
    limited_rule_groups: limitedRuleGroups,
  } = await fetchWithSession('/v1/settings', {
    method: 'PATCH',
    body: {
      sign_in_methods: signInMethods,
      sign_up_rules: signUpRules,
      ...(emailSender === undefined ? {} : { email_sender: emailSender }),
      ...(cmsPage ? { cms_page: cmsPage } : {}),
      ...(signInPage ? { sign_in_page: signInPage } : {}),
      ...(emailProvider ? { email_provider: emailProvider } : {}),
      ...(emailApiKey ? { email_api_key: emailApiKey } : {}),
      ...(signUpPaused === undefined ? {} : { sign_up_paused: signUpPaused }),
    },
  });

  Object.assign(additionsUsers, {
    signInMethods: methods,
    signUpRules: rules,
    signUpPaused: paused,
    signInPage: page,
    email,
    cmsPages: cmsPages ?? [],
    limitedRuleGroups: limitedRuleGroups ?? {},
  });
};

/**
 * Pause or resume sign-ups through the sign-up rules.
 * @param {boolean} paused Whether no account is to be created by a rule.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the change.
 */
export const saveSignUpPaused = async (paused) => {
  const { sign_up_paused: saved } = await fetchWithSession('/v1/settings', {
    method: 'PATCH',
    body: { sign_up_paused: paused },
  });

  additionsUsers.signUpPaused = saved;
};

/**
 * Send a test email to the signed-in admin, from the saved sender, so they find out now whether
 * email can be sent, rather than when people try to sign in.
 * @returns {Promise<string>} Address the email was sent to.
 * @throws {Error} When it couldn’t be sent, e.g. as the sender’s domain isn’t set up to send email.
 */
export const sendTestEmail = async () =>
  (await fetchWithSession('/v1/settings/email/test', { method: 'POST' })).to;

/**
 * Check the GitHub App with GitHub.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the request.
 */
export const loadGitHubStatus = async () => {
  additionsUsers.github = await fetchWithSession('/v1/settings/github');
};

/**
 * Replace the GitHub App’s private key with a new one generated on GitHub.
 * @param {File} file `.pem` file GitHub downloaded.
 * @returns {Promise<void>}
 * @throws {Error} When the file isn’t a private key, or GitHub doesn’t accept it for the app.
 */
export const replacePrivateKey = async (file) => {
  additionsUsers.github = await fetchWithSession('/v1/settings/github/private-key', {
    method: 'PUT',
    body: { private_key: await file.text() },
  });
};

/**
 * Check the connection to the Gitea or Forgejo instance with the instance.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses the request.
 */
export const loadConnectionStatus = async () => {
  additionsUsers.connection = await fetchWithSession(`/v1/settings/${getAdditionsProvider()}`);
};

/**
 * Replace the connection to the Gitea or Forgejo instance, e.g. after a bot account’s password was
 * changed.
 * @param {import('$lib/services/additions/setup.svelte').GiteaConnection |
 * import('$lib/services/additions/setup.svelte').GitLabConnection} connection Connection.
 * Leaving out `oauth` keeps the current OAuth application.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses it, e.g. because a bot account can’t be used.
 */
export const replaceConnection = async (connection) => {
  additionsUsers.connection = await fetchWithSession(`/v1/settings/${getAdditionsProvider()}`, {
    method: 'PUT',
    body: connection,
  });
};

/**
 * Where releases of Sveltia CMS Additions are listed, with how to update.
 */
export const RELEASES_URL = 'https://github.com/sveltia/sveltia-cms-additions/releases';

/**
 * Check whether a newer release of the service is out, so admins know to update it. The latest
 * version is looked up the way the CMS looks up its own, on UNPKG. Nothing is reported if the
 * service or UNPKG can’t be reached, and the check is then done again the next time. Otherwise
 * it’s done once until the user signs out, which forgets the result.
 * @returns {Promise<void>}
 */
export const checkForUpdate = async () => {
  if (additionsUsers.updateChecked) {
    return;
  }

  additionsUsers.updateChecked = true;

  /** @type {{ current: string, latest: string } | undefined} */
  let update;
  let checked = false;

  try {
    const { package: packageName, version: current } = await getServiceInfo();
    // Without a name, the lookup would fall back to the CMS’s own package
    const latest = packageName ? await getLatestVersion({ packageName }) : undefined;

    update = latest && compareVersions(latest, current) > 0 ? { current, latest } : undefined;
    checked = !packageName || !!latest;
  } catch {
    //
  }

  // The user has signed out meanwhile, which has forgotten the check
  if (!additionsUsers.updateChecked) {
    return;
  }

  Object.assign(additionsUsers, { update, updateChecked: checked });
};
