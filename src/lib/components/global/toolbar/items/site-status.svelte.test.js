import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { cmsConfig } from '$lib/services/config';
import { showContentOverlay } from '$lib/services/contents/editor';
import { dismissSiteBuild } from '$lib/services/deployments';
import { recheckDeployments, retainDeployPolling } from '$lib/services/deployments/poll';
import { siteBuildStatus, siteBuildUnsettled } from '$lib/services/deployments/site';
import { env } from '$lib/services/user/env.svelte';

import SiteStatus, { announcedSiteStatus } from './site-status.svelte';

// The state of the site comes from the CI/CD provider, which is out of scope here, so the modules
// are replaced with plain state
vi.mock('$lib/services/deployments/site', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return {
    siteBuildStatus: createRawState(undefined),
    siteBuildUnsettled: createRawState(false),
  };
});
vi.mock('$lib/services/deployments', () => ({ dismissSiteBuild: vi.fn() }));
vi.mock('$lib/services/deployments/poll', () => ({
  retainDeployPolling: vi.fn(),
  recheckDeployments: vi.fn(),
}));

const release = vi.fn();

/**
 * Change the state of the site build.
 * @param {string | undefined} status New status.
 */
const setStatus = (status) => {
  /** @type {any} */ (siteBuildStatus).current = status;
  flushSync();
};

/**
 * Change whether the build still has to be followed.
 * @param {boolean} unsettled New value.
 */
const setUnsettled = (unsettled) => {
  /** @type {any} */ (siteBuildUnsettled).current = unsettled;
  flushSync();
};

/**
 * Open the popup of the button with the given name.
 * @param {string} name Button name.
 */
const openPopup = async (name) => {
  await page.getByRole('button', { name }).click();
  await expect.element(page.getByRole('dialog', { name: 'Site Status' })).toBeVisible();
};

describe('SiteStatus', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ _siteURL: 'https://example.com' });
    setStatus(undefined);
    setUnsettled(false);
    announcedSiteStatus.current = '';
    vi.mocked(retainDeployPolling).mockReturnValue(release);
  });

  afterEach(() => {
    vi.useRealTimers();
    env.isSmallScreen = false;
  });

  test('shows nothing when there is no status', async () => {
    const { container } = await render(SiteStatus, {});

    expect(container.querySelector('button')).toBeNull();
    expect(announcedSiteStatus.current).toBe('');
  });

  test.each([
    ['building', 'Building…', 'progress_activity', 'The site is being updated'],
    ['updated', 'Site Updated', 'check_circle', 'now live on the site'],
    ['failed', 'Build Failed', 'error', 'they’re not live yet'],
  ])('shows the %s state and explains it', async (status, label, icon, text) => {
    setStatus(status);

    await render(SiteStatus, {});

    const button = page.getByRole('button', { name: label });

    await expect.element(button).toHaveClass('site-status', status);
    await expect.element(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button.element().querySelector('.icon')?.textContent).toBe(icon);

    await openPopup(label);
    await expect
      .element(page.getByRole('dialog', { name: 'Site Status' }))
      .toMatchTextContent(text);
    await expect.element(button).toHaveAttribute('aria-expanded', 'true');
    expect(page.getByRole('button', { name: 'Check Again' }).elements()).toHaveLength(
      status === 'failed' ? 1 : 0,
    );
    expect(page.getByRole('button', { name: 'Dismiss' }).elements()).toHaveLength(
      status === 'failed' ? 1 : 0,
    );
  });

  test('is an icon button with the same name on a small screen', async () => {
    env.isSmallScreen = true;
    setStatus('building');

    await render(SiteStatus, {});

    const button = page.getByRole('button', { name: 'Building…' });

    await expect.element(button).toHaveClass('iconic', 'small');
    await expect.element(button).toHaveAttribute('aria-label', 'Building…');
    expect(button.element().textContent?.trim()).toBe('progress_activity');
  });

  test('opens the live site', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    setStatus('updated');
    await render(SiteStatus, {});
    await openPopup('Site Updated');
    await page.getByRole('button', { name: 'View on Live Site' }).click();

    expect(open).toHaveBeenCalledWith('https://example.com', '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  test('opens the address set for links to the site, like the site logo does', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    cmsConfig.current = /** @type {any} */ ({
      _siteURL: 'https://example.com',
      display_url: 'https://www.example.com',
    });
    setStatus('building');
    await render(SiteStatus, {});
    await openPopup('Building…');

    await page.getByRole('button', { name: 'View on Live Site' }).click();

    expect(open).toHaveBeenCalledWith('https://www.example.com', '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  test('checks again or dismisses a failure', async () => {
    setStatus('failed');
    await render(SiteStatus, {});
    await openPopup('Build Failed');
    await page.getByRole('button', { name: 'Check Again' }).click();

    expect(recheckDeployments).toHaveBeenCalledOnce();
    expect(dismissSiteBuild).not.toHaveBeenCalled();

    await page.getByRole('button', { name: 'Dismiss' }).click();

    expect(dismissSiteBuild).toHaveBeenCalledOnce();
  });

  test('dismisses the success state after 10 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render(SiteStatus, {});
    setStatus('updated');

    vi.advanceTimersByTime(9999);
    expect(dismissSiteBuild).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dismissSiteBuild).toHaveBeenCalledOnce();
  });

  test.each(['building', 'failed'])('keeps the %s state', async (status) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render(SiteStatus, {});
    setStatus(status);

    vi.advanceTimersByTime(60000);
    expect(dismissSiteBuild).not.toHaveBeenCalled();
  });

  test('starts the countdown only once the content editor no longer covers the toolbar', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    showContentOverlay.current = true;

    try {
      await render(SiteStatus, {});
      setStatus('updated');

      vi.advanceTimersByTime(60000);
      expect(dismissSiteBuild).not.toHaveBeenCalled();
    } finally {
      showContentOverlay.current = false;
      flushSync();
    }

    vi.advanceTimersByTime(9999);
    expect(dismissSiteBuild).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dismissSiteBuild).toHaveBeenCalledOnce();
  });

  test('stops the countdown when the status changes or the button is removed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const { unmount } = await render(SiteStatus, {});

    setStatus('updated');
    vi.advanceTimersByTime(5000);
    setStatus('building');
    vi.advanceTimersByTime(60000);
    expect(dismissSiteBuild).not.toHaveBeenCalled();

    setStatus('updated');
    vi.advanceTimersByTime(5000);
    await unmount();
    vi.advanceTimersByTime(60000);
    expect(dismissSiteBuild).not.toHaveBeenCalled();
  });

  test('starts the countdown only once the popup is closed', async () => {
    setStatus('building');
    await render(SiteStatus, {});
    await openPopup('Building…');

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setStatus('updated');
    await vi.advanceTimersByTimeAsync(60000);
    expect(dismissSiteBuild).not.toHaveBeenCalled();

    // The popup is closed with real timers, as its transition relies on them
    vi.useRealTimers();

    const setTimer = vi.spyOn(window, 'setTimeout');

    await userEvent.keyboard('{Escape}');
    await expect
      .poll(() => setTimer.mock.calls.filter(([, delay]) => delay === 10000).length)
      .toBe(1);

    const [callback] = /** @type {any} */ (
      setTimer.mock.calls.find(([, delay]) => delay === 10000)
    );

    expect(dismissSiteBuild).not.toHaveBeenCalled();
    callback();
    expect(dismissSiteBuild).toHaveBeenCalledOnce();
    setTimer.mockRestore();
  });

  test('keeps the build followed while it’s unsettled, even with nothing to show', async () => {
    const { unmount } = await render(SiteStatus, {});

    expect(retainDeployPolling).not.toHaveBeenCalled();

    setUnsettled(true);
    expect(retainDeployPolling).toHaveBeenCalledOnce();
    expect(release).not.toHaveBeenCalled();

    setUnsettled(false);
    expect(release).toHaveBeenCalledOnce();

    setUnsettled(true);
    await unmount();
    expect(release).toHaveBeenCalledTimes(2);
  });

  test('announces each change once', async () => {
    await render(SiteStatus, {});

    setStatus('building');
    expect(announcedSiteStatus.current).toBe('Building…');
    setStatus('failed');
    expect(announcedSiteStatus.current).toBe('Build Failed');
    setStatus('updated');
    expect(announcedSiteStatus.current).toBe('Site Updated');
    setStatus(undefined);
    expect(announcedSiteStatus.current).toBe('');
  });
});
