import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchAdditions } from '$lib/services/additions/api';
import { getServiceInfo } from '$lib/services/additions/auth.svelte';
import {
  checkForUpdate,
  loadConnectionStatus,
  loadGitHubStatus,
  replaceConnection,
  replacePrivateKey,
  saveAllowedDomains,
  saveCommitAuthor,
  saveSignInSettings,
  saveSignUpPaused,
  sendTestEmail,
} from '$lib/services/additions/site-settings';
import { additionsUsers } from '$lib/services/additions/users.svelte';
import { user } from '$lib/services/user/account.svelte';

vi.mock('$lib/services/additions/api', () => ({ fetchAdditions: vi.fn() }));
vi.mock('$lib/services/app/additions', () => ({ getAdditionsProvider: vi.fn(() => 'gitea') }));
// The strings aren’t loaded here, so the email is made of its key and its values, each wrapped in
// bidi isolates as the real strings wrap them
vi.mock('@sveltia/i18n', () => ({
  _: vi.fn(
    (key, { values = {} } = {}) =>
      `${key.split('.').slice(-2).join('.')}: ${Object.entries(values)
        .map(([name, value]) => `${name}=\u2068${value}\u2069`)
        .join(' ')}`,
  ),
}));
vi.mock('$lib/services/additions/auth.svelte', () => ({
  getServiceInfo: vi.fn(async () => ({ site_id: 'site-1' })),
  getSiteId: vi.fn(async () => 'site-1'),
}));
vi.mock('$lib/services/additions/kdf', () => ({
  derivePrehash: vi.fn(
    async ({ siteId, username, password }) => `${siteId}:${username}:${password}`,
  ),
}));
vi.mock('$lib/services/user/account.svelte', () => ({
  user: { account: undefined },
}));

const USERS = [{ id: 'u1', username: 'admin', role: 'admin' }];

beforeEach(() => {
  user.account = /** @type {any} */ ({
    backendName: 'github',
    login: 'admin',
    refreshToken: 'session',
  });
  vi.mocked(fetchAdditions).mockReset();
  vi.mocked(fetchAdditions).mockImplementation(async (path) =>
    path === '/v1/users'
      ? { users: USERS }
      : { allowed_domains: ['cms.example'], commit_author: 'bot' },
  );
  Object.assign(additionsUsers, {
    users: [],
    allowedDomains: [],
    commitAuthor: 'user',
    loaded: false,
  });
});

describe('saveAllowedDomains', () => {
  test('saves the list and keeps the one the service returns', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce({ allowed_domains: ['a.example'] });

    await saveAllowedDomains(['A.example']);

    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings', {
      method: 'PATCH',
      body: { allowed_domains: ['A.example'] },
      token: 'session',
    });
    expect(additionsUsers.allowedDomains).toEqual(['a.example']);
  });
});

describe('GitHub settings', () => {
  const STATUS = { status: 'ok', app: null, installation: null, default_branch: null };

  test('checks the app', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce(STATUS);

    await loadGitHubStatus();

    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings/github', {
      method: undefined,
      body: undefined,
      token: 'session',
    });
    expect(additionsUsers.github).toEqual(STATUS);
  });

  test('checks the connection to a Gitea instance, and replaces it', async () => {
    const connection = {
      url: 'https://git.example',
      repo: 'acme/site',
      editor: { login: 'e', password: 'p' },
      viewer: { login: 'v', password: 'q' },
    };

    vi.mocked(fetchAdditions).mockResolvedValueOnce({ status: 'ok' });
    await loadConnectionStatus();
    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/settings/gitea', {
      method: undefined,
      body: undefined,
      token: 'session',
    });
    expect(additionsUsers.connection).toEqual({ status: 'ok' });

    vi.mocked(fetchAdditions).mockResolvedValueOnce({ status: 'credentials_rejected' });
    await replaceConnection(connection);
    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/settings/gitea', {
      method: 'PUT',
      body: connection,
      token: 'session',
    });
    expect(additionsUsers.connection).toEqual({ status: 'credentials_rejected' });
  });

  test('uploads a new private key', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce(STATUS);

    await replacePrivateKey(new File(['-----BEGIN RSA PRIVATE KEY-----'], 'app.pem'));

    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings/github/private-key', {
      method: 'PUT',
      body: { private_key: '-----BEGIN RSA PRIVATE KEY-----' },
      token: 'session',
    });
    expect(additionsUsers.github).toEqual(STATUS);
  });
});

describe('saveCommitAuthor', () => {
  test('saves the mode, and applies it to the admin’s own commits straight away', async () => {
    user.account = /** @type {any} */ ({
      ...user.account,
      commitAuthor: { mode: 'user', name: 'Admin', email: 'admin@example.com' },
    });
    vi.mocked(fetchAdditions).mockResolvedValueOnce({ commit_author: 'bot' });

    await saveCommitAuthor('bot');

    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings', {
      method: 'PATCH',
      body: { commit_author: 'bot' },
      token: 'session',
    });
    expect(additionsUsers.commitAuthor).toBe('bot');
    expect(user.account?.commitAuthor).toEqual({
      mode: 'bot',
      name: 'Admin',
      email: 'admin@example.com',
    });
  });

  test('leaves an account without a commit author alone', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce({ commit_author: 'bot' });

    await saveCommitAuthor('bot');

    expect(user.account?.commitAuthor).toBeUndefined();
  });
});

describe('GitHub users and sign-in settings', () => {
  test('saves the sign-in methods and the sign-up rules', async () => {
    const rules = [{ id: 'r1', type: 'github_org', org: 'acme', role: 'viewer' }];

    vi.mocked(fetchAdditions).mockResolvedValueOnce({
      sign_in_methods: { github: true },
      sign_up_rules: rules,
      limited_rule_groups: { acme: 'none' },
    });

    await saveSignInSettings({
      signInMethods: { github: true },
      signUpRules: [{ type: 'github_org', org: 'acme', role: 'viewer' }],
    });

    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings', {
      method: 'PATCH',
      body: {
        sign_in_methods: { github: true },
        sign_up_rules: [{ type: 'github_org', org: 'acme', role: 'viewer' }],
      },
      token: 'session',
    });
    expect(additionsUsers).toMatchObject({
      signInMethods: { github: true },
      signUpRules: rules,
      limitedRuleGroups: { acme: 'none' },
    });

    // An older release of the service doesn’t say which groups are limited
    vi.mocked(fetchAdditions).mockResolvedValueOnce({
      sign_in_methods: { github: true },
      sign_up_rules: rules,
    });
    await saveSignInSettings({
      signInMethods: { github: true },
      signUpRules: /** @type {any} */ (rules),
    });
    expect(additionsUsers.limitedRuleGroups).toEqual({});
  });
});

describe('pausing sign-ups', () => {
  test('pauses and resumes them', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce({ sign_up_paused: true });
    await saveSignUpPaused(true);
    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/settings', {
      method: 'PATCH',
      body: { sign_up_paused: true },
      token: 'session',
    });
    expect(additionsUsers.signUpPaused).toBe(true);

    vi.mocked(fetchAdditions).mockResolvedValueOnce({ sign_up_paused: false });
    await saveSignUpPaused(false);
    expect(additionsUsers.signUpPaused).toBe(false);
  });

  test('saves them along with the sign-in settings', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce({
      sign_in_methods: {},
      sign_up_rules: [],
      sign_up_paused: false,
    });

    await saveSignInSettings({ signInMethods: {}, signUpRules: [], signUpPaused: false });

    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/settings', {
      method: 'PATCH',
      body: { sign_in_methods: {}, sign_up_rules: [], sign_up_paused: false },
      token: 'session',
    });
    expect(additionsUsers.signUpPaused).toBe(false);
  });
});

describe('email settings', () => {
  test('saves signing in with a link sent by email along with the sender', async () => {
    const email = { available: true, sender: { address: 'cms@example.com', name: 'CMS' } };

    vi.mocked(fetchAdditions).mockResolvedValueOnce({
      sign_in_methods: { github: false, email: true },
      sign_up_rules: [],
      email,
      cms_pages: ['https://cms.example/admin/'],
    });

    await saveSignInSettings({
      signInMethods: { github: false, email: true },
      signUpRules: [],
      emailSender: { address: 'cms@example.com', name: 'CMS' },
      cmsPage: 'https://cms.example/admin/',
    });

    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings', {
      method: 'PATCH',
      body: {
        sign_in_methods: { github: false, email: true },
        sign_up_rules: [],
        email_sender: { address: 'cms@example.com', name: 'CMS' },
        cms_page: 'https://cms.example/admin/',
      },
      token: 'session',
    });
    expect(additionsUsers).toMatchObject({
      signInMethods: { github: false, email: true },
      email,
      cmsPages: ['https://cms.example/admin/'],
    });

    // Cleared
    vi.mocked(fetchAdditions).mockResolvedValueOnce({
      sign_in_methods: { github: false, email: false },
      sign_up_rules: [],
      email: { available: true, sender: null },
    });
    await saveSignInSettings({ signInMethods: {}, signUpRules: [], emailSender: null });
    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/settings', {
      method: 'PATCH',
      body: { sign_in_methods: {}, sign_up_rules: [], email_sender: null },
      token: 'session',
    });
    expect(additionsUsers.email).toEqual({ available: true, sender: null });
    // An older release of the service doesn’t list them
    expect(additionsUsers.cmsPages).toEqual([]);
  });

  test('saves what sends email, with the provider’s API key', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce({
      sign_in_methods: { github: false, email: true },
      sign_up_rules: [],
      email: { available: true, sender: null, provider: 'resend', api_key_set: true },
    });

    await saveSignInSettings({
      signInMethods: {},
      signUpRules: [],
      emailProvider: 'resend',
      emailApiKey: 're_1',
    });

    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/settings', {
      method: 'PATCH',
      body: {
        sign_in_methods: {},
        sign_up_rules: [],
        email_provider: 'resend',
        email_api_key: 're_1',
      },
      token: 'session',
    });
    expect(additionsUsers.email).toMatchObject({ provider: 'resend', api_key_set: true });
  });

  test('saves the layout of the sign-in page', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce({
      sign_in_methods: { github: false, email: true },
      sign_up_rules: [],
      sign_in_page: 'email',
    });

    await saveSignInSettings({ signInMethods: {}, signUpRules: [], signInPage: 'email' });

    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/settings', {
      method: 'PATCH',
      body: { sign_in_methods: {}, sign_up_rules: [], sign_in_page: 'email' },
      token: 'session',
    });
    expect(additionsUsers.signInPage).toBe('email');
  });

  test('sends a test email to the admin', async () => {
    vi.mocked(fetchAdditions).mockResolvedValueOnce({ sent: true, to: 'admin@example.com' });

    await expect(sendTestEmail()).resolves.toBe('admin@example.com');
    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings/email/test', {
      method: 'POST',
      body: undefined,
      token: 'session',
    });
  });
});

describe('updates', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Object.assign(additionsUsers, { update: undefined, updateChecked: false });
  });

  test('reports a newer release, looked up on UNPKG like the CMS’s own', async () => {
    vi.mocked(getServiceInfo).mockResolvedValue(
      /** @type {any} */ ({ package: '@sveltia/cms-additions', version: '0.1.0' }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ version: '0.2.0' })),
    );

    await checkForUpdate();

    expect(fetch).toHaveBeenCalledWith('https://unpkg.com/@sveltia/cms-additions/package.json');
    expect(additionsUsers.update).toEqual({ current: '0.1.0', latest: '0.2.0' });

    // It’s checked once until the user signs out
    vi.mocked(fetch).mockClear();
    vi.mocked(getServiceInfo).mockClear();
    await checkForUpdate();
    expect(getServiceInfo).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(additionsUsers.update).toEqual({ current: '0.1.0', latest: '0.2.0' });

    additionsUsers.updateChecked = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ version: '0.1.0' })),
    );
    await checkForUpdate();
    expect(additionsUsers).toMatchObject({ update: undefined, updateChecked: true });

    // UNPKG can’t tell, so it’s checked again the next time
    additionsUsers.updateChecked = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'Not found' })),
    );
    await checkForUpdate();
    expect(additionsUsers).toMatchObject({ update: undefined, updateChecked: false });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('Offline'))),
    );
    await checkForUpdate();
    expect(additionsUsers).toMatchObject({ update: undefined, updateChecked: false });
  });

  test('checks once while a check is in flight, and drops it once signed out', async () => {
    const info = Promise.withResolvers();

    vi.mocked(getServiceInfo).mockReturnValueOnce(/** @type {any} */ (info.promise));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ version: '0.2.0' })),
    );

    const checking = checkForUpdate();

    await checkForUpdate();
    expect(getServiceInfo).toHaveBeenCalledOnce();

    // Signing out forgets the check
    additionsUsers.updateChecked = false;
    info.resolve({ package: '@sveltia/cms-additions', version: '0.1.0' });
    await checking;
    expect(additionsUsers).toMatchObject({ update: undefined, updateChecked: false });
  });

  test('reports nothing for a service that doesn’t give its package name', async () => {
    vi.mocked(getServiceInfo).mockResolvedValue(/** @type {any} */ ({ version: '0.1.0' }));
    vi.stubGlobal('fetch', vi.fn());

    await checkForUpdate();

    expect(additionsUsers).toMatchObject({ update: undefined, updateChecked: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('reports nothing when the service’s version can’t be read', async () => {
    additionsUsers.update = { current: '0.1.0', latest: '0.2.0' };
    vi.mocked(getServiceInfo).mockRejectedValue(new Error('Unreachable'));
    vi.stubGlobal('fetch', vi.fn());

    await checkForUpdate();

    expect(additionsUsers.update).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
});
