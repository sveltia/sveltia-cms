import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createRawState } from '$lib/services/utils/state.svelte';

import ItemSelector from './item-selector.svelte';

describe('ItemSelector', () => {
  test('selects and deselects all the items, reporting the count', async () => {
    const allItems = /** @type {any[]} */ (['a', 'b', 'c']);
    const selectedItems = createRawState(/** @type {any[]} */ ([]));
    const { container } = await render(ItemSelector, { allItems, selectedItems });
    const checkbox = page.getByRole('checkbox', { name: 'Select All' });

    await expect.element(checkbox).not.toBeChecked();
    expect(container).toHaveTextContent('');

    await checkbox.click();
    expect(selectedItems.current).toEqual(['a', 'b', 'c']);
    await expect.element(checkbox).toBeChecked();
    expect(container).toHaveTextContent('check 3 of 3 selected');

    await checkbox.click();
    expect(selectedItems.current).toEqual([]);
  });

  test('shows a mixed state for a partial selection', async () => {
    const selectedItems = createRawState(/** @type {any[]} */ (['a']));

    await render(ItemSelector, { allItems: /** @type {any[]} */ (['a', 'b']), selectedItems });
    await expect.element(page.getByRole('checkbox')).toHaveAttribute('aria-checked', 'mixed');
    await expect.element(page.getByText('1 of 2 selected')).toBeVisible();

    // Selecting all from a partial selection
    await page.getByRole('checkbox').click();
    expect(selectedItems.current).toEqual(['a', 'b']);
  });

  test('is disabled without items', async () => {
    await render(ItemSelector, { allItems: [], selectedItems: createRawState([]) });
    await expect.element(page.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');
  });

  test('toggles the current page alone, keeping the other selected items', async () => {
    const allItems = /** @type {any[]} */ (['a', 'b', 'c', 'd']);
    const selectedItems = createRawState(/** @type {any[]} */ (['d']));

    const { container } = await render(ItemSelector, {
      allItems,
      pageItems: /** @type {any[]} */ (['a', 'b']),
      selectedItems,
    });

    const checkbox = page.getByRole('checkbox', { name: 'Select All' });

    // Selected items elsewhere don’t check the box
    await expect.element(checkbox).not.toBeChecked();
    expect(container).toHaveTextContent('1 of 4 selected');

    await checkbox.click();
    expect(selectedItems.current).toEqual(['d', 'a', 'b']);
    await expect.element(checkbox).toBeChecked();
    expect(container).toHaveTextContent('check 3 of 4 selected');

    await checkbox.click();
    expect(selectedItems.current).toEqual(['d']);

    selectedItems.current = ['a'];
    await expect.element(checkbox).toHaveAttribute('aria-checked', 'mixed');
    await checkbox.click();
    expect(selectedItems.current).toEqual(['a', 'b']);
  });

  test('is disabled with an empty page', async () => {
    await render(ItemSelector, {
      allItems: /** @type {any[]} */ (['a']),
      pageItems: [],
      selectedItems: createRawState([]),
    });
    await expect.element(page.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');
  });

  test('can be focused', async () => {
    const { component } = await render(ItemSelector, {
      allItems: /** @type {any[]} */ (['a']),
      selectedItems: createRawState([]),
    });

    component.focus();
    await expect.element(page.getByRole('checkbox')).toHaveFocus();
  });
});
