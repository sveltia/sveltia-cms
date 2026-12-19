import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { assistantModelPreference } from '$lib/services/contents/editor/assistant/model';
import { seoModelPreference } from '$lib/services/integrations/ai/seo-model';
import { visionModelPreference } from '$lib/services/integrations/ai/vision';
import { prefs } from '$lib/services/user/prefs.svelte';

import ModelApiKeyDialog from './model-api-key-dialog.svelte';

const respond = vi.fn(() => {
  visionModelPreference.apiKeyRequest.current = undefined;
  seoModelPreference.apiKeyRequest.current = undefined;
});

describe('ModelApiKeyDialog', () => {
  beforeEach(() => {
    prefs.apiKeys = {};
    prefs.defaultVisionService = undefined;
    prefs.defaultVisionModel = undefined;
    prefs.defaultSeoService = undefined;
    prefs.defaultSeoModel = undefined;
    visionModelPreference.apiKeyRequest.current = undefined;
    seoModelPreference.apiKeyRequest.current = undefined;
  });

  test('takes the API key of the model selected for images', async () => {
    await render(ModelApiKeyDialog, {
      preference: visionModelPreference,
      strKeyPrefix: 'prefs.assets.vision',
    });

    const dialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

    expect(dialog.elements()).toHaveLength(0);
    visionModelPreference.apiKeyRequest.current = { respond };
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

  test('takes the API key of the model selected for SEO, apart from the one for images', async () => {
    await render(ModelApiKeyDialog, {
      preference: seoModelPreference,
      strKeyPrefix: 'prefs.contents.seo',
    });

    const dialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

    seoModelPreference.apiKeyRequest.current = { respond };
    await expect.element(dialog).toMatchTextContent('Sign up for Anthropic API');
    await dialog.getByRole('combobox', { name: 'Select Model' }).click();
    // It takes text only, which any model does
    await page.getByRole('option', { name: 'DeepSeek V4 Pro' }).click();
    await expect.poll(() => prefs.defaultSeoModel).toBe('deepseek-v4-pro');
    expect(prefs.defaultVisionModel).toBeUndefined();
  });

  test('can have a title of its own, and is cancelled if it’s removed while open', async () => {
    const { unmount } = await render(ModelApiKeyDialog, {
      preference: assistantModelPreference,
      strKeyPrefix: 'entry_sidebar.assistant',
      title: 'AI Assistant',
    });

    const dialog = page.getByRole('alertdialog', { name: 'AI Assistant' });

    // Not the one the other tests share, which is also called as their dialogs are removed
    const respondToAssistant = vi.fn(() => {
      assistantModelPreference.apiKeyRequest.current = undefined;
    });

    assistantModelPreference.apiKeyRequest.current = { respond: respondToAssistant };
    await expect.element(dialog).toMatchTextContent('to chat with the AI model about your entries');
    await expect.element(dialog.getByRole('combobox', { name: 'Select Model' })).toBeVisible();
    await unmount();
    expect(respondToAssistant).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  test('can be cancelled', async () => {
    await render(ModelApiKeyDialog, {
      preference: visionModelPreference,
      strKeyPrefix: 'prefs.assets.vision',
    });
    visionModelPreference.apiKeyRequest.current = { respond };

    const dialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(undefined));
    await expect.element(dialog).not.toBeInTheDocument();
  });
});
