import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { announcedSiteStatus } from '$lib/components/global/toolbar/items/site-status.svelte';
import { appIconURLs } from '$lib/services/app/branding';
import { missingBrowserFeatures } from '$lib/services/app/browser-support';
import { installPrompt } from '$lib/services/app/install';
import { announcedPageStatus, mainAreaTitle, overlayTitle } from '$lib/services/app/navigation';
import { backendName, loadBackendService } from '$lib/services/backends';
import { gitBackendServices } from '$lib/services/backends/git/services';
import { cmsConfig, cmsConfigLoaded } from '$lib/services/config';
import { dataLoaded } from '$lib/services/contents';
import { showContentOverlay } from '$lib/services/contents/editor';
import { user } from '$lib/services/user/account.svelte';
import { auth, signOut } from '$lib/services/user/auth.svelte';
import { env } from '$lib/services/user/env.svelte';
import { prefs } from '$lib/services/user/prefs.svelte';

import App from './app.svelte';

/**
 * @import { BackendService } from '$lib/types/private';
 */

vi.mock('$lib/services/deployments/poll', () => ({
  retainDeployPolling: vi.fn(() => () => {}),
  recheckDeployments: vi.fn(),
}));

/** @type {any} */
const config = {
  load_config_file: false,
  backend: { name: 'test-repo' },
  app_title: 'Acme CMS',
  media_folder: 'static/uploads',
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      fields: [{ name: 'title', widget: 'string' }],
    },
  ],
};

describe('App', () => {
  beforeEach(() => {
    backendName.current = undefined;
    user.account = undefined;
    auth.unauthenticated = true;
    auth.signingIn = false;
    dataLoaded.current = false;
    prefs.locale = 'auto';
    env.isSmallScreen = false;
    env.isLargeScreen = true;
    window.location.hash = '#/collections';
  });

  test('loads the configuration and welcomes the user', async () => {
    const { container } = await render(App, { config });

    await expect.poll(() => cmsConfigLoaded.current).toBe(true);
    await expect.element(page.getByRole('heading', { name: 'Acme CMS' })).toBeVisible();
    expect(document.title).toBe('Acme CMS');
    expect(document.querySelector('link[rel="icon"]')).not.toBeNull();
    // The touch icon and the manifest are generated from the logo
    await expect.poll(() => document.querySelector('link[rel="apple-touch-icon"]')).not.toBeNull();
    expect(document.querySelector('link[rel="manifest"]')).toHaveAttribute(
      'href',
      expect.stringMatching(/^blob:/),
    );
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    // The page changes are announced to screen readers
    expect(container.querySelector('[role="status"]')).toHaveTextContent(
      announcedPageStatus.current,
    );

    // The dragged item of a sortable list is left faint
    const dragged = document.createElement('div');

    dragged.className = 'drag-placeholder';
    container.append(dragged);
    expect(getComputedStyle(dragged).opacity).toBe('0.25');
    dragged.remove();

    // Neither is there until the logo has been processed
    appIconURLs.current = undefined;
    await expect.poll(() => document.querySelector('link[rel="apple-touch-icon"]')).toBeNull();
    expect(document.querySelector('link[rel="manifest"]')).toBeNull();
  });

  test('doesn’t load the configuration in an unsupported browser', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    missingBrowserFeatures.current = ['Iterator helpers'];
    cmsConfig.current = undefined;

    try {
      await render(App, { config });

      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent('Your browser is not supported.');
      expect(cmsConfigLoaded.current).toBe(false);
      expect(consoleError).toHaveBeenCalledWith('Unsupported browser. Missing features:', [
        'Iterator helpers',
      ]);
    } finally {
      missingBrowserFeatures.current = [];
      consoleError.mockRestore();
    }
  });

  test('shows the app once signed in and the data is loaded', async () => {
    const { container } = await render(App, { config });

    await expect.poll(() => cmsConfigLoaded.current).toBe(true);

    // The sign-in page selects the configured backend once its chunk is loaded, having found no
    // cached user to sign in automatically
    await expect.poll(() => backendName.current).toBe('test-repo');
    user.account = /** @type {any} */ ({ backendName: 'test-repo' });
    auth.unauthenticated = false;
    dataLoaded.current = true;

    await expect.element(page.getByRole('toolbar', { name: 'Global' })).toBeVisible();
    await expect.element(page.getByRole('group', { name: 'Content Library' })).toBeInTheDocument();

    // The state of the site is announced in a region of its own
    announcedSiteStatus.current = 'Site Updated';
    await expect
      .poll(() =>
        [...container.querySelectorAll('[role="status"]')].map(({ textContent }) => textContent),
      )
      .toContain('Site Updated');
    announcedSiteStatus.current = '';

    // The document is titled after the main area, or after the overlay covering it. On the narrow
    // test viewport the collection index has no main area, so the titles are set by hand
    expect(document.title).toBe('Acme CMS');
    mainAreaTitle.current = 'Posts Collection';
    await expect.poll(() => document.title).toBe('Posts Collection – Acme CMS');
    overlayTitle.current = 'Posts › Hello';
    await expect.poll(() => document.title).toBe('Posts › Hello – Acme CMS');
    overlayTitle.current = '';
    mainAreaTitle.current = '';

    // Signing out brings the entrance page back
    await signOut();
    await expect.element(page.getByRole('heading', { name: 'Acme CMS' })).toBeVisible();
    await expect.poll(() => document.title).toBe('Acme CMS');
  });

  test('shows the backend status only while a backend is selected', async () => {
    const { github } = /** @type {Record<string, BackendService>} */ (gitBackendServices);
    const { checkStatus } = github;
    const incident = page.getByText(/is experiencing a minor incident/);

    // Keep the automatic sign-in from selecting the configured backend, and let one started by an
    // earlier test finish
    auth.signingIn = true;
    await loadBackendService('test-repo');
    backendName.current = undefined;
    github.checkStatus = vi.fn().mockResolvedValue('minor');

    try {
      await render(App, { config });
      await expect.poll(() => cmsConfigLoaded.current).toBe(true);
      expect(github.checkStatus).not.toHaveBeenCalled();
      await expect.element(incident).not.toBeInTheDocument();

      backendName.current = 'github';
      await expect.element(incident).toBeVisible();

      backendName.current = undefined;
      await expect.element(incident).not.toBeInTheDocument();
    } finally {
      github.checkStatus = checkStatus;
    }
  });

  test('keeps the infobars out of the focus order while an overlay covers them', async () => {
    const { container } = await render(App, { config });
    const infobars = /** @type {HTMLElement} */ (container.querySelector('.infobars'));

    expect(infobars).not.toHaveAttribute('inert');

    try {
      showContentOverlay.current = true;
      await expect.poll(() => infobars.inert).toBe(true);
    } finally {
      showContentOverlay.current = false;
    }

    await expect.poll(() => infobars.inert).toBe(false);
  });

  test('opens external links in a new tab', async () => {
    await render(App, { config });

    const link = document.createElement('a');

    link.href = 'https://example.com/';
    link.textContent = 'External';
    document.body.appendChild(link);

    try {
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');

      const internal = document.createElement('a');

      internal.href = '#/collections';
      document.body.appendChild(internal);
      internal.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      expect(internal.target).toBe('');
      internal.remove();

      // The press can land on an element within the link
      const nested = document.createElement('a');
      const strong = document.createElement('strong');

      nested.href = 'https://example.com/guide';
      strong.textContent = 'Guide';
      nested.appendChild(strong);
      document.body.appendChild(nested);
      strong.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      expect(nested.target).toBe('_blank');
      expect(nested.rel).toBe('noopener noreferrer');
      nested.remove();

      // Anything else is left alone
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      expect(link.target).toBe('_blank');
    } finally {
      link.remove();
    }
  });

  test('fixes the position of a static custom mount element', async () => {
    const ncRoot = document.createElement('div');

    ncRoot.id = 'nc-root';
    ncRoot.style.height = '100px';
    document.body.appendChild(ncRoot);

    try {
      await render(App, { config });
      await expect.poll(() => ncRoot.style.position).toBe('relative');
    } finally {
      ncRoot.remove();
    }
  });

  test('pins a collapsed custom mount element below the page header', async () => {
    const header = document.createElement('header');
    const ncRoot = document.createElement('div');

    header.style.height = '50px';
    ncRoot.id = 'nc-root';
    document.body.prepend(header, ncRoot);

    try {
      await render(App, { config });
      await expect.poll(() => ncRoot.style.position).toBe('fixed');
      expect(ncRoot.style.inset).toBe('50px 0px 0px');
    } finally {
      header.remove();
      ncRoot.remove();
    }
  });

  test('keeps the install prompt the browser offers before the account menu is opened', async () => {
    const { unmount } = await render(App, { config });

    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: vi.fn(),
    });

    try {
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(installPrompt.current).toBe(event);

      // The listeners are removed with the app
      unmount();
      installPrompt.current = null;
      window.dispatchEvent(event);
      expect(installPrompt.current).toBeNull();
    } finally {
      installPrompt.current = null;
    }
  });
});
