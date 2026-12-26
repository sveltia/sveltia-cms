import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import NotFoundPage from '$lib/components/global/not-found-page.svelte';
import { loadChunk } from '$lib/services/app/dependencies';
import { settingsChunk } from '$lib/services/app/settings-loader';
import ErrorBoundaryHost from '$lib/test/error-boundary-host.svelte';

import SettingsPageLoader from './settings-page-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

describe('SettingsPageLoader', () => {
  beforeEach(() => {
    settingsChunk.reset();
  });

  test('renders the page from the `settings` chunk once it’s loaded', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(loadChunk).mockReturnValueOnce(promise);
    await render(SettingsPageLoader, {});

    expect(page.getByText('Page not found.').elements()).toHaveLength(0);

    // Any page will do to tell that the one from the chunk is rendered
    resolve({ SettingsPage: NotFoundPage });
    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('settings');
  });

  test('leaves a chunk that can’t be loaded to the error boundary, which tries again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(loadChunk)
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce({ SettingsPage: NotFoundPage });
    await render(ErrorBoundaryHost, { component: SettingsPageLoader });

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/this page can’t be displayed\. \u2068Failed to fetch\u2069/);

    await page.getByRole('button', { name: 'Try Again' }).click();

    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });
});
