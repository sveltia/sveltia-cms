import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { cmsConfig } from '$lib/services/config/state';
import { prefs } from '$lib/services/user/prefs.svelte';

import TranslatorSelector from './translator-selector.svelte';

describe('TranslatorSelector', () => {
  /** @type {typeof cmsConfig.current} */
  let originalConfig;

  beforeEach(() => {
    originalConfig = cmsConfig.current;
    prefs.defaultTranslationService = 'google';
    prefs.defaultTranslationModel = undefined;
  });

  afterEach(() => {
    cmsConfig.current = originalConfig;
  });

  test('selects the default translation service', async () => {
    await render(TranslatorSelector, {});

    const select = page.getByRole('combobox', { name: 'Select Service' });

    await expect.element(select).toHaveTextContent('Google Cloud Translation');
    await select.click();
    await page.getByRole('option', { name: 'Mistral Large 4' }).click();

    await expect.poll(() => prefs.defaultTranslationService).toBe('mistral');
    expect(prefs.defaultTranslationModel).toBe('mistral-large-4-0');
    await expect.element(select).toHaveTextContent('Mistral Large 4');
  });

  test('groups the models by AI service', async () => {
    await render(TranslatorSelector, {});

    await page.getByRole('combobox', { name: 'Select Service' }).click();

    const groups = page.getByRole('group');

    expect(groups.elements()).toHaveLength(5);
    await expect.element(page.getByRole('group', { name: 'Anthropic', exact: true })).toBeVisible();
    await expect.element(page.getByRole('group', { name: 'OpenAI', exact: true })).toBeVisible();
    await expect.element(page.getByRole('group', { name: 'Google', exact: true })).toBeVisible();

    // Google Cloud Translation isn’t in any group
    await expect
      .element(page.getByRole('option', { name: 'Google Cloud Translation' }))
      .toBeVisible();
    expect(
      groups.elements().some((group) => group.textContent?.includes('Google Cloud Translation')),
    ).toBe(false);

    expect(
      page
        .getByRole('group', { name: 'Anthropic', exact: true })
        .getByRole('option')
        .elements()
        .map((option) => option.textContent?.trim()),
    ).toEqual(['Claude Haiku 5.5', 'Claude Sonnet 5.5', 'Claude Opus 5.5', 'Claude Fable 5.2']);
  });

  test('saves the service and the model picked in a group', async () => {
    await render(TranslatorSelector, {});

    const select = page.getByRole('combobox', { name: 'Select Service' });

    await select.click();
    await page
      .getByRole('group', { name: 'Anthropic', exact: true })
      .getByRole('option', { name: 'Claude Opus 5.5' })
      .click();

    await expect.poll(() => prefs.defaultTranslationService).toBe('anthropic');
    expect(prefs.defaultTranslationModel).toBe('claude-opus-5-5');
    await expect.element(select).toHaveTextContent('Claude Opus 5.5');

    // Back to the machine translation service, which has no model
    await select.click();
    await page.getByRole('option', { name: 'Google Cloud Translation' }).click();

    await expect.poll(() => prefs.defaultTranslationService).toBe('google');
    expect(prefs.defaultTranslationModel).toBeUndefined();
  });

  test('selects the first model of a service saved without a model', async () => {
    prefs.defaultTranslationService = 'anthropic';

    await render(TranslatorSelector, {});

    const select = page.getByRole('combobox', { name: 'Select Service' });

    await expect.element(select).toHaveTextContent('Claude Haiku 5.5');
    await select.click();
    await expect
      .element(page.getByRole('option', { name: 'Claude Haiku 5.5' }))
      .toHaveAttribute('aria-selected', 'true');
  });

  test('lists a custom endpoint from the configuration as its own group', async () => {
    cmsConfig.current = /** @type {any} */ ({
      ai_providers: [
        {
          vendor: 'customendpoint',
          name: 'My Gateway',
          url: 'https://gateway.example.com/v1',
          models: [{ id: 'llama-4', name: 'Llama 4' }, { id: 'qwen/qwen-4' }],
        },
      ],
    });

    await render(TranslatorSelector, {});

    const select = page.getByRole('combobox', { name: 'Select Service' });

    await select.click();

    const group = page.getByRole('group', { name: 'My Gateway' });

    await expect.element(group).toBeVisible();
    expect(
      group
        .getByRole('option')
        .elements()
        .map((option) => option.textContent?.trim()),
    ).toEqual(['Llama 4', 'qwen/qwen-4']);

    await group.getByRole('option', { name: 'qwen/qwen-4' }).click();
    await expect
      .poll(() => prefs.defaultTranslationService)
      .toBe('customendpoint:My Gateway@https://gateway.example.com');
    expect(prefs.defaultTranslationModel).toBe('qwen/qwen-4');
    await expect.element(select).toHaveTextContent('qwen/qwen-4');
  });
});
