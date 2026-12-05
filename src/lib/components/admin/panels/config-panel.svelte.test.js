import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import NotFoundPage from '$lib/components/global/not-found-page.svelte';
import { loadChunk } from '$lib/services/app/dependencies';
import { configEditorChunk } from '$lib/services/config/editor-loader';
import ErrorBoundaryHost from '$lib/test/error-boundary-host.svelte';

import ConfigPanel from './config-panel.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

describe('ConfigPanel', () => {
  beforeEach(() => {
    configEditorChunk.reset();
  });

  test('shows the section while the `config-editor` chunk is loading', async () => {
    vi.mocked(loadChunk).mockReturnValueOnce(new Promise(() => {}));
    await render(ConfigPanel, { title: 'CMS Configuration' });

    await expect
      .element(page.getByRole('toolbar', { name: 'CMS Configuration' }))
      .toHaveTextContent('CMS Configuration');
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('config-editor');
    await expect.element(page.getByText('Page not found.')).not.toBeInTheDocument();
  });

  test('renders the editor from the `config-editor` chunk once it’s loaded', async () => {
    // Any component will do to tell that the one from the chunk is rendered
    vi.mocked(loadChunk).mockResolvedValueOnce({ ConfigEditor: NotFoundPage });
    await render(ConfigPanel, { title: 'CMS Configuration' });

    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('config-editor');
  });

  test('leaves a chunk that can’t be loaded to the error boundary, which tries again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(loadChunk)
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce({ ConfigEditor: NotFoundPage });
    await render(ErrorBoundaryHost, { component: ConfigPanel });

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/this page can’t be displayed\. \u2068Failed to fetch\u2069/);

    await page.getByRole('button', { name: 'Try Again' }).click();

    await expect.element(page.getByText('Page not found.')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });
});
