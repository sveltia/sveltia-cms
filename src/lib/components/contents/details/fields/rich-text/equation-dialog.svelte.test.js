import { describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { mathChunk } from '$lib/services/contents/fields/rich-text/math';

import EquationDialog from './equation-dialog.svelte';

/**
 * Render the dialog and open it.
 * @param {string} source Source of the equation to change.
 * @param {string} [selectedText] Selected text.
 * @returns {Promise<Promise<string | undefined>[]>} The result, wrapped so it isn’t awaited.
 */
const open = async (source, selectedText = '') => {
  const { component } = await render(EquationDialog);

  return [component.edit({ source, selectedText })];
};

/**
 * Get the TeX input.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const texBox = () => page.getByRole('textbox', { name: 'TeX' });

describe('EquationDialog', () => {
  test('writes a new equation with a live preview', async () => {
    const [result] = await open('');
    const insert = page.getByRole('button', { name: 'Insert' });

    await expect.element(insert).toBeDisabled();
    // Ready to type without clicking the field
    await expect.element(texBox()).toHaveFocus();
    await texBox().fill('a_1');
    await expect
      .poll(() => document.querySelector('[role="dialog"] math, dialog math'))
      .not.toBeNull();
    await page.getByRole('radio', { name: 'Block' }).click();
    await insert.click();

    await expect(result).resolves.toBe('$$\na_1\n$$');
  });

  test('starts with the selected text, and can be canceled', async () => {
    const [result] = await open('', ' abc ');

    await expect.element(texBox()).toHaveValue('abc');
    await page.getByRole('button', { name: 'Cancel' }).click();

    await expect(result).resolves.toBeUndefined();
  });

  test('changes an equation, and leaves it as written if it isn’t changed', async () => {
    const [unchanged] = await open('$$x$$');

    await expect.element(page.getByRole('radio', { name: 'Block' })).toBeChecked();
    await page.getByRole('button', { name: 'Update' }).click();
    await expect(unchanged).resolves.toBeUndefined();

    const [changed] = await open('$x$');

    await texBox().last().fill('y');
    await userEvent.tab();
    await page.getByRole('button', { name: 'Update' }).click();
    await expect(changed).resolves.toBe('$y$');
  });

  test('keeps a changed block equation on one line', async () => {
    const [result] = await open('$$x$$');

    await texBox().fill('y');
    await page.getByRole('button', { name: 'Update' }).click();

    await expect(result).resolves.toBe('$$y$$');
  });

  test('changes a block equation to an inline one', async () => {
    const [result] = await open('$$x$$');

    await page.getByRole('radio', { name: 'Inline' }).click();
    await page.getByRole('button', { name: 'Update' }).click();

    await expect(result).resolves.toBe('$x$');
  });

  test('reports a failure to load Temml', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.spyOn(mathChunk, 'load').mockRejectedValue(new Error('offline'));

    await open('');
    await expect.poll(() => log.mock.calls.length).toBeGreaterThan(0);
    load.mockRestore();
    log.mockRestore();
  });

  test('explains TeX that can’t be written', async () => {
    await open('');
    await texBox().fill('a $ b');

    await expect.element(page.getByRole('alert')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Insert' })).toBeDisabled();
  });
});
