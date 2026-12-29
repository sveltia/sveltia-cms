import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { webSearchKeyRequest } from '$lib/services/contents/editor/assistant/web-search';
import { prefs } from '$lib/services/user/prefs.svelte';

import WebSearchApiKeyDialog from './web-search-api-key-dialog.svelte';

const respond = vi.fn(() => {
  webSearchKeyRequest.current = undefined;
});

describe('WebSearchApiKeyDialog', () => {
  beforeEach(() => {
    prefs.apiKeys = {};
    webSearchKeyRequest.current = undefined;
  });

  test('takes the Firecrawl API key', async () => {
    await render(WebSearchApiKeyDialog);

    const dialog = page.getByRole('alertdialog', { name: 'Web Search' });

    expect(dialog.elements()).toHaveLength(0);
    webSearchKeyRequest.current = { respond };
    await expect.element(dialog).toMatchTextContent('Sign up for Firecrawl');
    await expect
      .element(dialog.getByRole('link', { name: 'Firecrawl' }))
      .toHaveAttribute('href', 'https://www.firecrawl.dev/');
    expect(dialog.getByRole('combobox').elements()).toHaveLength(0);

    const key = `fc-${'a'.repeat(32)}`;

    await dialog.getByRole('textbox', { name: 'API Key' }).fill(key);
    await dialog.getByRole('button', { name: 'OK' }).click();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith(key));
    expect(prefs.apiKeys?.firecrawl).toBe(key);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('cancels the request when closed, and when taken away', async () => {
    const { unmount } = await render(WebSearchApiKeyDialog);

    webSearchKeyRequest.current = { respond };
    await page.getByRole('button', { name: 'Cancel' }).click();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(undefined));

    respond.mockClear();
    webSearchKeyRequest.current = { respond };
    await unmount();
    expect(respond).toHaveBeenCalledWith(undefined);
  });
});
