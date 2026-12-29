import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { prefs } from '$lib/services/user/prefs.svelte';
import { initTestConfig } from '$lib/test/config';

import AssetsPanel from './assets-panel.svelte';

describe('AssetsPanel', () => {
  beforeEach(() => {
    prefs.apiKeys = {};
  });

  test('lets the model for images be selected', async () => {
    prefs.defaultVisionService = undefined;
    prefs.defaultVisionModel = undefined;
    await initTestConfig();
    await render(AssetsPanel, {});

    const select = page.getByRole('combobox', { name: 'Select Model' });

    await expect.element(select).toHaveTextContent('Claude Haiku 5.5');
    await select.click();
    await page.getByRole('option', { name: 'Gemini 3.6 Flash' }).click();
    await expect.poll(() => prefs.defaultVisionService).toBe('google-ai');
    expect(prefs.defaultVisionModel).toBe('gemini-3.6-flash');
  });

  test('offers an API key input for each stock photo provider needing one by default', async () => {
    await initTestConfig();

    const { container } = await render(AssetsPanel, {});

    // No cloud storage service is configured; Picsum and Commons need no key
    expect(container.querySelectorAll('a')).toHaveLength(2);
    expect([...container.querySelectorAll('h4')].map((h4) => h4.textContent)).toEqual([
      'Pexels',
      'Pixabay',
    ]);
  });

  test('limits the providers to the configured ones', async () => {
    await initTestConfig({
      media_libraries: { stock_assets: { providers: ['pixabay', 'picsum'] } },
    });

    const { container } = await render(AssetsPanel, {});

    expect([...container.querySelectorAll('h4')].map((h4) => h4.textContent)).toEqual(['Pixabay']);

    const apiKey = `1-${'a'.repeat(25)}`;
    const input = page.getByRole('textbox', { name: '\u2068Pixabay\u2069 API Key' });

    await input.fill(apiKey);
    await input.element().blur();
    expect(prefs.apiKeys?.pixabay).toBe(apiKey);
  });

  test('offers an API key input for a configured cloud storage service', async () => {
    await initTestConfig({
      media_libraries: {
        uploadcare: { config: { publicKey: 'abc' } },
        stock_assets: { providers: ['picsum'] },
      },
    });

    const onChange = vi.fn();
    const { container } = await render(AssetsPanel, { onChange });

    expect([...container.querySelectorAll('h4')].map((h4) => h4.textContent)).toEqual([
      'Uploadcare',
    ]);

    const input = page.getByRole('textbox', { name: '\u2068Uploadcare\u2069 API Key' });

    await input.fill('0123456789abcdef0123');
    await input.element().blur();
    expect(prefs.apiKeys?.uploadcare).toBe('0123456789abcdef0123');
    expect(onChange).toHaveBeenCalledWith({ message: 'API key saved.', status: 'success' });
  });
});

describe('AssetsPanel YouTube API key', () => {
  test('is offered only if a Video field can use YouTube', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'video', widget: 'video' }],
        },
      ],
    });
    await render(AssetsPanel, {});
    await expect
      .element(page.getByRole('heading', { name: 'YouTube API Key' }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole('textbox', { name: '\u2068YouTube\u2069 API Key' }))
      .toBeInTheDocument();
  });

  test('is left out otherwise', async () => {
    await initTestConfig();
    await render(AssetsPanel, {});
    expect(page.getByRole('heading', { name: 'YouTube API Key' }).elements()).toHaveLength(0);
  });
});
