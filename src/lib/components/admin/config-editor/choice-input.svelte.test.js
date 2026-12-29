import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import ChoiceInput from './choice-input.svelte';

describe('ChoiceInput', () => {
  test('keeps a listed string when Text is chosen, to be edited', async () => {
    const onChange = vi.fn();

    await render(ChoiceInput, {
      props: { labelId: 'choice-label', value: 'draft', values: ['draft'], text: true, onChange },
    });

    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Text' }).click();
    await expect.element(page.getByRole('textbox')).toHaveValue('draft');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('asks before another choice discards an object, if named', async () => {
    const onChange = vi.fn();
    const props = { labelId: 'choice-label', values: ['true', 'false'], custom: true, onChange };
    const dialog = page.getByRole('alertdialog', { name: 'Discard Settings' });
    const select = page.getByRole('combobox');

    /**
     * Choose `true`.
     */
    const choose = async () => {
      await select.click();
      await page.getByRole('option', { name: 'true' }).click();
    };

    const { rerender } = await render(ChoiceInput, {
      props: { ...props, name: 'index_file', value: { fields: [{ name: 'title' }] } },
    });

    await choose();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(select).toHaveTextContent('Custom');
    expect(onChange).not.toHaveBeenCalled();

    await choose();
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => onChange.mock.calls).toEqual([[true]]);

    // There is nothing to lose
    await rerender({ value: {} });
    await choose();
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
