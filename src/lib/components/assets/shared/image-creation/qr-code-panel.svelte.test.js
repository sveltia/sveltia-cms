import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createQRCode } from '$lib/services/assets/image-creation/qr-code';

import QrCodePanel from './qr-code-panel.svelte';

vi.mock('$lib/services/assets/image-creation/qr-code', { spy: true });

const input = page.getByRole('textbox', { name: 'Enter text or URL for the QR code:' });
const generateButton = page.getByRole('button', { name: 'Generate' });
const preview = page.getByRole('img', { name: 'QR Code Preview' });
const doneButton = page.getByRole('button', { name: 'Done' });

describe('QrCodePanel', () => {
  test('generates an SVG image', async () => {
    const onCreate = vi.fn();

    await render(QrCodePanel, { onCreate });

    await expect.element(page.getByRole('radio', { name: 'SVG' })).toBeChecked();
    await expect.element(generateButton).toBeDisabled();
    await input.fill('   ');
    await expect.element(generateButton).toBeDisabled();
    await input.fill(' https://example.com ');
    await generateButton.click();

    await expect.element(preview).toBeVisible();
    await expect.element(generateButton).toHaveFocus();
    await expect.element(page.getByRole('status')).toHaveTextContent('The QR code is ready.');
    expect(createQRCode).toHaveBeenCalledWith({ text: 'https://example.com', format: 'svg' });

    // The image can be displayed, at its intrinsic size
    await expect
      .poll(() => /** @type {HTMLImageElement} */ (preview.element()).naturalWidth)
      .toBe(1024);
    expect(onCreate).not.toHaveBeenCalled();
    await doneButton.click();

    const [[file]] = onCreate.mock.calls;

    expect(file.type).toBe('image/svg+xml');
    expect(await file.text()).toMatch(/^<svg /);
  });

  test.each([
    ['PNG', 'image/png'],
    ['WebP', 'image/webp'],
  ])('generates a %s image, once the format is changed', async (name, type) => {
    const onCreate = vi.fn();

    await render(QrCodePanel, { onCreate });
    await input.fill('Hello');
    await generateButton.click();
    await expect.element(preview).toBeVisible();

    // The preview no longer matches
    await page.getByRole('radio', { name }).click();
    await expect.element(preview).not.toBeInTheDocument();
    await expect.element(doneButton).not.toBeInTheDocument();

    await generateButton.click();
    await doneButton.click();

    const bitmap = await createImageBitmap(onCreate.mock.calls[0][0]);

    expect(onCreate.mock.calls[0][0].type).toBe(type);
    expect([bitmap.width, bitmap.height]).toEqual([1024, 1024]);
  });

  test('tells why the image couldn’t be generated, until the text is changed', async () => {
    await render(QrCodePanel, { onCreate: vi.fn() });
    await input.fill('x'.repeat(5000));
    await generateButton.click();

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/The text is too long for a QR code\./);
    await expect.element(doneButton).not.toBeInTheDocument();

    await input.fill('x');
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('ignores the result once the text is changed', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

    vi.mocked(createQRCode).mockReturnValueOnce(promise);
    await render(QrCodePanel, { onCreate: vi.fn() });
    await input.fill('Hello');
    await generateButton.click();
    await vi.waitFor(() => expect(createQRCode).toHaveBeenCalledOnce());
    await input.fill('Hello, world');
    resolve({ file: new File(['<svg/>'], 'qr-code.svg', { type: 'image/svg+xml' }) });
    await promise;
    await expect.element(preview).not.toBeInTheDocument();
  });
});
