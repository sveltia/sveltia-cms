import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-svelte';

import { backendName } from '$lib/services/backends';
import {
  endOfflineSession,
  offlineSessionStatus,
  startOfflineSession,
} from '$lib/services/backends/offline-session';
import { setOnline } from '$lib/test/connectivity';

import OfflineIndicator from './offline-indicator.svelte';

describe('OfflineIndicator', () => {
  afterEach(() => {
    setOnline(true);
    backendName.current = undefined;
  });

  test('is shown while offline', async () => {
    backendName.current = 'github';

    const { container } = await render(OfflineIndicator, {});

    expect(container.children).toHaveLength(0);

    setOnline(false);
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('your changes can’t be saved until you’re back online');

    setOnline(true);
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('stays until a session started offline has been resumed', async () => {
    const resume = vi.fn(async () => {
      offlineSessionStatus.current = 'failed';

      return true;
    });

    backendName.current = 'github';
    setOnline(false);
    startOfflineSession(resume);
    await render(OfflineIndicator, {});

    const notice = page.getByText(/last visit|Reconnecting/);

    await expect.element(notice).toMatchTextContent('You’re offline. The content is from your');

    // Dismissing it doesn’t hide what comes next
    await page.getByRole('button', { name: 'Dismiss' }).click();
    setOnline(true);
    offlineSessionStatus.current = 'resuming';
    await expect.element(notice).toMatchTextContent('Reconnecting to \u2068GitHub\u2069…');
    await expect.element(page.getByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();

    offlineSessionStatus.current = 'failed';
    await expect.element(notice).toMatchTextContent('Couldn’t connect to \u2068GitHub\u2069.');
    await page.getByRole('button', { name: 'Try Again' }).click();
    expect(resume).toHaveBeenCalledOnce();

    endOfflineSession();
    await expect.element(notice).not.toBeInTheDocument();
  });

  test('can be dismissed until the connection is lost again', async () => {
    setOnline(false);
    await render(OfflineIndicator, {});
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();

    // Nor is it shown in the editor
    expect((await render(OfflineIndicator, {})).container.children).toHaveLength(0);
    await cleanup();
    await render(OfflineIndicator, {});

    setOnline(true);
    setOnline(false);
    await expect.element(page.getByRole('alert')).toBeVisible();
  });

  test('doesn’t warn about saving to the device', async () => {
    setOnline(false);
    await render(OfflineIndicator, {});

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('Features that need an internet connection aren’t available.');
  });
});
