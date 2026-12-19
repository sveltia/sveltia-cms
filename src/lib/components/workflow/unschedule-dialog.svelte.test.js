import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import UnscheduleDialog from './unschedule-dialog.svelte';

describe('UnscheduleDialog', () => {
  const onOk = vi.fn();
  const onCancel = vi.fn();
  const dialog = page.getByRole('alertdialog', { name: 'Unschedule and Move' });

  beforeEach(() => {
    onOk.mockClear();
    onCancel.mockClear();
  });

  test('names the stage, and goes ahead once the user agrees', async () => {
    await render(UnscheduleDialog, { open: true, status: 'pending_review', onOk, onCancel });

    await expect
      .element(dialog)
      .toMatchTextContent(/Moving it to \u2068In Review\u2069 unschedules it\./);
    await dialog.getByRole('button', { name: 'Move and Unschedule' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(onOk).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });

  test('tells when the user calls it off, however it’s dismissed', async () => {
    await render(UnscheduleDialog, { open: true, status: 'draft', onOk, onCancel });

    await expect.element(dialog).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onOk).not.toHaveBeenCalled();
  });

  test('copes without a function to call when it’s called off', async () => {
    await render(UnscheduleDialog, { open: true, status: 'draft', onOk });

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(onOk).not.toHaveBeenCalled();
  });
});
