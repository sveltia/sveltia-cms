import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createRawState } from '$lib/services/utils/state.svelte';

import ValueFilterMenuItems from './value-filter-menu-items.svelte';

/**
 * Value filters with each kind of choice label.
 * @type {any[]}
 */
const menus = [
  {
    field: 'featured',
    label: 'Featured',
    fieldConfig: { name: 'featured', widget: 'boolean' },
    choices: [
      { key: 'true', value: true, label: 'true' },
      { key: 'false', value: false, label: 'false' },
      { key: '', value: null, label: '' },
    ],
  },
  {
    field: 'status',
    label: 'Status',
    fieldConfig: { name: 'status', widget: 'select' },
    // The empty value has a label of its own, and `'null'` is not the empty value
    choices: [
      { key: 'null', value: 'null', label: 'null' },
      { key: '', value: null, label: 'Unsorted' },
    ],
  },
];

/**
 * Get the text of each choice in the open submenu, without the check mark ligature.
 * @returns {string[]} Labels.
 */
const getChoiceNames = () =>
  page
    .getByRole('menuitemcheckbox')
    .elements()
    .map((el) => el.querySelector('.content')?.textContent?.trim() ?? '');

/**
 * Whether a submenu is open.
 * @returns {boolean} Result.
 */
const isSubmenuOpen = () => !!document.querySelector('dialog.popup.open');

/**
 * Get the open submenu. A closed one can linger in the DOM for a while, so the open one has to be
 * picked explicitly.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const getOpenSubmenu = () =>
  page.elementLocator(/** @type {HTMLElement} */ (document.querySelector('dialog.popup.open')));

/**
 * Opening a dialog is only checked by the test of long lists.
 */
const onOpenDialog = vi.fn();

describe('ValueFilterMenuItems', () => {
  test('lists the choices of a field in a submenu, localizing Boolean and empty values', async () => {
    const currentView = createRawState(/** @type {any} */ ({}));

    await render(ValueFilterMenuItems, { currentView, menus, onOpenDialog });
    await page.getByRole('menuitem', { name: 'Featured' }).click();

    await expect.poll(getChoiceNames).toEqual(['Yes', 'No', 'None']);
    // Without fixed filters above, the only divider is the one before the button
    expect(page.getByRole('separator').elements()).toHaveLength(1);
  });

  test('keeps the label a Select option gives to the empty value', async () => {
    const currentView = createRawState(/** @type {any} */ ({}));

    await render(ValueFilterMenuItems, { currentView, menus, onOpenDialog, hasFixedFilters: true });
    expect(page.getByRole('separator').elements()).toHaveLength(2);
    await page.getByRole('menuitem', { name: 'Status' }).click();

    await expect.poll(getChoiceNames).toEqual(['null', 'Unsorted']);
  });

  test('picks and unpicks a value, telling apart `null` and `‘null’`', async () => {
    const currentView = createRawState(/** @type {any} */ ({ type: 'list' }));

    await render(ValueFilterMenuItems, { currentView, menus, onOpenDialog });
    await page.getByRole('menuitem', { name: 'Status' }).click();

    await page.getByRole('menuitemcheckbox').nth(1).click();
    await expect
      .poll(() => currentView.current)
      .toEqual({ type: 'list', valueFilters: { status: [null] } });
    // Choosing an item closes the submenu
    await expect.poll(isSubmenuOpen).toBe(false);

    await page.getByRole('menuitem', { name: '\u2068Status\u2069 (1)' }).click();

    const items = getOpenSubmenu().getByRole('menuitemcheckbox');

    await expect.element(items.nth(1)).toBeChecked();
    await expect.element(items.nth(0)).not.toBeChecked();

    await items.nth(1).click();
    await expect.poll(() => currentView.current).toEqual({ type: 'list' });
  });

  test('shows the number of picked values that are still among the choices', async () => {
    const currentView = createRawState(
      /** @type {any} */ ({
        // `gone` is no longer a value of any entry
        valueFilters: { featured: [true, false], status: ['gone'] },
      }),
    );

    await render(ValueFilterMenuItems, { currentView, menus, onOpenDialog });

    await expect
      .element(
        page.getByRole('menuitem', {
          name: '\u2068Featured\u2069 (2)',
          exact: true,
        }),
      )
      .toBeVisible();
    await expect.element(page.getByRole('menuitem', { name: 'Status', exact: true })).toBeVisible();
  });

  test('clears every filter, and is disabled when none is applied', async () => {
    const currentView = createRawState(/** @type {any} */ ({ filters: [] }));

    await render(ValueFilterMenuItems, { currentView, menus, onOpenDialog });

    const clear = page.getByRole('menuitem', { name: 'Clear Filters' });

    await expect.element(clear).toBeDisabled();

    currentView.current = { filters: [{ field: 'draft', pattern: true }] };
    await expect.element(clear).toBeEnabled();

    currentView.current = { valueFilters: { featured: [true] } };
    await expect.element(clear).toBeEnabled();

    await clear.click();
    await expect.poll(() => currentView.current).toEqual({ filters: [] });
    await expect.element(clear).toBeDisabled();
  });

  test.each([
    [20, false],
    [21, true],
  ])('opens a dialog for more than 20 choices: %i', async (length, hasDialog) => {
    const currentView = createRawState(/** @type {any} */ ({}));

    const choices = Array.from({ length }, (_, index) => ({
      key: `${index}`,
      value: `${index}`,
      label: `Tag ${index}`,
    }));

    const tagMenu = { field: 'tags', label: 'Tags', fieldConfig: { name: 'tags' }, choices };

    await render(ValueFilterMenuItems, { currentView, menus: [tagMenu], onOpenDialog });

    const item = page.getByRole('menuitem', {
      name: hasDialog ? '\u2068Tags\u2069…' : 'Tags',
      exact: true,
    });

    await item.click();

    if (hasDialog) {
      expect(onOpenDialog).toHaveBeenCalledExactlyOnceWith('tags');
    } else {
      await expect.poll(getChoiceNames).toHaveLength(20);
      expect(onOpenDialog).not.toHaveBeenCalled();
    }

    currentView.current = { valueFilters: { tags: ['0', '1'] } };
    await expect
      .element(
        page.getByRole('menuitem', {
          name: `\u2068Tags\u2069 (2)${hasDialog ? '…' : ''}`,
          exact: true,
        }),
      )
      .toBeInTheDocument();
  });
});
