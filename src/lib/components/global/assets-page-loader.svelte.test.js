import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import NotFoundPage from '$lib/components/global/not-found-page.svelte';
import { loadChunk } from '$lib/services/app/dependencies';
import { assetsChunk } from '$lib/services/assets/assets-loader';
import ErrorBoundaryHost from '$lib/test/error-boundary-host.svelte';

import AssetsPageLoader from './assets-page-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

describe('AssetsPageLoader', () => {
  beforeEach(() => {
    assetsChunk.reset();
  });

  test('renders the page from the `assets` chunk once it’s loaded', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(loadChunk).mockReturnValueOnce(promise);
    await render(AssetsPageLoader, {});

    expect(page.getByText('Page not found.').elements()).toHaveLength(0);

    // Any page will do to tell that the one from the chunk is rendered
    resolve({ AssetsPage: NotFoundPage });
    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('assets');
  });

  test('leaves a chunk that can’t be loaded to the error boundary, which tries again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(loadChunk)
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce({ AssetsPage: NotFoundPage });
    await render(ErrorBoundaryHost, { component: AssetsPageLoader });

    await expect.element(page.getByRole('alert')).toBeInTheDocument();
    await page.getByRole('button', { name: 'Try Again' }).click();

    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });
});
