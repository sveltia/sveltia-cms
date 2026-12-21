import { beforeEach, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createImageEditor } from '$lib/services/assets/image-editor/editor.svelte';

import Toolbar from './toolbar.svelte';

const widthInput = page.getByRole('textbox', { name: 'Width' });
const heightInput = page.getByRole('textbox', { name: 'Height' });
const lockButton = page.getByRole('button', { name: 'Lock Aspect Ratio' });
const resetButton = page.getByRole('button', { name: 'Reset' });
const cropButton = page.getByRole('button', { name: 'Crop' });
const props = $state({ editor: createImageEditor(), height: 0 });

beforeEach(async () => {
  props.editor = createImageEditor();
  props.editor.load({ width: 400, height: 200 });
  await render(Toolbar, props);
});

describe('Toolbar', () => {
  test('shows the size of the image', async () => {
    await expect.element(page.getByRole('group', { name: 'Image Editing Tools' })).toBeVisible();
    await expect.element(widthInput).toHaveValue('400');
    await expect.element(heightInput).toHaveValue('200');
    await expect.element(resetButton).toBeDisabled();
    await expect.element(cropButton).toBeDisabled();
    await expect.poll(() => props.height).toBeGreaterThan(0);
  });

  test('sets the size once it’s been entered', async () => {
    await widthInput.fill('50');
    expect(props.editor.width).toBe(400);
    await userEvent.tab();
    await expect.poll(() => props.editor.width).toBe(50);

    // The size is limited, and an empty text box is filled with the current size
    await widthInput.fill('5000');
    await userEvent.tab();
    await expect.element(widthInput).toHaveValue('400');
    await heightInput.fill('');
    await userEvent.tab();
    await expect.element(heightInput).toHaveValue('200');
  });

  test('picks an aspect ratio, and swaps the width and height', async () => {
    const select = page.getByRole('combobox', { name: 'Aspect Ratio' });

    await expect.element(lockButton).toHaveAttribute('aria-pressed', 'false');
    await select.click();
    await page.getByRole('option', { name: '1:1' }).click();
    await expect.element(widthInput).toHaveValue('200');
    await expect.element(lockButton).toHaveAttribute('aria-pressed', 'true');

    await lockButton.click();
    await expect.element(select).toMatchTextContent(/Freeform/);

    await widthInput.fill('100');
    await userEvent.tab();
    await expect.element(heightInput).toHaveValue('200');
    await page.getByRole('button', { name: 'Swap Width and Height' }).click();
    await expect.element(widthInput).toHaveValue('200');
    await expect.element(heightInput).toHaveValue('100');
  });

  test('crops the image, and resets the changes', async () => {
    await widthInput.fill('100');
    await userEvent.tab();
    await cropButton.click();
    expect(props.editor.base.width).toBe(100);
    await expect.element(cropButton).toBeDisabled();

    await resetButton.click();
    await expect.element(widthInput).toHaveValue('400');
    await expect.element(resetButton).toBeDisabled();
  });

  test.each(['Swap Width and Height', 'Lock Aspect Ratio', 'Reset'])(
    'shows a tooltip for the %s button',
    async (name) => {
      props.editor.setSize({ width: 100 });
      await page.getByRole('button', { name }).hover();
      await expect.element(page.getByRole('tooltip')).toHaveTextContent(name);
    },
  );
});
