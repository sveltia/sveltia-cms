import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import SelectionBanner from './selection-banner.svelte';

/**
 * Make the props.
 * @param {any} status Banner status.
 * @returns {any} Props.
 */
const makeProps = (status) => ({
  status,
  onSelectAll: vi.fn(),
  onClear: vi.fn(),
  onFocusLost: vi.fn(),
});

const PAGE_STATUS = { type: 'page', count: 25, total: 340 };
const ALL_STATUS = { type: 'all', count: 340, total: 340 };

describe('SelectionBanner', () => {
  test('has an empty live region without anything to say', async () => {
    await render(SelectionBanner, makeProps(undefined));
    await expect.element(page.getByRole('status')).toHaveTextContent('');
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  test('offers to select all, then to clear the selection', async () => {
    const props = makeProps(PAGE_STATUS);
    const { rerender } = await render(SelectionBanner, props);
    const region = page.getByRole('status').element();

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('All 25 entries on this page are selected.');

    const button = page.getByRole('button', { name: 'Select all 340 entries' });

    await button.click();
    expect(props.onSelectAll).toHaveBeenCalledOnce();

    const element = button.element();

    await rerender({ ...props, status: ALL_STATUS });
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('All 340 entries are selected.');
    // The same live region and button stay, so neither the announcement nor the focus is lost
    expect(page.getByRole('status').element()).toBe(region);
    expect(page.getByRole('button', { name: 'Clear Selection' }).element()).toBe(element);
    await page.getByRole('button', { name: 'Clear Selection' }).click();
    expect(props.onClear).toHaveBeenCalledOnce();
  });

  test('hands the focus over when the focused button goes away', async () => {
    const props = makeProps(ALL_STATUS);
    const { rerender } = await render(SelectionBanner, props);

    page.getByRole('button').element().focus();
    await rerender({ ...props, status: undefined });
    await expect.poll(() => props.onFocusLost.mock.calls.length).toBe(1);
  });

  test('leaves the focus alone when the button doesn’t have it', async () => {
    const props = makeProps(ALL_STATUS);
    const { rerender } = await render(SelectionBanner, props);

    await rerender({ ...props, status: undefined });
    await expect.element(page.getByRole('status')).toHaveTextContent('');
    expect(props.onFocusLost).not.toHaveBeenCalled();
  });
});
