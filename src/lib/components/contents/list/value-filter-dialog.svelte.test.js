import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createRawState } from '$lib/services/utils/state.svelte';

import ValueFilterDialog from './value-filter-dialog.svelte';

/**
 * Value filter with a long list of choices.
 * @type {any}
 */
const menu = {
  field: 'author',
  label: 'Author',
  fieldConfig: { name: 'author', widget: 'relation' },
  choices: [
    ...Array.from({ length: 100 }, (_, index) => ({
      key: `id-${index}`,
      value: `id-${index}`,
      label: `Person ${String(index).padStart(3, '0')}`,
    })),
    { key: 'zoe', value: 'zoe', label: 'Zoë Zed' },
    { key: '', value: null, label: '' },
  ],
};

/**
 * Get an option of the list.
 * @param {string} name Label.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const getOption = (name) => page.getByRole('option', { name, exact: true });
/**
 * Get the number of picked values shown in the footer.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const getCount = () => page.getByRole('status');

/**
 * Render the dialog, closed, and open it.
 * @param {object} view View settings.
 * @returns {Promise<{ currentView: any, open: () => void, rerender: (props: any) => Promise<void>
 * }>} Current view, and functions to open the dialog again and to update the props.
 */
const openDialog = async (view = {}) => {
  const currentView = createRawState(/** @type {any} */ (view));
  const { component, rerender } = await render(ValueFilterDialog, { currentView, menus: [menu] });

  /** Open the dialog. */
  const open = () => {
    component.open('author');
  };

  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  open();
  await expect.element(page.getByRole('dialog', { name: 'Author' })).toBeVisible();

  return { currentView, open, rerender };
};

/**
 * Wait until the dialog is closed.
 */
const expectClosed = async () => {
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
};

describe('ValueFilterDialog', () => {
  test('focuses the search box and shows the saved values as ticked', async () => {
    await openDialog({ valueFilters: { author: ['id-1', 'gone'] } });

    await expect.element(page.getByRole('searchbox', { name: 'Search Values' })).toHaveFocus();
    await expect.element(getOption('Person 001')).toHaveAttribute('aria-selected', 'true');
    await expect.element(getOption('Person 000')).toHaveAttribute('aria-selected', 'false');
    // The value no entry has anymore isn’t counted
    await expect.element(getCount()).toHaveTextContent('1 of 102 selected');
  });

  test('searches all the choices, keeping the ticked ones while hidden, until OK', async () => {
    const { currentView } = await openDialog({ type: 'list' });
    const search = page.getByRole('searchbox');

    // Not rendered until the list is scrolled
    await expect.element(getOption('Person 099')).not.toBeInTheDocument();
    await search.fill('099 pers');
    await getOption('Person 099').click();
    await expect.element(getOption('Person 000')).not.toBeInTheDocument();

    // Accents are ignored
    await search.fill('zoe');
    await getOption('Zoë Zed').click();
    await search.fill('none');
    await getOption('None').click();
    await search.fill('');
    await getOption('Person 002').click();
    // Untick one of them again
    await getOption('Person 002').click();
    await expect.element(getCount()).toMatchTextContent('3 of');
    expect(currentView.current).toEqual({ type: 'list' });

    await search.fill('099');
    await expect.element(getOption('Person 099')).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'OK' }).click();

    await expectClosed();
    // In the order of the choices
    expect(currentView.current).toEqual({
      type: 'list',
      valueFilters: { author: ['id-99', 'zoe', null] },
    });
  });

  test('loads more choices as the list is scrolled', async () => {
    await openDialog();

    await expect.element(getOption('Person 000')).toBeVisible();

    const list = /** @type {HTMLElement} */ (document.querySelector('[role="listbox"]'));
    const scroller = /** @type {HTMLElement} */ (list.parentElement);

    await expect
      .poll(() => {
        scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' });

        return page.getByRole('option').elements().length;
      })
      .toBe(102);
  });

  test('discards the changes on Cancel or Escape, and starts over when reopened', async () => {
    const view = { valueFilters: { author: ['id-1'] } };
    const { currentView, open } = await openDialog(view);

    await getOption('Person 000').click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expectClosed();
    expect(currentView.current).toEqual(view);

    open();
    await expect.element(getOption('Person 000')).toHaveAttribute('aria-selected', 'false');
    await page.getByRole('searchbox').fill('person');
    await getOption('Person 001').click();
    await userEvent.keyboard('{Escape}');
    await expectClosed();
    expect(currentView.current).toEqual(view);

    open();
    await expect.element(page.getByRole('searchbox')).toHaveValue('');
    await expect.element(getOption('Person 001')).toHaveAttribute('aria-selected', 'true');
  });

  test('unticks everything, removing the filter on OK', async () => {
    const { currentView } = await openDialog({
      valueFilters: { author: ['id-1', 'id-99'] },
    });

    await getOption('Person 000').click();
    await page.getByRole('button', { name: 'Clear All' }).click();

    await expect.element(getOption('Person 000')).toHaveAttribute('aria-selected', 'false');
    await expect.element(getOption('Person 001')).toHaveAttribute('aria-selected', 'false');
    await expect.element(getCount()).toMatchTextContent('0 of');

    await page.getByRole('button', { name: 'OK' }).click();
    await expectClosed();
    expect(currentView.current).toEqual({});
  });

  test('says when nothing matches the search', async () => {
    await openDialog();

    await page.getByRole('searchbox').fill('nobody');

    await expect.element(page.getByRole('alert')).toHaveTextContent('No results found.');
    await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
  });

  test('closes once the field has no choices left', async () => {
    const { rerender } = await openDialog();

    await rerender({ menus: [] });
    await expectClosed();
  });
});
