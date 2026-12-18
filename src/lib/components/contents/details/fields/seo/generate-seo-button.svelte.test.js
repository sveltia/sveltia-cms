import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { expandSeoField } from '$lib/services/config/seo-fields';
import { generateSeoText } from '$lib/services/integrations/ai/seo-generation';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import GenerateSeoButton from './generate-seo-button.svelte';

vi.mock('$lib/services/integrations/ai/seo-generation', () => ({ generateSeoText: vi.fn() }));

const seoField = expandSeoField({
  name: 'seo',
  widget: 'seo',
  fields: [{ name: 'title', use_ai: true, length: [50, 60] }],
});

const [fieldConfig] = seoField.fields;
const name = 'Generate \u2068Title\u2069 with AI';

/**
 * Render the button within a draft.
 * @param {Record<string, any>} values Flattened values in the default locale.
 * @returns {Promise<any>} Draft.
 */
const renderButton = async (values) => {
  const draft = createMockDraft({
    fields: [{ name: 'title' }, { name: 'body', widget: 'markdown' }, seoField],
    values: { en: values },
  });

  await renderWithDraft(GenerateSeoButton, {
    draft,
    props: { fieldConfig, fieldLabel: 'Title', locale: 'en', keyPath: 'seo.title' },
  });

  return draft;
};

describe('GenerateSeoButton', () => {
  beforeEach(() => {
    vi.mocked(generateSeoText).mockReset();
  });

  test('is disabled until the title and the body are filled in', async () => {
    const draft = await renderButton({ title: 'Hello', body: '' });
    const button = page.getByRole('button', { name });

    await expect.element(button).toBeDisabled();
    draft.currentValues.en.body = 'World';
    await expect.element(button).toBeEnabled();
    draft.currentValues.en.title = ' ';
    await expect.element(button).toBeDisabled();
  });

  test('writes the generated text to the property', async () => {
    vi.mocked(generateSeoText).mockResolvedValue('A good title');

    const draft = await renderButton({ title: 'Hello', body: 'World', 'seo.title': '' });

    await page.getByRole('button', { name }).click();
    await expect.poll(() => draft.currentValues.en['seo.title']).toBe('A good title');
    expect(generateSeoText).toHaveBeenCalledExactlyOnceWith({
      property: 'title',
      locale: 'en',
      title: 'Hello',
      body: 'World',
      length: [50, 60],
    });
  });

  test('leaves the property alone if the user cancels the request for an API key', async () => {
    vi.mocked(generateSeoText).mockResolvedValue(undefined);

    const draft = await renderButton({ title: 'Hello', body: 'World', 'seo.title': 'Mine' });
    const button = page.getByRole('button', { name });

    await button.click();
    await expect.element(button).toBeEnabled();
    expect(draft.currentValues.en['seo.title']).toBe('Mine');
  });

  test('drops the text if the entry has been edited in the meantime', async () => {
    /** @type {PromiseWithResolvers<string>} */
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(generateSeoText).mockReturnValue(promise);

    const draft = await renderButton({ title: 'Hello', body: 'World', 'seo.title': '' });
    const button = page.getByRole('button', { name });

    await button.click();
    draft.currentValues.en.body = 'Changed';
    resolve('A good title');
    await expect.element(button).toBeEnabled();
    expect(draft.currentValues.en['seo.title']).toBe('');
  });

  test('reports a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(generateSeoText).mockRejectedValue(new Error('Messages API error: 401'));
    await renderButton({ title: 'Hello', body: 'World' });
    await page.getByRole('button', { name }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

    await expect.element(dialog).toMatchTextContent('The text couldn’t be generated.');
    await expect.element(dialog).toMatchTextContent('Messages API error: 401');
  });
});
