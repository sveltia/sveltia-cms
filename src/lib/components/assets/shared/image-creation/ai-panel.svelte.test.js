import { sleep } from '@sveltia/utils/misc';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { prefs } from '$lib/services/user/prefs.svelte';

import AiPanel from './ai-panel.svelte';

const API_KEY = `sk-${'a'.repeat(48)}`;
const panel = page.getByRole('group', { name: 'AI' });
const promptInput = page.getByRole('textbox', { name: 'Describe the image you want' });
const generateButton = page.getByRole('button', { name: 'Generate', exact: true });
const keyInput = page.getByRole('textbox', { name: /OpenAI GPT.* API Key/ });
const preview = page.getByRole('img', { name: 'Image Preview' });

/**
 * Create a response with an image.
 * @param {number} width Image width.
 * @param {string} [color] Color to fill the image with.
 * @returns {Promise<Response>} Response from OpenAI.
 */
const createResponse = async (width, color = '#000') => {
  const canvas = new OffscreenCanvas(width, 60);
  const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));

  context.fillStyle = color;
  context.fillRect(0, 0, width, 60);

  const blob = await canvas.convertToBlob({ type: 'image/webp' });

  return Response.json({ data: [{ b64_json: (await blob.bytes()).toBase64() }] });
};

/**
 * Get a pixel of an image.
 * @param {File} file Image.
 * @returns {Promise<number[]>} Red, green, blue and alpha.
 */
const getPixel = async (file) => {
  const context = /** @type {OffscreenCanvasRenderingContext2D} */ (
    new OffscreenCanvas(100, 60).getContext('2d')
  );

  context.drawImage(await createImageBitmap(file), 0, 0);

  return [...context.getImageData(10, 10, 1, 1).data];
};

/**
 * Get the width of the image shown.
 * @returns {number} Width.
 */
const getWidth = () => /** @type {HTMLImageElement} */ (preview.element()).naturalWidth;

describe('AiPanel', () => {
  /** @type {import('vitest').MockInstance<typeof fetch>} */
  let request;

  beforeEach(() => {
    prefs.apiKeys = { openai: API_KEY };
    prefs.defaultImageService = undefined;
    prefs.defaultImageModel = undefined;
    request = vi.spyOn(window, 'fetch');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  test('generates an image, which can be edited', async () => {
    const onCreate = vi.fn();

    await render(AiPanel, { accept: 'image/png', onCreate });
    await expect.element(generateButton).toBeDisabled();
    // The user hasn’t picked a model yet
    expect(prefs.defaultImageService).toBeUndefined();
    await promptInput.fill('A cat');
    request.mockResolvedValueOnce(await createResponse(100));
    await generateButton.click();
    await expect.element(page.getByText('The image is ready.')).toBeVisible();
    await expect.poll(getWidth).toBe(100);

    await page.getByRole('button', { name: 'Edit Image' }).click();

    const dialog = page.getByRole('dialog', { name: /^Edit .*ai-/ });
    const width = dialog.getByRole('textbox', { name: 'Width' });

    await expect.element(width).toHaveValue('100');
    await width.fill('50');
    await dialog.getByRole('textbox', { name: 'Height' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.poll(getWidth).toBe(50);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect.poll(() => onCreate.mock.calls.length).toBe(1);

    const bitmap = await createImageBitmap(onCreate.mock.calls[0][0]);

    expect(bitmap.width).toBe(50);
    // The service has returned a WebP image
    expect(onCreate.mock.calls[0][0].type).toBe('image/png');
  });

  test('converts the image to the format selected, even after it’s generated', async () => {
    const onCreate = vi.fn();

    await render(AiPanel, { onCreate });
    await expect.element(page.getByRole('radio', { name: 'WebP' })).toBeChecked();
    await promptInput.fill('A cat');
    request.mockResolvedValueOnce(await createResponse(100, 'transparent'));
    await generateButton.click();
    await page.getByRole('radio', { name: 'JPEG' }).click();
    await page.getByRole('button', { name: 'Done' }).dblClick();
    await expect.poll(() => onCreate.mock.calls.length).toBe(1);

    const [[file]] = onCreate.mock.calls;

    expect(file.name).toMatch(/^ai-.+\.(?:jpeg|jpg)$/);
    expect(file.type).toBe('image/jpeg');
    // The transparent background doesn’t come out black
    expect(await getPixel(file)).toEqual([255, 255, 255, 255]);
    // No other image has been requested
    expect(request).toHaveBeenCalledOnce();
  });

  test('doesn’t hand over the image if the panel is gone while it’s converted', async () => {
    const onCreate = vi.fn();
    const { convertToBlob } = OffscreenCanvas.prototype;

    const { promise, resolve } = /** @type {PromiseWithResolvers<void>} */ (
      Promise.withResolvers()
    );

    const { unmount } = await render(AiPanel, { onCreate });

    await promptInput.fill('A cat');
    request.mockResolvedValueOnce(await createResponse(100));
    await generateButton.click();
    await page.getByRole('radio', { name: 'PNG' }).click();

    const encode = vi.spyOn(OffscreenCanvas.prototype, 'convertToBlob').mockImplementation(
      /**
       * Encode once released.
       * @param {ImageEncodeOptions} [options] Options.
       * @returns {Promise<Blob>} Image.
       * @this {OffscreenCanvas}
       */
      async function convertLater(options) {
        await promise;

        return convertToBlob.call(this, options);
      },
    );

    await page.getByRole('button', { name: 'Done' }).click();
    await expect.poll(() => encode.mock.calls.length).toBeGreaterThan(0);
    // Another image can’t be requested in the meantime
    await expect.element(page.getByRole('button', { name: 'Done' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Generate Again' })).toBeDisabled();
    await expect.element(panel).toHaveFocus();
    await unmount();
    resolve();
    await sleep(200);
    encode.mockRestore();
    expect(onCreate).not.toHaveBeenCalled();
  });

  test('offers no format if the field only accepts one', async () => {
    await render(AiPanel, { accept: 'image/png', onCreate: vi.fn() });
    await expect.element(generateButton).toBeVisible();
    expect(page.getByRole('radio').elements()).toHaveLength(0);
  });

  test('keeps the image while another one is generated, which can be canceled', async () => {
    await render(AiPanel, { onCreate: vi.fn() });
    await promptInput.fill('A cat');
    request.mockResolvedValueOnce(await createResponse(100));
    await generateButton.click();
    await expect.element(preview).toBeVisible();

    request.mockReturnValueOnce(new Promise(() => {}));
    await page.getByRole('button', { name: 'Generate Again' }).click();
    await expect.element(page.getByText(/^Generating the image…/)).toBeVisible();
    await expect.poll(() => panel.element().contains(document.activeElement)).toBe(true);
    await expect.element(preview).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Done' })).toBeDisabled();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(page.getByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    await expect.element(panel).toHaveFocus();
    await expect.element(page.getByRole('button', { name: 'Done' })).toBeEnabled();
    expect(request.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
  });

  test('cancels the request once the panel is gone', async () => {
    const { unmount } = await render(AiPanel, { onCreate: vi.fn() });

    await promptInput.fill('A cat');

    /** @type {PromiseWithResolvers<Response>} */
    const { promise, reject } = Promise.withResolvers();

    request.mockReturnValueOnce(promise);
    await generateButton.click();
    await expect.poll(() => request.mock.calls.length).toBe(1);
    await unmount();
    expect(request.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    reject(new DOMException('Aborted', 'AbortError'));
    await sleep(100);
    // Canceling isn’t an error
    // eslint-disable-next-line no-console
    expect(console.error).not.toHaveBeenCalled();
  });

  test('asks for an API key, and for another one if it’s rejected', async () => {
    prefs.apiKeys = {};
    prefs.defaultImageService = 'openai';
    await render(AiPanel, { onCreate: vi.fn() });
    await expect.element(promptInput).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('link', { name: 'your API key' }))
      .toHaveAttribute('href', 'https://platform.openai.com/api-keys');

    const saveButton = page.getByRole('button', { name: 'Save' });

    await keyInput.fill('sk-short');
    await expect.element(saveButton).toBeDisabled();
    await keyInput.fill(API_KEY);
    await saveButton.click();
    await expect.element(promptInput).toBeVisible();
    await expect.element(panel).toHaveFocus();
    expect(prefs.apiKeys?.openai).toBe(API_KEY);

    await promptInput.fill('A cat');
    request.mockResolvedValueOnce(
      Response.json({ error: { message: 'Wrong key.' } }, { status: 401 }),
    );
    await generateButton.click();
    await expect.element(page.getByText(/OpenAI API.* doesn’t accept your API key/)).toBeVisible();
    await expect.element(page.getByText('Wrong key.')).toBeVisible();
    await expect.element(panel).toHaveFocus();

    const input = /** @type {HTMLInputElement} */ (keyInput.element());

    /**
     * Paste a key.
     * @param {string} value Key.
     */
    const paste = (value) => {
      input.value = value;
      input.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', bubbles: true }));
    };

    // Another key is saved as soon as it’s pasted, unless it’s for another service
    paste('sk-ant-api03');
    expect(prefs.apiKeys?.openai).toBe(API_KEY);
    await expect.element(saveButton).toBeDisabled();
    paste(`${API_KEY}b`);
    // The description is kept
    await expect.element(promptInput).toHaveValue('A cat');
    expect(prefs.apiKeys?.openai).toBe(`${API_KEY}b`);
  });

  test('shows why the image can’t be generated, and lets the user pick another model', async () => {
    await render(AiPanel, { onCreate: vi.fn() });
    await promptInput.fill('A cat');
    request.mockResolvedValueOnce(Response.json({ data: [] }));
    await generateButton.click();
    await expect.element(page.getByText(/The model didn’t return an image/)).toBeVisible();

    request.mockResolvedValueOnce(
      Response.json({ error: { message: 'Verify your organization.' } }, { status: 403 }),
    );
    await generateButton.click();
    await expect.element(page.getByText('Verify your organization.')).toBeVisible();

    await page.getByRole('combobox', { name: 'Model' }).click();
    await page.getByRole('option', { name: 'GPT-Image-2.6 Sunburst' }).click();
    await expect.element(page.getByText('Verify your organization.')).not.toBeInTheDocument();
    expect(prefs.defaultImageModel).toBe('gpt-image-2.6-sunburst');
  });
});
