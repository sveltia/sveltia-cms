import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import SecretGenerator from './secret-generator.svelte';

const generateButton = page.getByRole('button', { name: 'Generate a Secret' });
const field = page.getByLabelText('Generated secret');
const copyButton = page.getByRole('button', { name: 'Copy the Secret' });
/**
 * Get the value of the generated secret field.
 * @returns {string} Value.
 */
const getValue = () => /** @type {HTMLInputElement} */ (field.element()).value;

describe('SecretGenerator', () => {
  test('generates a new secret on each press, without storing it', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    await render(SecretGenerator, {});
    await expect.element(field).not.toBeInTheDocument();
    await generateButton.click();
    await expect.element(field).toHaveAttribute('readonly');

    const first = getValue();

    expect(first).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    await expect.element(page.getByText(/ADMIN_SECRET/)).toBeVisible();
    await generateButton.click();
    await expect.poll(getValue).not.toBe(first);
    expect(setItem).not.toHaveBeenCalled();
  });

  test('copies the secret', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

    await render(SecretGenerator, {});
    await generateButton.click();
    await copyButton.click();

    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(getValue()));
    await expect.element(page.getByRole('status')).toHaveTextContent('Copied');
  });

  test('says when the clipboard refuses the secret', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockRejectedValue(new Error('Denied'));

    await render(SecretGenerator, {});
    await generateButton.click();
    await copyButton.click();

    const alert = page.getByRole('alert');

    await expect.element(alert).toHaveTextContent('Couldn’t copy to clipboard.');
    writeText.mockResolvedValue();
    await copyButton.click();
    await expect.element(alert).not.toBeInTheDocument();
  });
});
