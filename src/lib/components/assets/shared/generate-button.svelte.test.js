import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import GenerateButton from './generate-button.svelte';

const generate = vi.fn();
const onGenerate = vi.fn();
const props = { label: 'Alt Text', generate, onGenerate };
const name = 'Generate \u2068Alt Text\u2069 with AI';

describe('GenerateButton', () => {
  /** @type {PromiseWithResolvers<any>} */
  let response;

  beforeEach(() => {
    response = Promise.withResolvers();
    generate.mockReturnValue(response.promise);
  });

  test('hands over the result, taking no other click in the meantime', async () => {
    await render(GenerateButton, props);

    const button = page.getByRole('button', { name });

    expect(generate).not.toHaveBeenCalled();
    await button.click();
    expect(generate).toHaveBeenCalledOnce();
    await expect.element(button).toBeDisabled();
    response.resolve({ en: 'A barn' });
    await expect.element(button).toBeEnabled();
    expect(onGenerate).toHaveBeenCalledExactlyOnceWith({ en: 'A barn' });
  });

  test('does nothing when the user hasn’t given an API key', async () => {
    await render(GenerateButton, props);

    const button = page.getByRole('button', { name });

    await button.click();
    response.resolve(undefined);
    await expect.element(button).toBeEnabled();
    expect(onGenerate).not.toHaveBeenCalled();
  });

  test('reports a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await render(GenerateButton, props);
    await page.getByRole('button', { name }).click();
    response.reject(new Error('Messages API error: 401'));

    const dialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

    await expect.element(dialog).toMatchTextContent('The image couldn’t be analyzed.');
    await expect.element(dialog).toMatchTextContent('Messages API error: 401');
    expect(onGenerate).not.toHaveBeenCalled();
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('drops the result if the value has been edited in the meantime', async () => {
    const { rerender } = await render(GenerateButton, {
      props: { ...props, context: { en: '' } },
    });

    const button = page.getByRole('button', { name });

    await button.click();
    await rerender({ context: { en: 'My barn' } });
    response.resolve({ en: 'A barn' });
    await expect.element(button).toBeEnabled();
    expect(onGenerate).not.toHaveBeenCalled();
  });

  test('drops the result once the button is gone', async () => {
    const { unmount } = await render(GenerateButton, props);

    await page.getByRole('button', { name }).click();
    await unmount();
    response.resolve({ en: 'A barn' });
    await response.promise;
    expect(onGenerate).not.toHaveBeenCalled();
  });

  test('reports a failure with the message given', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await render(GenerateButton, { ...props, failedMessage: 'Not generated.' });
    await page.getByRole('button', { name }).click();
    response.reject(new Error('No'));
    await expect
      .element(page.getByRole('alertdialog', { name: 'Generate with AI' }))
      .toMatchTextContent('Not generated.');
  });
});
