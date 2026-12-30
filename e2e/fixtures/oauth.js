import { createHash } from 'crypto';

/**
 * @import { Page } from '@playwright/test';
 * @import { MockGitRepository } from './git.js';
 */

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
export const mockOAuthProvider = async (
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
