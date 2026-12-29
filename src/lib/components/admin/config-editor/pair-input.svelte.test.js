import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import PairInput from './pair-input.svelte';

describe('PairInput', () => {
  const first = page.getByRole('spinbutton', { name: 'label 1' });
  const second = page.getByRole('spinbutton', { name: 'label 2' });

  /**
   * Render the input, named by an element with the text `label`.
   * @param {unknown} value Value of the option.
   * @returns {Promise<import('vitest').Mock>} Change handler.
   */
  const renderInput = async (value) => {
    const label = document.body.appendChild(document.createElement('span'));
    const onChange = vi.fn();

    label.id = 'pair-label';
    label.textContent = 'label';
    await render(PairInput, { props: { labelId: 'pair-label', value, onChange } });

    return onChange;
  };

  test('shows a pair without reporting a change', async () => {
    const onChange = await renderInput([0, -1.25]);

    await expect.element(first).toHaveValue('0');
    await expect.element(second).toHaveValue('-1.25');
    expect(onChange).not.toHaveBeenCalled();
    document.getElementById('pair-label')?.remove();
  });

  test('reports a pair once both are entered, keeping what was typed', async () => {
    const onChange = await renderInput(undefined);

    await expect.element(first).toHaveValue('');
    expect(onChange).not.toHaveBeenCalled();

    await first.fill('1');
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    await second.fill('2');
    expect(onChange).toHaveBeenLastCalledWith([1, 2]);
    await first.clear();
    await expect.poll(() => onChange.mock.lastCall?.[0]).toBeUndefined();
    await expect.element(second).toHaveValue('2');
    document.getElementById('pair-label')?.remove();
  });
});
