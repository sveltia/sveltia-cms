import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getUndescribedChanges } from '$lib/services/workflow/undescribed-values';

import UndescribedValues from './undescribed-values.svelte';

vi.mock('$lib/services/workflow/undescribed-values', () => ({ getUndescribedChanges: vi.fn() }));

const entry = /** @type {any} */ ({});

describe('UndescribedValues', () => {
  test('takes values worked out beforehand, and a message of its own', async () => {
    await render(UndescribedValues, {
      values: { changes: [], failed: true },
      failedMessage: 'change_set.values_check_failed',
    });

    await expect.element(page.getByText('Ask a developer', { exact: false })).toBeVisible();
    expect(getUndescribedChanges).not.toHaveBeenCalled();
  });

  test('lists the file, language and new value, or that it’s removed', async () => {
    vi.mocked(getUndescribedChanges).mockReturnValue({
      changes: [
        {
          source: 'Metadata',
          locale: 'French',
          key: 'layout',
          value: '"evil"',
          unseen: false,
          partial: false,
        },
        { source: '', locale: '', key: 'layout', value: undefined, unseen: false, partial: false },
      ],
      failed: false,
    });

    await render(UndescribedValues, { entry });

    const items = page.getByRole('listitem');

    await expect
      .element(items.nth(0))
      .toMatchTextContent(/Metadata ›\s*layout\s*\(French\):\s*"evil"/);
    await expect.element(items.nth(1)).toMatchTextContent(/^\s*layout\s*:\s*Removed\s*$/);
    // The count, as some may be out of view
    await expect.element(page.getByRole('list')).toHaveAccessibleName(/These .*2.* changes/);
  });

  test('lists the values that may not be fully shown apart', async () => {
    const change = { source: '', locale: '', value: '"x"', unseen: false };

    vi.mocked(getUndescribedChanges).mockReturnValue({
      changes: [
        { ...change, key: 'gone', partial: false },
        { ...change, key: 'custom', partial: true },
        { ...change, key: 'other', partial: true },
      ],
      failed: false,
    });

    await render(UndescribedValues, { entry });

    await expect
      .element(page.getByRole('list', { name: /^This change, which the editor doesn’t show/ }))
      .toMatchTextContent('gone');
    await expect
      .element(page.getByRole('list', { name: /may not be fully shown/ }))
      .toMatchTextContent(/custom.*other/s);
  });

  test('lists only the changes a diff doesn’t show, if asked to', async () => {
    const change = { source: '', locale: '', value: '"x"' };

    vi.mocked(getUndescribedChanges).mockReturnValue({
      changes: [
        { ...change, key: 'seen', unseen: false, partial: false },
        { ...change, key: 'unseen', unseen: true, partial: false },
        { ...change, key: 'seen-partly', unseen: false, partial: true },
      ],
      failed: false,
    });

    await render(UndescribedValues, { entry, unseenOnly: true });

    await expect.element(page.getByRole('listitem')).toMatchTextContent('unseen: "x"');
    await expect.element(page.getByRole('list')).toHaveAccessibleName(/^This change/);
  });

  test('shows a long value whole, in an item that scrolls', async () => {
    const value = `"${'a '.repeat(3000)}END"`;

    vi.mocked(getUndescribedChanges).mockReturnValue({
      changes: [{ source: '', locale: '', key: 'x', value, unseen: false, partial: false }],
      failed: false,
    });

    await render(UndescribedValues, { entry });

    const item = page.getByRole('listitem');

    await expect.element(item).toMatchTextContent(/END"/);

    const { scrollHeight, clientHeight } = /** @type {HTMLElement} */ (item.element());

    expect(scrollHeight).toBeGreaterThan(clientHeight);
    expect(getComputedStyle(item.element()).overflowY).toBe('auto');
  });

  test('says when the values couldn’t be checked', async () => {
    vi.mocked(getUndescribedChanges).mockReturnValue({ changes: [], failed: true });

    await render(UndescribedValues, { entry });

    await expect.element(page.getByText(/couldn’t be checked/)).toBeVisible();
  });

  test('renders nothing without changes', async () => {
    vi.mocked(getUndescribedChanges).mockReturnValue({ changes: [], failed: false });

    const { container } = await render(UndescribedValues, { entry });

    expect(container.textContent?.trim()).toBe('');
  });
});
