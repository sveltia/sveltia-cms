import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { missingBrowserFeatures } from '$lib/services/app/browser-support';
import { announcedPageStatus } from '$lib/services/app/navigation';
import { switchToConfiguredBranch } from '$lib/services/backends/branch-list';
import { branchSelection } from '$lib/services/backends/branch-selection';
import { inAuthPopup } from '$lib/services/backends/git/shared/auth';
import { cmsConfig, cmsConfigErrors, cmsConfigUnreachable } from '$lib/services/config';
import { retryCmsConfig } from '$lib/services/config/init';
import { dataLoaded, dataLoadedProgress } from '$lib/services/contents';
import { user } from '$lib/services/user/account.svelte';
import { auth, resetError, signInAutomatically } from '$lib/services/user/auth.svelte';
import { prefs, prefsError } from '$lib/services/user/prefs.svelte';
import { setOnline } from '$lib/test/connectivity';

import EntrancePage from './entrance-page.svelte';

vi.mock('$lib/services/user/auth.svelte', async () => {
  const { createRawState, createState } = await import('$lib/services/utils/state.svelte');

  return {
    auth: createState({
      signInError: { message: '', context: 'authentication' },
      unauthenticated: true,
      signingIn: false,
    }),
    magicLinkConfirmation: createRawState(),
    resetError: vi.fn(),
    logError: vi.fn(),
    parseMagicLink: vi.fn(),
    getUserCache: vi.fn(),
    getBackend: vi.fn(),
    signInAutomatically: vi.fn(),
    signInManually: vi.fn(),
    signInWithNewPassword: vi.fn(),
    signOut: vi.fn(),
  };
});

vi.mock('$lib/services/backends/branch-list', () => ({ switchToConfiguredBranch: vi.fn() }));
vi.mock('$lib/services/config/init', () => ({ retryCmsConfig: vi.fn() }));

describe('EntrancePage', () => {
  beforeEach(() => {
    cmsConfigUnreachable.current = false;
    missingBrowserFeatures.current = [];
    cmsConfig.current = /** @type {any} */ ({
      backend: { name: 'github', repo: 'acme/site' },
      app_title: 'Acme CMS',
    });
    cmsConfigErrors.current = [];
    prefs.locale = 'auto';
    prefsError.current = undefined;
    inAuthPopup.current = false;
    user.account = undefined;
    auth.unauthenticated = true;
    auth.signInError = { message: '', context: 'authentication' };
    dataLoaded.current = false;
    dataLoadedProgress.current = undefined;
  });

  test('welcomes the user with the sign-in options', async () => {
    await render(EntrancePage, {});

    await expect.element(page.getByRole('heading', { name: 'Acme CMS' })).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Sign In with \u2068GitHub\u2069' }))
      .toBeVisible();
    await expect.element(page.getByText('Powered by \u2068Sveltia CMS\u2069')).toBeVisible();
    expect(announcedPageStatus.current).toBe('Welcome to \u2068Acme CMS\u2069');
  });

  test('fits a wide logo in a small screen', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="100"></svg>';

    cmsConfig.current = /** @type {any} */ ({
      ...cmsConfig.current,
      logo: { src: `data:image/svg+xml,${encodeURIComponent(svg)}` },
    });

    const { innerWidth, innerHeight } = window;

    await page.viewport(375, 667);

    try {
      await render(EntrancePage, {});

      const logo = /** @type {HTMLImageElement} */ (document.querySelector('.logo'));

      await expect.poll(() => logo.naturalWidth).toBe(1000);

      const { left, right } = logo.getBoundingClientRect();

      // The padding of the container is kept on both sides
      expect(left).toBeGreaterThanOrEqual(32);
      expect(right).toBeLessThanOrEqual(375 - 32);
      expect(getComputedStyle(logo).objectFit).toBe('contain');
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });

  test('asks the user to update an unsupported browser', async () => {
    missingBrowserFeatures.current = ['Iterator helpers'];
    cmsConfig.current = undefined;

    await render(EntrancePage, {});

    await expect.element(page.getByRole('heading', { name: 'Sveltia CMS' })).toBeVisible();
    expect(document.querySelector('.logo')).toHaveAttribute(
      'src',
      expect.stringMatching(/^data:image\/svg\+xml;base64,/),
    );
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'Your browser is not supported. Please update it to the latest version or use another ' +
          'browser.',
      );
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  test('lists the configuration errors', async () => {
    cmsConfig.current = undefined;
    cmsConfigErrors.current = ['The `backend` option is missing.', 'Bad `collections`'];

    await render(EntrancePage, {});

    const alert = page.getByRole('alert');

    await expect.element(alert).toBeVisible();
    expect(alert.element().querySelectorAll('li')).toHaveLength(2);
    expect(alert.element().querySelector('code')).toHaveTextContent('backend');
  });

  test('offers a way back from a branch that can’t be loaded', async () => {
    auth.signInError = { message: 'No such branch.', context: 'dataFetch' };
    branchSelection.current = { branch: 'typo', overridden: true };
    await render(EntrancePage, {});
    await page.getByRole('button', { name: 'Back to the Default Branch' }).click();

    expect(switchToConfiguredBranch).toHaveBeenCalledOnce();
    branchSelection.current = { branch: undefined, overridden: false };
  });

  test('offers no way back when the branch is the usual one', async () => {
    auth.signInError = { message: 'No such branch.', context: 'dataFetch' };
    branchSelection.current = { branch: undefined, overridden: false };
    await render(EntrancePage, {});

    await expect.element(page.getByRole('alert')).toBeVisible();
    expect(
      page.getByRole('button', { name: 'Back to the Default Branch' }).elements(),
    ).toHaveLength(0);
  });

  test('reports the loading progress once signed in', async () => {
    user.account = /** @type {any} */ ({ backendName: 'github', login: 'octocat' });
    auth.unauthenticated = false;
    dataLoadedProgress.current = 42;

    await render(EntrancePage, {});

    await expect.element(page.getByRole('alert')).toHaveTextContent('Loading Site Data…');
    await expect.element(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
  });

  test('shows no progress until it’s known', async () => {
    user.account = /** @type {any} */ ({ backendName: 'github', login: 'octocat' });
    auth.unauthenticated = false;

    await render(EntrancePage, {});

    await expect.element(page.getByRole('alert')).toHaveTextContent('Loading Site Data…');
    expect(page.getByRole('progressbar').elements()).toHaveLength(0);
  });

  test('reports a data loading error along with the sign-in options', async () => {
    auth.signInError = { message: 'Repository not found', context: 'dataFetch' };

    await render(EntrancePage, {});

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There was an error while loading site data. Repository not found');
    await expect.element(page.getByRole('button', { name: /Sign In with/ })).toBeVisible();
  });

  test('offers to load the configuration again when offline', async () => {
    cmsConfig.current = undefined;
    cmsConfigUnreachable.current = true;

    await render(EntrancePage, {});

    await expect.element(page.getByRole('heading', { name: 'Sveltia CMS' })).toBeVisible();
    await expect.element(page.getByRole('alert')).toMatchTextContent('You’re offline.');
    await page.getByRole('button', { name: 'Try Again' }).click();
    expect(retryCmsConfig).toHaveBeenCalledOnce();
  });

  test('offers to try again rather than to sign in when the server can’t be reached', async () => {
    auth.signInError = { message: 'Couldn’t connect', context: 'connection' };
    vi.mocked(resetError).mockImplementationOnce(() => {
      auth.signInError = { message: '', context: 'authentication' };
    });

    await render(EntrancePage, {});

    await expect.element(page.getByRole('alert')).toHaveTextContent('Couldn’t connect');
    await expect.element(page.getByRole('button', { name: /Sign In/ })).not.toBeInTheDocument();
    expect(signInAutomatically).not.toHaveBeenCalled();

    // The sign-in form signs in automatically with the cached user
    await page.getByRole('button', { name: 'Try Again' }).click();
    await expect.poll(() => vi.mocked(signInAutomatically).mock.calls).toHaveLength(1);
  });

  test('offers the sign-in options when the server can’t be reached', async () => {
    auth.signInError = { message: 'Couldn’t connect', context: 'connection' };

    await render(EntrancePage, {});
    await page.getByRole('button', { name: 'Other Sign-In Options' }).click();

    const button = page.getByRole('button', { name: /Sign In with/ });

    await expect.element(button).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Other' })).not.toBeInTheDocument();
    expect(signInAutomatically).not.toHaveBeenCalled();

    // Back online, the user may be signing in another way
    setOnline(false);
    setOnline(true);
    expect(signInAutomatically).not.toHaveBeenCalled();

    // The form is there already, so it doesn’t sign in by itself
    await page.getByRole('button', { name: 'Try Again' }).click();
    expect(signInAutomatically).toHaveBeenCalledOnce();

    const element = button.element();

    // A manual sign-in clears the error, which leaves the form alone
    auth.signInError = { message: '', context: 'authentication' };
    flushSync();
    expect(button.element()).toBe(element);
    expect(signInAutomatically).toHaveBeenCalledOnce();
  });

  test('keeps the sign-in form when a manual sign-in clears the data loading error', async () => {
    // An authentication error while loading data clears the user cache as well
    auth.signInError = { message: 'Bad credentials', context: 'dataFetch' };

    await render(EntrancePage, {});

    const button = page.getByRole('button', { name: /Sign In with/ });

    await expect.element(button).toBeVisible();

    const element = button.element();

    // `signInManually()` resets the error before the user picks a directory
    auth.signInError = { message: '', context: 'authentication' };
    flushSync();

    await expect
      .element(page.getByText('There was an error while loading site data.'))
      .not.toBeInTheDocument();
    // The same form is kept, rather than another one starting an automatic sign-in on mount
    expect(button.element()).toBe(element);
    expect(signInAutomatically).not.toHaveBeenCalled();
  });

  test('reports while the configuration or preferences load, or authorization is pending', async () => {
    cmsConfig.current = undefined;
    await render(EntrancePage, {});
    await expect.element(page.getByRole('alert')).toHaveTextContent('Loading CMS Configuration…');

    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'github' } });
    inAuthPopup.current = true;
    await expect.element(page.getByRole('alert')).toHaveTextContent('Authorizing…');
  });

  test('reports a preferences storage error', async () => {
    prefsError.current = { type: 'permission_denied' };

    try {
      await render(EntrancePage, {});
      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent(
          'Cookie storage access has been denied. Please check your browser permissions and try again.',
        );
    } finally {
      prefsError.current = undefined;
    }
  });
});
