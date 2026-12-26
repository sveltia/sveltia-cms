import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import NotFoundPage from '$lib/components/global/not-found-page.svelte';
import { loadChunk } from '$lib/services/app/dependencies';
import { settingsChunk } from '$lib/services/app/settings-loader';
import { assetsChunk } from '$lib/services/assets/assets-loader';
import { workflowServices } from '$lib/services/workflow/backend';
import ErrorBoundaryHost from '$lib/test/error-boundary-host.svelte';

import PageLoader from './page-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

describe('PageLoader', () => {
  beforeEach(() => {
    assetsChunk.reset();
    settingsChunk.reset();
    workflowServices.reset();
  });

  test.each(
    /** @type {const} */ ([
      ['assets', 'AssetsPage'],
      ['settings', 'SettingsPage'],
      ['workflow', 'WorkflowPage'],
    ]),
  )('renders the page from the `%s` chunk once it’s loaded', async (name, exportName) => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(loadChunk).mockReturnValueOnce(promise);
    await render(PageLoader, { name });

    expect(page.getByText('Page not found.').elements()).toHaveLength(0);

    // Any page will do to tell that the one from the chunk is rendered
    resolve({ [exportName]: NotFoundPage });
    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith(name);
  });

  test('switches between the pages', async () => {
    // Never loaded
    vi.mocked(loadChunk).mockReturnValueOnce(new Promise(() => {}));

    const screen = await render(PageLoader, { name: 'assets' });

    vi.mocked(loadChunk).mockResolvedValueOnce({ SettingsPage: NotFoundPage });
    await screen.rerender({ name: 'settings' });

    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenLastCalledWith('settings');
  });

  test('leaves a chunk that can’t be loaded to the error boundary, which tries again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(loadChunk)
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce({ SettingsPage: NotFoundPage });
    await render(ErrorBoundaryHost, { component: PageLoader, name: 'settings' });

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/this page can’t be displayed\. \u2068Failed to fetch\u2069/);

    await page.getByRole('button', { name: 'Try Again' }).click();

    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });
});
