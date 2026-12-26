import { createHash } from 'crypto';

import {
  expect,
  GITEA_CONFIG,
  GITHUB_CONFIG,
  GITLAB_CONFIG,
  PROXY_COOKIE,
  recordCookies,
  test,
} from '../fixtures/test.js';

/**
 * @import { Page } from '@playwright/test';
 * @import { MockGitRepository } from '../fixtures/git.js';
 */

const FIRST_POST = { 'content/posts/first-post.md': '---\ntitle: First Post\n---\n\nHello!\n' };
/**
 * URL of the authenticator the GitHub and GitLab backends sign in through by default: Netlify’s,
 * or a Sveltia CMS Authenticator set with `base_url`, which works the same way.
 */
const AUTHENTICATOR_URL = 'https://api.netlify.com/auth';

// Every test here starts signed out
test.use({ signedIn: false });

/**
 * Answer the authenticator’s page, which the CMS opens in a popup. Like the real one once the user
 * has authorized the app, it tells the CMS it’s there, then posts the result when the CMS answers.
 * @param {Page} page Page.
 * @param {object} result What the authenticator posts.
 * @param {'success' | 'error' | 'close'} result.state `success` to post a token, `error` to post
 * an error, or `close` for the user to close the popup without signing in.
 * @param {Record<string, any>} [result.content] Token or error.
 * @param {string} [result.url] URL of the authenticator, if not Netlify’s.
 * @returns {Promise<URLSearchParams[]>} Query parameters of each popup opened so far.
 */
const mockAuthenticator = async (page, { state, content = {}, url = AUTHENTICATOR_URL }) => {
  /** @type {URLSearchParams[]} */
  const requests = [];

  await page.context().route(`${url}?*`, (route) => {
    requests.push(new URL(route.request().url()).searchParams);

    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><script>
        const { state, content } = ${JSON.stringify({ state, content })};
        const provider = new URLSearchParams(location.search).get('provider');

        if (state === 'close') {
          window.close();
        } else {
          window.addEventListener('message', ({ data, origin }) => {
            if (data === 'authorizing:' + provider) {
              window.opener.postMessage(
                'authorization:' + provider + ':' + state + ':' + JSON.stringify(content),
                origin,
              );
            }
          });
          window.opener.postMessage('authorizing:' + provider, '*');
        }
      </script>`,
    });
  });

  return requests;
};

/**
 * Answer an OAuth provider’s authorization page and token endpoint, for the PKCE flow the CMS runs
 * on its own in a popup. The authorization page sends the popup straight back to the CMS with a
 * code, as it does once the user has authorized the app, and the token endpoint exchanges the code
 * for the mock’s access token, checking the code verifier against the challenge sent before.
 * @param {Page} page Page.
 * @param {object} args Arguments.
 * @param {string} args.authorizeURL URL of the authorization page.
 * @param {string} args.tokenURL URL of the token endpoint.
 * @param {MockGitRepository} args.mock Mocked repository, whose token is handed out.
 * @param {string} [args.state] State to send back instead of the one the CMS sent, as a forged
 * redirect would.
 * @param {'submit' | 'stay'} [args.signInPage] Show a sign-in page first, as GitLab does for a user
 * who isn’t signed in: `submit` for the user to sign in, which sends the popup on to the CMS, or
 * `stay` for the page to wait. Like GitLab’s, it’s served with `Cross-Origin-Opener-Policy:
 * same-origin`, which severs the popup from the CMS: the popup comes back without `window.opener`
 * or `window.name`, and the CMS sees it as closed.
 * @param {Record<string, string>} [args.error] Error parameters to send back instead of a code, as
 * the authorization page does when the user refuses or the request is invalid.
 * @returns {Promise<{ authorize: URLSearchParams[], token: Record<string, any>[] }>} Requests
 * received so far.
 */
const mockOAuthProvider = async (
  page,
  { authorizeURL, tokenURL, mock, state, signInPage, error },
) => {
  /** @type {{ authorize: URLSearchParams[], token: Record<string, any>[] }} */
  const requests = { authorize: [], token: [] };
  const context = page.context();

  await context.route(`${authorizeURL}?*`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    const redirectURL = new URL(/** @type {string} */ (params.get('redirect_uri')));

    requests.authorize.push(params);
    redirectURL.search = new URLSearchParams({
      ...(error ?? { code: 'e2e-code' }),
      state: state ?? /** @type {string} */ (params.get('state')),
    }).toString();

    if (signInPage) {
      return route.fulfill({
        contentType: 'text/html',
        headers: { 'cross-origin-opener-policy': 'same-origin' },
        body: `<!doctype html><title>Sign in</title><script>
          if (${signInPage === 'submit'}) {
            setTimeout(() => {
              location.href = ${JSON.stringify(redirectURL.href)};
            }, 500);
          }
        </script>`,
      });
    }

    return route.fulfill({ status: 302, headers: { location: redirectURL.href } });
  });

  await context.route(tokenURL, (route) => {
    const body = route.request().postDataJSON();
    const challenge = requests.authorize.at(-1)?.get('code_challenge');

    const verified =
      createHash('sha256').update(body.code_verifier).digest('base64url') === challenge;

    requests.token.push(body);

    return route.fulfill({
      json:
        body.code === 'e2e-code' && verified
          ? { access_token: mock.token, refresh_token: 'e2e-refresh-token', token_type: 'bearer' }
          : { error: 'invalid_grant' },
    });
  });

  return requests;
};

/**
 * Sign in with an access token, entered in the dialog the sign-in page offers.
 * @param {Page} page Page.
 * @param {string} token Token.
 */
const signInWithToken = async (page, token) => {
  await page.getByRole('button', { name: 'Sign In Using Access Token' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Sign In Using Access Token' });

  await dialog.getByRole('textbox', { name: 'Personal Access Token' }).fill(token);
  await dialog.getByRole('button', { name: 'Sign In' }).click();
};

test.describe('GitHub', () => {
  test.use({ config: GITHUB_CONFIG });

  test.beforeEach(({ github }) => {
    github.commit(FIRST_POST);
  });

  test('signs in through the authenticator in a popup', async ({ cms, github, page }) => {
    const requests = await mockAuthenticator(page, {
      state: 'success',
      content: { provider: 'github', token: github.token },
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*GitHub/ }).click();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(Object.fromEntries(requests[0])).toEqual({
      provider: 'github',
      site_id: '127.0.0.1',
      scope: 'repo,user',
    });

    // The session is kept
    await page.reload();
    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  });

  test('says why the authenticator refused to sign in', async ({ cms, page }) => {
    await mockAuthenticator(page, {
      state: 'error',
      content: { provider: 'github', error: 'Domain not allowed', errorCode: 'UNSUPPORTED_DOMAIN' },
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*GitHub/ }).click();

    await expect(
      page.getByText('Your domain is not allowed to use the authenticator.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show Account Menu' })).toHaveCount(0);
  });

  test('says sign-in was aborted when the popup is closed', async ({ cms, page }) => {
    await mockAuthenticator(page, { state: 'close' });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*GitHub/ }).click();

    await expect(page.getByText('Authentication aborted. Please try again.')).toBeVisible();
  });

  test('signs in with an access token', async ({ cms, github, page }) => {
    await cms.open();
    await signInWithToken(page, github.token);

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  });

  test('refuses an invalid access token', async ({ cms, page }) => {
    await cms.open();
    await signInWithToken(page, 'not-the-token');

    await expect(
      page.getByText('The provided token is invalid. Please check and try again.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show Account Menu' })).toHaveCount(0);
  });
});

// A Sveltia CMS Authenticator, or any other OAuth client than Netlify’s
test.describe('GitHub with an authenticator of its own', () => {
  test.use({
    config: {
      ...GITHUB_CONFIG,
      backend: {
        ...GITHUB_CONFIG.backend,
        base_url: 'https://auth.example.com/',
        auth_endpoint: '/oauth/start',
        site_domain: 'www.example.com',
      },
    },
  });

  test.beforeEach(({ github }) => {
    github.commit(FIRST_POST);
  });

  test('signs in through the authenticator, naming the site domain', async ({
    cms,
    github,
    page,
  }) => {
    const requests = await mockAuthenticator(page, {
      state: 'success',
      content: { provider: 'github', token: github.token },
      url: 'https://auth.example.com/oauth/start',
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*GitHub/ }).click();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(Object.fromEntries(requests[0])).toEqual({
      provider: 'github',
      site_id: 'www.example.com',
      scope: 'repo,user',
    });
  });

  test('ignores a token posted from another site than the authenticator', async ({
    cms,
    github,
    page,
  }) => {
    const context = page.context();
    const result = `authorization:github:success:${JSON.stringify({ token: github.token })}`;

    // The authenticator sends the popup on to another site, with a script rather than a redirect,
    // which the routes wouldn’t answer. The other site posts a token straight away
    await context.route('https://auth.example.com/oauth/start?*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><script>location.href = "https://evil.example.com/";</script>',
      }),
    );
    await context.route('https://evil.example.com/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        // The title changes once the messages are posted, for the test to know they have been
        body: `<!doctype html><script>
          window.opener.postMessage('authorizing:github', '*');
          window.opener.postMessage(${JSON.stringify(result)}, '*');
          document.title = 'Other Site';
        </script>`,
      }),
    );

    await cms.open();

    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: /^Sign In with .*GitHub/ }).click(),
    ]);

    await expect(popup).toHaveTitle('Other Site');
    await popup.close();

    // Had the token been taken, the user would be signed in instead
    await expect(page.getByText('Authentication aborted. Please try again.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show Account Menu' })).toHaveCount(0);
  });
});

test.describe('GitHub with an internationalized site domain', () => {
  test.use({
    config: { ...GITHUB_CONFIG, backend: { ...GITHUB_CONFIG.backend, site_domain: '日本語.jp' } },
  });

  test('sends Netlify the domain in Punycode', async ({ cms, github, page }) => {
    github.commit(FIRST_POST);

    const requests = await mockAuthenticator(page, {
      state: 'success',
      content: { provider: 'github', token: github.token },
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*GitHub/ }).click();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    expect(requests[0].get('site_id')).toBe('xn--wgv71a119e.jp');
  });
});

// Which buttons each setting shows is left to the component test of the sign-in page
test.describe('with `auth_methods`', () => {
  test.describe('allowing access tokens only', () => {
    test.use({
      config: { ...GITHUB_CONFIG, backend: { ...GITHUB_CONFIG.backend, auth_methods: ['token'] } },
    });

    test('doesn’t offer to sign in with GitHub, but takes a token', async ({
      cms,
      github,
      page,
    }) => {
      github.commit(FIRST_POST);
      await cms.open();

      await expect(page.getByRole('button', { name: 'Sign In Using Access Token' })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Sign In with .*GitHub/ })).toHaveCount(0);

      await signInWithToken(page, github.token);

      await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    });
  });

  test.describe('allowing nothing', () => {
    test.use({
      config: { ...GITHUB_CONFIG, backend: { ...GITHUB_CONFIG.backend, auth_methods: [] } },
    });

    test('shows the config error', async ({ cms, page }) => {
      await cms.open();

      await expect(
        page.getByText('The auth_methods option must contain at least one method.'),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /^Sign In/ })).toHaveCount(0);
    });
  });
});

test.describe('GitLab', () => {
  test.use({ config: GITLAB_CONFIG });

  test.beforeEach(({ gitlab }) => {
    gitlab.commit(FIRST_POST);
  });

  test('signs in through the authenticator in a popup', async ({ cms, gitlab, page }) => {
    const requests = await mockAuthenticator(page, {
      state: 'success',
      content: { provider: 'gitlab', token: gitlab.token },
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*GitLab/ }).click();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    expect(requests[0].get('provider')).toBe('gitlab');
  });

  test('signs in with an access token', async ({ cms, gitlab, page }) => {
    await cms.open();
    await signInWithToken(page, gitlab.token);

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  });
});

test.describe('GitLab with PKCE', () => {
  test.use({
    config: {
      ...GITLAB_CONFIG,
      backend: { ...GITLAB_CONFIG.backend, auth_type: 'pkce', app_id: 'e2e-client' },
    },
  });

  test.beforeEach(({ gitlab }) => {
    gitlab.commit(FIRST_POST);
  });

  test('signs in with an authorization code exchanged in the popup', async ({
    cms,
    gitlab,
    page,
  }) => {
    const requests = await mockOAuthProvider(page, {
      authorizeURL: 'https://gitlab.com/oauth/authorize',
      tokenURL: 'https://gitlab.com/oauth/token',
      mock: gitlab,
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*GitLab/ }).click();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    expect(Object.fromEntries(requests.authorize[0])).toMatchObject({
      client_id: 'e2e-client',
      response_type: 'code',
      scope: 'api',
      code_challenge_method: 'S256',
    });
    expect(requests.token).toEqual([
      expect.objectContaining({
        grant_type: 'authorization_code',
        client_id: 'e2e-client',
        code: 'e2e-code',
      }),
    ]);
  });

  test('signs in through a sign-in page that severs the popup from the CMS', async ({
    cms,
    gitlab,
    page,
  }) => {
    const requests = await mockOAuthProvider(page, {
      authorizeURL: 'https://gitlab.com/oauth/authorize',
      tokenURL: 'https://gitlab.com/oauth/token',
      mock: gitlab,
      signInPage: 'submit',
    });

    await cms.open();

    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: /^Sign In with .*GitLab/ }).click(),
    ]);

    // The popup can’t post the token back to the CMS, so it sends it over a channel and closes
    // itself, as the CMS can’t close it any more
    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    await expect.poll(() => popup.isClosed()).toBe(true);
    expect(requests.token).toHaveLength(1);
  });

  [
    {
      title: 'says the sign-in was refused, with the reason GitLab gave',
      error: {
        error: 'access_denied',
        error_description: 'The resource owner or authorization server denied the request.',
      },
      message:
        'The sign-in was cancelled, or the Git host refused it: \u2068The resource owner or authorization server denied the request.\u2069',
    },
    {
      title: 'says why GitLab couldn’t authorize the sign-in, as plain text',
      error: { error: 'invalid_scope', error_description: 'The **scope** is <b>invalid</b>.' },
      message:
        'The Git host couldn’t authorize the sign-in: \u2068The **scope** is <b>invalid</b>.\u2069',
    },
  ].forEach(({ title, error, message }) => {
    test(title, async ({ cms, gitlab, page }) => {
      const requests = await mockOAuthProvider(page, {
        authorizeURL: 'https://gitlab.com/oauth/authorize',
        tokenURL: 'https://gitlab.com/oauth/token',
        mock: gitlab,
        error,
      });

      await cms.open();

      const [popup] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('button', { name: /^Sign In with .*GitLab/ }).click(),
      ]);

      await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
      await expect.poll(() => popup.isClosed()).toBe(true);
      // The user can try again
      await expect(page.getByRole('button', { name: /^Sign In with .*GitLab/ })).toBeVisible();
      expect(requests.token).toEqual([]);
    });
  });

  test('lets the user cancel a sign-in whose popup was severed', async ({ cms, gitlab, page }) => {
    const requests = await mockOAuthProvider(page, {
      authorizeURL: 'https://gitlab.com/oauth/authorize',
      tokenURL: 'https://gitlab.com/oauth/token',
      mock: gitlab,
      signInPage: 'stay',
    });

    await cms.open();

    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: /^Sign In with .*GitLab/ }).click(),
    ]);

    await expect(popup).toHaveTitle('Sign in');
    // The CMS can’t tell whether the user has closed the popup on the sign-in page
    await popup.close();
    await expect(page.getByRole('alert').filter({ hasText: 'Signing in…' })).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();

    await expect(page.getByText('Authentication aborted. Please try again.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Sign In with .*GitLab/ })).toBeVisible();
    expect(requests.token).toEqual([]);
  });
});

/**
 * URL of a self-managed GitLab instance.
 */
const INSTANCE_URL = 'https://gitlab.example.com';

/**
 * Configuration of a self-managed GitLab instance, signed in to with PKCE.
 */
const SELF_MANAGED_PKCE_CONFIG = {
  ...GITLAB_CONFIG,
  backend: {
    ...GITLAB_CONFIG.backend,
    api_root: `${INSTANCE_URL}/api/v4`,
    base_url: INSTANCE_URL,
    auth_type: 'pkce',
    app_id: 'e2e-client',
  },
};

/**
 * Sign in to the self-managed GitLab instance with PKCE, the instance having set a session cookie,
 * and get the cookies the token request carried.
 * @param {Page} page Page.
 * @param {any} cms `cms` fixture.
 * @param {MockGitRepository} gitlab Mocked repository.
 * @returns {Promise<{ requests: { authorize: URLSearchParams[], token: Record<string, any>[] },
 * cookies: (string | undefined)[] }>} Requests to the instance, and the `Cookie` header of each
 * token request.
 */
const signInToSelfManagedGitLab = async (page, cms, gitlab) => {
  const tokenURL = `${INSTANCE_URL}/oauth/token`;

  const readCookies = await recordCookies(page, {
    hostname: new URL(INSTANCE_URL).hostname,
    /**
     * Tell whether a request is the token request.
     * @param {URL} url Request URL.
     * @returns {boolean} Result.
     */
    filter: ({ href }) => href === tokenURL,
  });

  const requests = await mockOAuthProvider(page, {
    authorizeURL: `${INSTANCE_URL}/oauth/authorize`,
    tokenURL,
    mock: gitlab,
  });

  await cms.open();
  await page.getByRole('button', { name: /^Sign In with .*GitLab/ }).click();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();

  return { requests, cookies: await readCookies() };
};

test.describe('self-managed GitLab with PKCE', () => {
  test.use({ config: SELF_MANAGED_PKCE_CONFIG });

  test.beforeEach(({ gitlab }) => {
    Object.assign(gitlab, {
      apiRoot: `${INSTANCE_URL}/api/v4`,
      graphqlURL: `${INSTANCE_URL}/api/graphql`,
    });
    gitlab.commit(FIRST_POST);
  });

  test('authorizes and gets the token on the instance, without its cookies', async ({
    cms,
    gitlab,
    page,
  }) => {
    const { requests, cookies } = await signInToSelfManagedGitLab(page, cms, gitlab);

    expect(requests.authorize[0].get('client_id')).toBe('e2e-client');
    expect(requests.token).toEqual([
      expect.objectContaining({ client_id: 'e2e-client', code: 'e2e-code' }),
    ]);
    expect(cookies).toEqual([undefined]);
  });

  // For an instance behind a proxy that authenticates with a cookie
  test.describe('with `include_credentials`', () => {
    test.use({
      config: {
        ...SELF_MANAGED_PKCE_CONFIG,
        backend: { ...SELF_MANAGED_PKCE_CONFIG.backend, include_credentials: true },
      },
    });

    test('sends the instance’s cookies with the token request', async ({ cms, gitlab, page }) => {
      const { cookies } = await signInToSelfManagedGitLab(page, cms, gitlab);

      expect(cookies).toEqual([PROXY_COOKIE]);
    });
  });
});

test.describe('Gitea', () => {
  test.use({
    config: { ...GITEA_CONFIG, backend: { ...GITEA_CONFIG.backend, app_id: 'e2e-client' } },
  });

  test.beforeEach(({ gitea }) => {
    gitea.commit(FIRST_POST);
  });

  test('signs in with an authorization code exchanged in the popup', async ({
    cms,
    gitea,
    page,
  }) => {
    const requests = await mockOAuthProvider(page, {
      authorizeURL: 'https://gitea.com/login/oauth/authorize',
      tokenURL: 'https://gitea.com/login/oauth/access_token',
      mock: gitea,
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*Gitea/ }).click();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    expect(requests.authorize[0].get('redirect_uri')).toBe(new URL(page.url()).href.split('#')[0]);
    expect(requests.token).toHaveLength(1);
  });

  test('refuses a sign-in that comes back with another state', async ({ cms, gitea, page }) => {
    const requests = await mockOAuthProvider(page, {
      authorizeURL: 'https://gitea.com/login/oauth/authorize',
      tokenURL: 'https://gitea.com/login/oauth/access_token',
      mock: gitea,
      state: 'forged',
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*Gitea/ }).click();

    await expect(
      page.getByText('Potential CSRF attack detected. Authentication flow aborted.'),
    ).toBeVisible();
    // The code isn’t exchanged for a token
    expect(requests.token).toEqual([]);
  });

  test('signs in with an access token', async ({ cms, gitea, page }) => {
    await cms.open();
    await signInWithToken(page, gitea.token);

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  });
});

// The `forgejo` backend of Decap CMS: the instance URL comes from `api_root`, without `base_url`,
// and the branch is left to the repository’s default
test.describe('Forgejo', () => {
  test.use({
    config: {
      ...GITEA_CONFIG,
      backend: {
        name: 'forgejo',
        repo: 'sveltia/e2e-site',
        api_root: 'https://codeberg.org/api/v1',
        app_id: 'e2e-client',
      },
    },
  });

  test.beforeEach(({ gitea }) => {
    Object.assign(gitea, {
      apiRoot: 'https://codeberg.org/api/v1',
      version: '13.0.3+gitea-1.22.0',
    });
    gitea.commit(FIRST_POST);
  });

  test('signs in with an authorization code exchanged in the popup', async ({
    cms,
    gitea,
    page,
  }) => {
    const requests = await mockOAuthProvider(page, {
      authorizeURL: 'https://codeberg.org/login/oauth/authorize',
      tokenURL: 'https://codeberg.org/login/oauth/access_token',
      mock: gitea,
    });

    await cms.open();
    await page.getByRole('button', { name: /^Sign In with .*Codeberg/ }).click();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    expect(requests.authorize[0].get('client_id')).toBe('e2e-client');
    expect(requests.token).toHaveLength(1);
  });

  test('signs in with an access token', async ({ cms, gitea, page }) => {
    await cms.open();
    await signInWithToken(page, gitea.token);

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  });
});

/**
 * Get the address of the link to the token page in the dialog the sign-in page offers for an
 * access token.
 * @param {Page} page Page.
 * @returns {Promise<string | null>} Address.
 */
const getTokenPageLink = async (page) => {
  await page.getByRole('button', { name: 'Sign In Using Access Token' }).click();

  return page
    .getByRole('alertdialog', { name: 'Sign In Using Access Token' })
    .getByRole('link', { name: /user settings page/ })
    .getAttribute('href');
};

test.describe('self-hosted GitLab under a subpath', () => {
  test.use({
    config: {
      ...GITLAB_CONFIG,
      backend: { ...GITLAB_CONFIG.backend, api_root: 'https://example.com/gitlab/api/v4' },
    },
  });

  test('links to the token page of the instance, under its subpath', async ({ cms, page }) => {
    await cms.open();

    expect(await getTokenPageLink(page)).toBe(
      'https://example.com/gitlab/-/user_settings/personal_access_tokens' +
        '?name=Sveltia+CMS&scopes=api%2Cread_user',
    );
  });
});

test.describe('self-hosted Gitea under a subpath', () => {
  test.use({
    config: {
      ...GITEA_CONFIG,
      backend: { ...GITEA_CONFIG.backend, api_root: 'https://example.com/gitea/api/v1' },
    },
  });

  test('links to the token page of the instance, under its subpath', async ({ cms, page }) => {
    await cms.open();

    expect(await getTokenPageLink(page)).toBe(
      'https://example.com/gitea/user/settings/applications',
    );
  });
});
