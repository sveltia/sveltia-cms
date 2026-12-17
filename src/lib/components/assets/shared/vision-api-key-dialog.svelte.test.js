import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { visionApiKeyRequest } from '$lib/services/integrations/ai/vision';
import { prefs } from '$lib/services/user/prefs.svelte';

import VisionApiKeyDialog from './vision-api-key-dialog.svelte';

describe('VisionApiKeyDialog', () => {
  const respond = vi.fn(() => {
    visionApiKeyRequest.current = undefined;
  });

  beforeEach(() => {
    prefs.apiKeys = {};
    prefs.defaultVisionService = undefined;
    prefs.defaultVisionModel = undefined;
    visionApiKeyRequest.current = undefined;
  });

  test('takes the API key of the selected model', async () => {
    await render(VisionApiKeyDialog);

    const dialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

    expect(dialog.elements()).toHaveLength(0);
    visionApiKeyRequest.current = { respond };
    await expect.element(dialog).toMatchTextContent('Sign up for Anthropic API');

    await dialog.getByRole('combobox', { name: 'Select Model' }).click();
    // It doesn’t accept images
    expect(page.getByRole('option', { name: 'DeepSeek V4 Pro' }).elements()).toHaveLength(0);
    await page.getByRole('option', { name: 'GPT-6 Luna' }).click();
    await expect.poll(() => prefs.defaultVisionModel).toBe('gpt-6-luna');

    const key = `sk-${'a'.repeat(48)}`;

    await dialog.getByRole('textbox', { name: 'API Key' }).fill(key);
    await dialog.getByRole('button', { name: 'OK' }).click();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledExactlyOnceWith(key));
    expect(prefs.apiKeys?.openai).toBe(key);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('can be cancelled', async () => {
    await render(VisionApiKeyDialog);
    visionApiKeyRequest.current = { respond };

    const dialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(undefined));
    await expect.element(dialog).not.toBeInTheDocument();
  });
});
