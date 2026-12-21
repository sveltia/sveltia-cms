import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getAdditions } from '$lib/services/app/additions';
import { cmsConfig } from '$lib/services/config/state';
import { showContentOverlay, translatorApiKeyDialogState } from '$lib/services/contents/editor';
import { prefs } from '$lib/services/user/prefs.svelte';

import TranslatorApiKeyDialog from './translator-api-key-dialog.svelte';

vi.mock('$lib/services/app/additions', { spy: true });

/**
 * Paste text into an input, firing an `input` event as the browser does on a paste.
 * @param {HTMLInputElement} input Input element.
 * @param {string} text Text to paste.
 */
const pasteInto = (input, text) => {
  input.value = text;
  input.dispatchEvent(
    new InputEvent('input', { inputType: 'insertFromPaste', data: text, bubbles: true }),
  );
};

describe('TranslatorApiKeyDialog', () => {
  /** @type {typeof cmsConfig.current} */
  let originalConfig;

  beforeEach(() => {
    originalConfig = cmsConfig.current;
    showContentOverlay.current = true;
    prefs.apiKeys = {};
    prefs.defaultTranslationService = 'google';
    prefs.defaultTranslationModel = undefined;
    translatorApiKeyDialogState.current = { show: false, multiple: false };
  });

  afterEach(async () => {
    // Let the dialog finish closing, so its close handler doesn’t settle the next test’s request
    translatorApiKeyDialogState.current.show = false;
    await expect.poll(() => document.querySelector('[role="alertdialog"]')).toBeNull();
    cmsConfig.current = originalConfig;
  });

  test('saves a valid API key for the selected service', async () => {
    const resolve = vi.fn();

    await render(TranslatorApiKeyDialog);

    translatorApiKeyDialogState.current = { show: true, multiple: true, resolve };

    const dialog = page.getByRole('alertdialog', { name: 'Translate Fields' });

    await expect.element(dialog).toBeInTheDocument();
    await expect
      .element(dialog.getByRole('combobox', { name: 'Select Service' }))
      .toHaveTextContent('Google Cloud Translation');
    await expect
      .element(dialog.getByRole('link', { name: 'Cloud Translation API' }))
      .toHaveAttribute(
        'href',
        'https://console.cloud.google.com/apis/library/translate.googleapis.com',
      );

    const input = dialog.getByRole('textbox', { name: 'API Key' });

    await input.fill('invalid');
    expect(resolve).not.toHaveBeenCalled();

    // An invalid key can’t be confirmed: the dialog would close, leaving the translation waiting
    await expect.element(dialog.getByRole('button', { name: 'OK' })).toBeDisabled();

    // A Google Cloud API key
    const apiKey = 'AIzaSyA1234567890abcdefghijklmnopqrstuvwxyz'.slice(0, 39);

    // Typing a valid key doesn’t save it until it’s confirmed
    await input.fill(apiKey);
    await expect.element(input).toHaveValue(apiKey);
    expect(resolve).not.toHaveBeenCalled();
    expect(prefs.apiKeys?.google).toBeUndefined();

    await expect.element(dialog.getByRole('button', { name: 'OK' })).toBeEnabled();
    await dialog.getByRole('button', { name: 'OK' }).click();
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith(apiKey));
    expect(prefs.apiKeys?.google).toBe(apiKey);
    expect(translatorApiKeyDialogState.current.show).toBe(false);

    // The translation isn’t settled again once the dialog has closed
    await expect.poll(() => document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(resolve).toHaveBeenCalledOnce();
  });

  test('saves a pasted API key without confirmation', async () => {
    const resolve = vi.fn();

    await render(TranslatorApiKeyDialog);

    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };

    const dialog = page.getByRole('alertdialog', { name: 'Translate Field' });
    const input = dialog.getByRole('textbox', { name: 'API Key' });

    await expect.element(input).toBeInTheDocument();

    // Pasting an invalid key changes nothing
    pasteInto(/** @type {HTMLInputElement} */ (input.element()), 'invalid');
    await expect.element(input).toHaveValue('invalid');
    expect(resolve).not.toHaveBeenCalled();
    expect(prefs.apiKeys?.google).toBeUndefined();

    // A Google Cloud API key
    const apiKey = 'AIzaSyA1234567890abcdefghijklmnopqrstuvwxyz'.slice(0, 39);

    pasteInto(/** @type {HTMLInputElement} */ (input.element()), apiKey);
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith(apiKey));
    expect(prefs.apiKeys?.google).toBe(apiKey);
    expect(translatorApiKeyDialogState.current.show).toBe(false);
  });

  test('doesn’t cut short a key being typed that already matches the pattern', async () => {
    const resolve = vi.fn();

    prefs.defaultTranslationService = 'anthropic';

    await render(TranslatorApiKeyDialog);

    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };

    const dialog = page.getByRole('alertdialog', { name: 'Translate Field' });
    const input = dialog.getByRole('textbox', { name: 'API Key' });

    await expect
      .element(dialog.getByRole('combobox', { name: 'Select Service' }))
      .toHaveTextContent('Claude Haiku 5.5');

    // A fake Anthropic API key, valid after the first 40 characters following the prefix
    const apiKey = `sk-ant-api03-${'a1B2c3D4e5'.repeat(5)}`;

    await userEvent.type(input, apiKey);
    await expect.element(input).toHaveValue(apiKey);
    expect(resolve).not.toHaveBeenCalled();
    expect(prefs.apiKeys?.anthropic).toBeUndefined();

    await dialog.getByRole('button', { name: 'OK' }).click();
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith(apiKey));
    expect(resolve).toHaveBeenCalledOnce();
    expect(prefs.apiKeys?.anthropic).toBe(apiKey);
    expect(translatorApiKeyDialogState.current.show).toBe(false);
  });

  test('shows the saved key of the selected service', async () => {
    prefs.apiKeys = { google: 'saved-key' };

    await render(TranslatorApiKeyDialog);

    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve: vi.fn() };

    const dialog = page.getByRole('alertdialog', { name: 'Translate Field' });

    await expect.element(dialog.getByRole('textbox', { name: 'API Key' })).toHaveValue('saved-key');

    prefs.defaultTranslationService = 'mistral';
    await expect.element(dialog.getByRole('textbox', { name: 'API Key' })).toHaveValue('');
  });

  test('confirms a custom endpoint that takes no API key without one', async () => {
    const resolve = vi.fn();

    cmsConfig.current = /** @type {any} */ ({
      ai_providers: [
        {
          vendor: 'customendpoint',
          name: 'Local Model',
          url: 'http://localhost:11434/v1',
          models: [{ id: 'llama-4' }],
        },
      ],
    });
    prefs.defaultTranslationService = 'customendpoint:Local Model@http://localhost:11434';

    await render(TranslatorApiKeyDialog);

    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };

    const dialog = page.getByRole('alertdialog', { name: 'Translate Field' });

    await expect
      .element(dialog.getByRole('combobox', { name: 'Select Service' }))
      .toHaveTextContent('llama-4');
    await expect
      .element(dialog)
      .toMatchTextContent('\u2068Local Model\u2069 doesn’t require an API key.');
    expect(dialog.getByRole('link').elements()).toHaveLength(0);
    await expect.element(dialog.getByRole('button', { name: 'OK' })).toBeEnabled();

    await dialog.getByRole('button', { name: 'OK' }).click();
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith(''));
    expect(resolve).toHaveBeenCalledOnce();
    expect(prefs.apiKeys).toEqual({});
    expect(translatorApiKeyDialogState.current.show).toBe(false);
  });

  test('takes the API key an admin has shared', async () => {
    const resolve = vi.fn();

    vi.mocked(getAdditions).mockReturnValue(
      /** @type {any} */ ({ sharedCredentials: { apiKeys: { mistral: 'shared-key' } } }),
    );
    onTestFinished(() => {
      vi.mocked(getAdditions).mockReset();
    });
    await render(TranslatorApiKeyDialog);

    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };

    const dialog = page.getByRole('alertdialog', { name: 'Translate Field' });
    const okButton = dialog.getByRole('button', { name: 'OK' });

    // The key of the default service isn’t shared
    await expect.element(okButton).toBeDisabled();
    await dialog.getByRole('combobox', { name: 'Select Service' }).click();
    await page.getByRole('option', { name: 'Mistral Small 4' }).click();
    await expect.element(okButton).toBeEnabled();

    // The user can still enter their own
    await dialog.getByRole('textbox', { name: 'API Key' }).fill('invalid');
    await expect.element(okButton).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'API Key' }).fill('');
    await okButton.click();
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledExactlyOnceWith('shared-key'));
    expect(prefs.apiKeys).toEqual({});
  });

  test('asks for the API key of a custom endpoint without links', async () => {
    const resolve = vi.fn();

    cmsConfig.current = /** @type {any} */ ({
      ai_providers: [
        {
          vendor: 'customendpoint',
          name: 'My Gateway',
          // eslint-disable-next-line no-template-curly-in-string
          apiKey: '${input:gatewayKey}',
          url: 'https://gateway.example.com/v1',
          models: [{ id: 'gpt-oss', name: 'GPT OSS' }],
        },
      ],
    });
    prefs.defaultTranslationService = 'customendpoint:My Gateway@https://gateway.example.com';
    prefs.defaultTranslationModel = 'gpt-oss';

    await render(TranslatorApiKeyDialog);

    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };

    const dialog = page.getByRole('alertdialog', { name: 'Translate Field' });

    await expect
      .element(dialog.getByRole('combobox', { name: 'Select Service' }))
      .toHaveTextContent('GPT OSS');
    await expect
      .element(dialog)
      .toMatchTextContent(
        'Enter your \u2068My Gateway\u2069 API key here to enable quick translation of text entry fields.',
      );
    expect(dialog.getByRole('link').elements()).toHaveLength(0);

    // A key is required, in any format without spaces
    await expect.element(dialog.getByRole('button', { name: 'OK' })).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'API Key' }).fill('gateway-key');
    await expect.element(dialog.getByRole('button', { name: 'OK' })).toBeEnabled();

    await dialog.getByRole('button', { name: 'OK' }).click();
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith('gateway-key'));
    expect(prefs.apiKeys?.['customendpoint:My Gateway@https://gateway.example.com']).toBe(
      'gateway-key',
    );
  });

  test('resolves with nothing when cancelled or when the editor is closed', async () => {
    const resolve = vi.fn();

    await render(TranslatorApiKeyDialog);

    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith(undefined));
    resolve.mockClear();

    // Dismissed with the Escape key, with an invalid key entered
    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };

    const input = page.getByRole('alertdialog').getByRole('textbox', { name: 'API Key' });

    await input.fill('invalid');
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith(undefined));
    expect(prefs.apiKeys?.google).toBeUndefined();
    resolve.mockClear();

    translatorApiKeyDialogState.current = { show: true, multiple: false, resolve };
    await expect.element(page.getByRole('alertdialog')).toBeInTheDocument();

    showContentOverlay.current = false;
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith(undefined));
    expect(translatorApiKeyDialogState.current.show).toBe(false);
  });
});
