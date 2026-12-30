import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { prefs } from '$lib/services/user/prefs.svelte';

import UserModelSection from './user-model-section.svelte';

/**
 * Add a model to a new custom endpoint through the dialogs.
 * @param {string} name Provider name.
 */
const addOllamaModel = async (name = 'Ollama') => {
  await page.getByRole('button', { name: 'Add Model' }).click();
  await page.getByRole('textbox', { name: 'Provider Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Endpoint URL' }).fill('http://localhost:11434');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('textbox', { name: 'Model ID' }).fill('llama3.1:8b');
  await page.getByRole('button', { name: 'Save' }).click();
};

describe('UserModelSection', () => {
  beforeEach(() => {
    delete prefs.aiProviders;
    prefs.apiKeys = {};
  });

  test('adds a model to a new custom endpoint', async () => {
    const onChange = vi.fn();

    await render(UserModelSection, { onChange });
    await expect.element(page.getByRole('heading', { name: 'Your Own Models' })).toBeVisible();
    await addOllamaModel();

    await expect.element(page.getByText('llama3.1:8b')).toBeVisible();
    await expect.element(page.getByText('Ollama', { exact: true })).toBeVisible();
    await expect
      .poll(() => prefs.aiProviders)
      .toEqual([
        {
          vendor: 'customendpoint',
          name: 'Ollama',
          url: 'http://localhost:11434',
          models: [{ id: 'llama3.1:8b' }],
        },
      ]);
    expect(onChange).toHaveBeenCalledWith({ message: 'Model saved.', status: 'success' });
  });

  test('keeps Next disabled until the provider is valid, and reports the problem', async () => {
    await render(UserModelSection, {});
    await page.getByRole('button', { name: 'Add Model' }).click();

    const next = page.getByRole('button', { name: 'Next' });

    await expect.element(next).toBeDisabled();
    await page.getByRole('textbox', { name: 'Provider Name' }).fill('Ollama');
    await page.getByRole('textbox', { name: 'Endpoint URL' }).fill('ftp://nope');
    await expect.element(page.getByRole('alert')).toMatchTextContent(/valid URL/);
    await expect.element(next).toBeDisabled();
    await page.getByRole('textbox', { name: 'Endpoint URL' }).fill('http://localhost:11434');
    await expect.element(next).toBeEnabled();
  });

  test('adds a model to a built-in provider, and goes back from the model step', async () => {
    await render(UserModelSection, {});
    await page.getByRole('button', { name: 'Add Model' }).click();
    await page.getByRole('combobox', { name: 'Provider' }).click();
    await page.getByRole('option', { name: 'OpenAI GPT' }).click();
    await expect
      .element(page.getByRole('textbox', { name: 'Provider Name' }))
      .not.toBeInTheDocument();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect
      .element(page.getByRole('textbox', { name: 'Endpoint URL (optional)' }))
      .not.toBeInTheDocument();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('textbox', { name: 'Model ID' }).fill('gpt-new');
    await page.getByRole('textbox', { name: 'Display Name' }).fill('GPT New');
    await userEvent.click(page.getByRole('switch', { name: 'Accepts images' }));
    await page.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(() => prefs.aiProviders)
      .toEqual([{ vendor: 'openai', models: [{ id: 'gpt-new', name: 'GPT New', vision: true }] }]);
  });

  test('edits a model, keeping the provider’s other models', async () => {
    prefs.aiProviders = [
      {
        vendor: 'customendpoint',
        name: 'Ollama',
        url: 'http://localhost:11434',
        models: [{ id: 'a' }, { id: 'b' }],
      },
    ];

    await render(UserModelSection, {});
    await page.getByRole('button', { name: 'Edit Model: a' }).click();
    await expect
      .element(page.getByRole('textbox', { name: 'Provider Name' }))
      .toHaveValue('Ollama');
    await page.getByRole('button', { name: 'Next' }).click();
    // Another model of the provider can’t be reused
    await page.getByRole('textbox', { name: 'Model ID' }).fill('b');
    await expect.element(page.getByRole('alert')).toMatchTextContent(/already has a model/);
    await expect.element(page.getByRole('button', { name: 'Save' })).toBeDisabled();
    await page.getByRole('textbox', { name: 'Model ID' }).fill('a2');
    await page.getByRole('button', { name: 'Save' }).click();

    await expect.poll(() => prefs.aiProviders?.[0].models).toEqual([{ id: 'a2' }, { id: 'b' }]);
  });

  test('keeps the default URL another model of the provider relies on', async () => {
    prefs.aiProviders = [
      {
        vendor: 'customendpoint',
        name: 'Ollama',
        url: 'http://localhost:11434',
        models: [{ id: 'a' }, { id: 'b' }],
      },
    ];

    await render(UserModelSection, {});
    await page.getByRole('button', { name: 'Edit Model: a' }).click();
    await page.getByRole('textbox', { name: 'Endpoint URL' }).fill('');
    await expect.element(page.getByRole('alert')).toMatchTextContent(/Enter the endpoint URL/);
    await expect.element(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  test('deletes a model after confirming', async () => {
    prefs.aiProviders = [
      {
        vendor: 'customendpoint',
        name: 'Ollama',
        url: 'http://localhost:11434',
        models: [{ id: 'a', name: 'Model A' }],
      },
    ];

    const onChange = vi.fn();

    await render(UserModelSection, { onChange });
    await page.getByRole('button', { name: 'Delete Model: Model A' }).click();
    await expect.element(page.getByText(/delete the .*Model A.* model/)).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();

    await vi.waitFor(() => {
      expect(prefs.aiProviders).toEqual([]);
    });
    expect(onChange).toHaveBeenCalledWith({ message: 'Model deleted.', status: 'success' });
  });

  test('sets every option of a custom endpoint and its model', async () => {
    await render(UserModelSection, {});
    await page.getByRole('button', { name: 'Add Model' }).click();
    await page.getByRole('textbox', { name: 'Provider Name' }).fill('Gateway');
    await page.getByRole('combobox', { name: 'API Type' }).click();
    await page.getByRole('option', { name: 'Messages API' }).click();
    await page.getByRole('textbox', { name: 'Endpoint URL' }).fill('https://gw.example/v1');
    await page.getByRole('textbox', { name: 'API Key (optional)' }).fill('secret');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('textbox', { name: 'Model ID' }).fill('big');
    await page
      .getByRole('textbox', { name: 'Endpoint URL (optional)' })
      .fill('https://big.example');
    await page.getByRole('combobox', { name: 'API Type' }).click();
    await page.getByRole('option', { name: 'Responses API' }).click();
    await page.getByRole('combobox', { name: 'API Type' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page.getByRole('combobox', { name: 'API Type' }).click();
    await page.getByRole('option', { name: 'Responses API' }).click();
    await page.getByRole('spinbutton', { name: 'Maximum Input Tokens' }).fill('0');
    await page.getByRole('spinbutton', { name: 'Maximum Input Tokens' }).fill('128000');
    await page.getByRole('spinbutton', { name: 'Maximum Output Tokens' }).fill('0');
    await page.getByRole('spinbutton', { name: 'Maximum Output Tokens' }).fill('4096');
    await page.getByRole('switch', { name: 'Accepts images' }).click();
    await page.getByRole('switch', { name: 'Thinks before answering' }).click();
    await page.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(() => prefs.aiProviders)
      .toEqual([
        {
          vendor: 'customendpoint',
          name: 'Gateway',
          apiType: 'messages',
          url: 'https://gw.example/v1',
          // eslint-disable-next-line no-template-curly-in-string
          apiKey: '${input:apiKey}',
          models: [
            {
              id: 'big',
              url: 'https://big.example',
              apiType: 'responses',
              maxInputTokens: 128000,
              maxOutputTokens: 4096,
              vision: true,
              thinking: true,
            },
          ],
        },
      ]);
    expect(Object.values(prefs.apiKeys ?? {})).toEqual(['secret']);
  });

  test('shows the token limits when editing and removes a cleared one', async () => {
    prefs.aiProviders = [
      {
        vendor: 'customendpoint',
        name: 'Ollama',
        url: 'http://localhost:11434',
        models: [{ id: 'a', maxInputTokens: 128000, maxOutputTokens: 4096 }],
      },
    ];

    await render(UserModelSection, {});
    await page.getByRole('button', { name: 'Edit Model: a' }).click();
    await page.getByRole('button', { name: 'Next' }).click();

    const input = page.getByRole('spinbutton', { name: 'Maximum Input Tokens' });

    await expect.element(input).toHaveValue('128000');
    await expect
      .element(page.getByRole('spinbutton', { name: 'Maximum Output Tokens' }))
      .toHaveValue('4096');
    await input.fill('');
    await page.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(() => prefs.aiProviders?.[0].models)
      .toStrictEqual([{ id: 'a', maxOutputTokens: 4096 }]);
  });

  test('adds a model to a custom endpoint the user has added', async () => {
    prefs.aiProviders = [
      {
        vendor: 'customendpoint',
        name: 'Ollama',
        url: 'http://localhost:11434',
        models: [{ id: 'a' }],
      },
    ];

    await render(UserModelSection, {});
    await page.getByRole('button', { name: 'Add Model' }).click();
    await page.getByRole('combobox', { name: 'Provider' }).click();
    await page.getByRole('option', { name: 'Ollama' }).click();
    await expect
      .element(page.getByRole('textbox', { name: 'Provider Name' }))
      .toHaveValue('Ollama');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('textbox', { name: 'Model ID' }).fill('b');
    await page.getByRole('button', { name: 'Save' }).click();

    await expect.poll(() => prefs.aiProviders?.[0].models).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  test('reports a model without an endpoint', async () => {
    await render(UserModelSection, {});
    await page.getByRole('button', { name: 'Add Model' }).click();
    await page.getByRole('textbox', { name: 'Provider Name' }).fill('Bare');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('textbox', { name: 'Model ID' }).fill('m');
    await expect.element(page.getByRole('alert')).toMatchTextContent(/endpoint URL/);
    await expect.element(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
