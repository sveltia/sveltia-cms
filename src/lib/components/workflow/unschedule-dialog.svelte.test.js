import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import UnscheduleDialog from './unschedule-dialog.svelte';

describe('UnscheduleDialog', () => {
  const onOk = vi.fn();
  const dialog = page.getByRole('alertdialog', { name: 'Unschedule and Move' });

  beforeEach(() => {
    onOk.mockClear();
  });

  test('names the stage, and goes ahead once the user agrees', async () => {
    await render(UnscheduleDialog, { open: true, status: 'pending_review', onOk });

    await expect
      .element(dialog)
      .toMatchTextContent(/Moving it to \u2068In Review\u2069 unschedules it\./);
    await dialog.getByRole('button', { name: 'Move and Unschedule' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(onOk).toHaveBeenCalledOnce();
  });

  test.each(['Escape', 'Cancel'])('does nothing when called off with %s', async (action) => {
    await render(UnscheduleDialog, { open: true, status: 'draft', onOk });

    await expect.element(dialog).toBeVisible();

    if (action === 'Escape') {
      await userEvent.keyboard('{Escape}');
    } else {
      await dialog.getByRole('button', { name: action }).click();
    }

    await expect.element(dialog).not.toBeInTheDocument();
    expect(onOk).not.toHaveBeenCalled();
  });
});
