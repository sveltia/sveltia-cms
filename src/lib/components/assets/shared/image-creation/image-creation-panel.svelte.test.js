import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import ImageCreationPanel from './image-creation-panel.svelte';

describe('ImageCreationPanel', () => {
  test('shows the panel of the method, and keeps its state while hidden', async () => {
    const props = $state({
      method: /** @type {any} */ ('qr_code'),
      hidden: false,
      onCreate: vi.fn(),
    });

    const input = page.getByRole('textbox', { name: 'Enter text or URL for the QR code:' });

    await render(ImageCreationPanel, props);
    await input.fill('Hello');

    props.hidden = true;
    await expect.element(input).not.toBeInTheDocument();

    props.hidden = false;
    await expect.element(input).toHaveValue('Hello');
  });

  test.each([
    ['camera', 'Camera'],
    ['screenshot', 'Screenshot'],
    ['ai', 'AI'],
  ])('shows the %s panel', async (method, name) => {
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockReturnValue(new Promise(() => {}));
    await render(ImageCreationPanel, { method: /** @type {any} */ (method), onCreate: vi.fn() });
    await expect.element(page.getByRole('group', { name })).toBeInTheDocument();
  });

  test('keeps an image too large to be uploaded', async () => {
    const onCreate = vi.fn();

    const props = $state({
      method: /** @type {any} */ ('qr_code'),
      options: { max_file_size: 10 },
      onCreate,
    });

    await render(ImageCreationPanel, props);
    await page.getByRole('textbox').fill('Hello');
    await page.getByRole('button', { name: 'Generate' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect.poll(() => getShownToastText('error')).toMatch(/exceeds the maximum size of/);
    await expect.element(page.getByRole('img', { name: 'QR Code Preview' })).toBeVisible();
    expect(onCreate).not.toHaveBeenCalled();
    await waitForToastsToHide();

    props.options = { max_file_size: 1000000 };
    await page.getByRole('button', { name: 'Done' }).click();
    expect(onCreate).toHaveBeenCalledOnce();
  }, 15000);

  test('shows nothing for an unknown method', async () => {
    await render(ImageCreationPanel, { method: /** @type {any} */ ('unknown'), onCreate: vi.fn() });
    expect(page.getByRole('textbox').elements()).toHaveLength(0);
  });
});
