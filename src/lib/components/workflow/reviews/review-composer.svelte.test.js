import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import ReviewComposer from './review-composer.svelte';

describe('ReviewComposer', () => {
  test('sends the text and clears it, or cancels', async () => {
    const onSubmit = vi.fn(async () => undefined);
    const onCancel = vi.fn();

    await render(ReviewComposer, {
      label: 'Your reply',
      submitLabel: 'Send',
      onSubmit,
      onCancel,
      autoFocus: true,
    });

    const box = page.getByRole('textbox', { name: 'Your reply' });

    await expect.element(box).toHaveFocus();
    await expect.element(page.getByRole('button', { name: 'Send' })).toBeDisabled();
    await box.fill('Hello');
    await page.getByRole('button', { name: 'Send' }).click();
    expect(onSubmit).toHaveBeenCalledWith('Hello');
    await expect.element(box).toHaveValue('');
    await page.getByRole('button', { name: 'Cancel' }).click();
    expect(onCancel).toHaveBeenCalled();
  });
});
