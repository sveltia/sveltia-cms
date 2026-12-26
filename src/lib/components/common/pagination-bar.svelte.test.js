import { addMessages, locale } from '@sveltia/i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { announcedPageStatus } from '$lib/services/app/navigation';
import { env } from '$lib/services/user/env.svelte';

import PaginationBar from './pagination-bar.svelte';

/**
 * Make the props of the second of four pages.
 * @param {Record<string, any>} [overrides] Props to change.
 * @returns {any} Props.
 */
const makeProps = (overrides = {}) => ({
  page: 2,
  pageCount: 4,
  first: 26,
  last: 50,
  total: 90,
  pageSize: 25,
  pageSizes: [25, 50, 100],
  onPageChange: vi.fn(),
  onPageSizeChange: vi.fn(),
  'aria-controls': 'entry-list',
  ...overrides,
});

/**
 * Find the Previous Page button.
 * @returns {ReturnType<typeof page.getByRole>} Locator.
 */
const previous = () => page.getByRole('button', { name: 'Previous Page' });
/**
 * Find the Next Page button.
 * @returns {ReturnType<typeof page.getByRole>} Locator.
 */
const next = () => page.getByRole('button', { name: 'Next Page' });

describe('PaginationBar', () => {
  // Register a right-to-left locale, without strings, so it can be switched to
  beforeAll(() => {
    addMessages('ar', {});
  });

  beforeEach(() => {
    env.isSmallScreen = false;
    announcedPageStatus.current = '';
  });

  afterEach(() => {
    locale.set('en-US');
  });

  test('shows the range and the controls', async () => {
    const { container } = await render(PaginationBar, makeProps());

    await expect.element(page.getByRole('navigation', { name: 'Pagination' })).toBeVisible();
    expect(container.querySelector('.range')?.textContent).toBe('26–50 of 90');
    await expect.element(previous()).toBeEnabled();
    await expect.element(next()).toHaveAttribute('aria-controls', 'entry-list');
    expect(page.getByRole('combobox').elements()).toHaveLength(2);
    // Nothing is announced until the page changes
    expect(announcedPageStatus.current).toBe('');
  });

  test('is hidden while everything fits on the smallest page', async () => {
    await render(PaginationBar, makeProps({ total: 25, pageCount: 1, page: 1 }));
    expect(page.getByRole('navigation').elements()).toHaveLength(0);
  });

  test('goes to the previous and next pages and announces them', async () => {
    const props = makeProps();

    await render(PaginationBar, props);
    await next().click();
    expect(props.onPageChange).toHaveBeenLastCalledWith(3);
    await expect.poll(() => announcedPageStatus.current).toContain('of 4');

    await previous().click();
    expect(props.onPageChange).toHaveBeenLastCalledWith(1);
  });

  test('goes to the previous and next pages with the keyboard shortcuts', async () => {
    const props = makeProps();
    const { rerender } = await render(PaginationBar, props);

    await expect.element(previous()).toHaveAttribute('aria-keyshortcuts', 'Alt+P');
    await expect.element(next()).toHaveAttribute('aria-keyshortcuts', 'Alt+N');
    await userEvent.keyboard('{Alt>}n{/Alt}');
    expect(props.onPageChange).toHaveBeenLastCalledWith(3);
    await userEvent.keyboard('{Alt>}p{/Alt}');
    expect(props.onPageChange).toHaveBeenLastCalledWith(1);

    // There is no page after the last one
    props.onPageChange.mockClear();
    await rerender({ ...props, page: 4 });
    await userEvent.keyboard('{Alt>}n{/Alt}');
    expect(props.onPageChange).not.toHaveBeenCalled();
  });

  test('picks a page and a page size from the menus', async () => {
    const props = makeProps();

    await render(PaginationBar, props);
    await page.getByRole('combobox', { name: 'Page' }).click();
    await page.getByRole('option', { name: 'Page 4' }).click();
    expect(props.onPageChange).toHaveBeenCalledExactlyOnceWith(4);

    await page.getByRole('combobox', { name: 'Items per Page' }).click();
    await page.getByRole('option', { name: '50 per page' }).click();
    expect(props.onPageSizeChange).toHaveBeenCalledExactlyOnceWith(50);
    await expect.poll(() => announcedPageStatus.current).not.toBe('');
  });

  test('disables the buttons at the ends', async () => {
    const { rerender } = await render(PaginationBar, makeProps({ page: 1 }));

    await expect.element(previous()).toBeDisabled();
    await expect.element(next()).toBeEnabled();
    await rerender(makeProps({ page: 4 }));
    await expect.element(next()).toBeDisabled();
    await expect.element(previous()).toBeEnabled();
  });

  test('moves the focus to the other button once one is disabled', async () => {
    const { rerender } = await render(PaginationBar, makeProps({ page: 3 }));

    next().element().focus();
    await rerender(makeProps({ page: 4 }));
    await expect.element(previous()).toHaveFocus();

    await rerender(makeProps({ page: 2 }));
    previous().element().focus();
    await rerender(makeProps({ page: 1 }));
    await expect.element(next()).toHaveFocus();
  });

  test('keeps the focus in the bar when both buttons are disabled', async () => {
    const { rerender } = await render(PaginationBar, makeProps({ page: 2 }));
    const single = makeProps({ page: 1, pageCount: 1 });

    next().element().focus();
    await rerender(single);
    await expect.element(page.getByRole('navigation')).toHaveFocus();

    await rerender(makeProps({ page: 2 }));
    previous().element().focus();
    await rerender(single);
    await expect.element(page.getByRole('navigation')).toHaveFocus();
  });

  test('only shows the range and the buttons on a small screen', async () => {
    env.isSmallScreen = true;
    await render(PaginationBar, makeProps());
    await expect.element(next()).toBeVisible();
    expect(page.getByRole('combobox').elements()).toHaveLength(0);
  });

  test('mirrors the arrows in a right-to-left locale', async () => {
    await render(PaginationBar, makeProps());
    await expect.element(previous()).toHaveTextContent('chevron_left');
    await expect.element(next()).toHaveTextContent('chevron_right');

    locale.set('ar');
    await userEvent.keyboard('{Shift}');
    await expect.element(previous()).toHaveTextContent('chevron_right');
    await expect.element(next()).toHaveTextContent('chevron_left');
  });
});
