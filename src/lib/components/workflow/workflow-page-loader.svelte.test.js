import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import NotFoundPage from '$lib/components/global/not-found-page.svelte';
import { loadChunk } from '$lib/services/app/dependencies';
import { workflowServices } from '$lib/services/workflow/backend';
import ErrorBoundaryHost from '$lib/test/error-boundary-host.svelte';

import WorkflowPageLoader from './workflow-page-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

describe('WorkflowPageLoader', () => {
  beforeEach(() => {
    workflowServices.reset();
  });

  test('renders the page from the `workflow` chunk once it’s loaded', async () => {
    // Any page will do to tell that the one from the chunk is rendered
    vi.mocked(loadChunk).mockResolvedValueOnce({ WorkflowPage: NotFoundPage });
    await render(WorkflowPageLoader, {});

    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('workflow');
  });

  test('leaves a chunk that can’t be loaded to the error boundary, which tries again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(loadChunk)
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce({ WorkflowPage: NotFoundPage });
    await render(ErrorBoundaryHost, { component: WorkflowPageLoader });

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/this page can’t be displayed\. \u2068Failed to fetch\u2069/);

    await page.getByRole('button', { name: 'Try Again' }).click();

    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });
});
