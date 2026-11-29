import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { currentView } from '$lib/services/assets/view/settings';
import { env } from '$lib/services/user/env.svelte';
import { createRawState } from '$lib/services/utils/state.svelte';

import SecondaryToolbar from './secondary-toolbar.svelte';

const sortKeys = [{ key: 'name', label: 'Name' }];

describe('SecondaryToolbar', () => {
  beforeEach(() => {
    env.isSmallScreen = false;
    env.isMediumScreen = false;
    currentView.current = { type: 'grid', showInfo: false };
  });

  afterEach(() => {
    document.body.style.paddingInlineStart = '';
  });

  test('offers the list controls', async () => {
    const searchTerms = createRawState('');

    await render(SecondaryToolbar, {
      allItems: /** @type {any[]} */ (['a', 'b']),
      selectedItems: createRawState([]),
      totalCount: 2,
      sortKeys,
      searchTerms,
    });

    const toolbar = page.getByRole('toolbar', { name: 'Asset List' });

    await expect.element(toolbar.getByRole('checkbox', { name: 'Select All' })).toBeEnabled();
    await expect.element(toolbar.getByRole('button', { name: 'Sort' })).toBeEnabled();
    await expect.element(toolbar.getByRole('button', { name: 'Type' })).toBeEnabled();
    // Repository assets have nothing to group by
    expect(toolbar.getByRole('button', { name: 'Group' }).elements()).toHaveLength(0);

    await toolbar.getByRole('searchbox', { name: 'Search for Files' }).fill('logo');
    await expect.poll(() => searchTerms.current).toBe('logo');

    const infoButton = toolbar.getByRole('button', { name: 'Show Info' });

    // `aria-controls` is only set once the pane, which it points to, is shown
    await expect.element(infoButton).toHaveAttribute('aria-pressed', 'false');
    await expect.element(infoButton).toHaveAttribute('aria-expanded', 'false');
    await expect.element(infoButton).not.toHaveAttribute('aria-controls');
    await infoButton.click();
    expect(currentView.current.showInfo).toBe(true);

    const hideButton = toolbar.getByRole('button', { name: 'Hide Info' });

    await expect.element(hideButton).toHaveAttribute('aria-pressed', 'true');
    await expect.element(hideButton).toHaveAttribute('aria-expanded', 'true');
    await expect.element(hideButton).toHaveAttribute('aria-controls', 'asset-info');
  });

  test('offers the given grouping options', async () => {
    await render(SecondaryToolbar, {
      allItems: /** @type {any[]} */ (['a', 'b']),
      selectedItems: createRawState([]),
      totalCount: 2,
      sortKeys,
      groups: [{ label: 'Domain', field: 'domain' }],
    });

    await page.getByRole('button', { name: 'Group' }).click();

    const menu = page.getByRole('menu', { name: 'Grouping Options' });

    await expect.element(menu.getByRole('menuitemradio', { name: 'None' })).toBeChecked();
    await menu.getByRole('menuitemradio', { name: 'Domain' }).click();
    await expect.poll(() => currentView.current.group).toEqual({ field: 'domain' });
  });

  test('disables the controls that need more assets', async () => {
    await render(SecondaryToolbar, {
      allItems: /** @type {any[]} */ (['a']),
      selectedItems: createRawState([]),
      totalCount: 1,
      sortKeys,
    });

    expect(page.getByRole('searchbox').elements()).toHaveLength(0);
    await expect.element(page.getByRole('button', { name: 'Sort' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Type' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Show Info' })).toBeEnabled();
    await expect.element(page.getByRole('button', { name: 'Switch to List View' })).toBeEnabled();
  });

  test('keeps the filter menu enabled while a filter is applied', async () => {
    const props = {
      allItems: [],
      selectedItems: createRawState([]),
      totalCount: 1,
      sortKeys,
    };

    // The filter hides the only asset, so it couldn’t be reset otherwise
    currentView.current = { type: 'grid', showInfo: false, unused: true };

    const { unmount } = await render(SecondaryToolbar, props);

    await expect.element(page.getByRole('button', { name: 'Type' })).toBeEnabled();
    await expect.element(page.getByRole('button', { name: 'Sort' })).toBeDisabled();
    unmount();

    currentView.current = {
      type: 'grid',
      showInfo: false,
      filter: { field: 'fileType', pattern: 'video' },
    };

    await render(SecondaryToolbar, props);
    await expect.element(page.getByRole('button', { name: 'Type' })).toBeEnabled();
  });

  test('disables everything without assets', async () => {
    await render(SecondaryToolbar, {
      allItems: [],
      selectedItems: createRawState([]),
      totalCount: 0,
      sortKeys,
    });

    await expect.element(page.getByRole('button', { name: 'Show Info' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Switch to List View' })).toBeDisabled();
  });

  test('drops the selector and the info button on a small screen', async () => {
    env.isSmallScreen = true;

    await render(SecondaryToolbar, {
      allItems: /** @type {any[]} */ (['a', 'b']),
      selectedItems: createRawState([]),
      totalCount: 2,
      sortKeys,
    });

    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Show Info' }).elements()).toHaveLength(0);
  });

  test('offers the option to only show the unused assets', async () => {
    // The popup opens right-aligned to the button, so give it room
    document.body.style.paddingInlineStart = '320px';

    await render(SecondaryToolbar, {
      allItems: /** @type {any[]} */ (['a', 'b']),
      selectedItems: createRawState([]),
      totalCount: 2,
      sortKeys,
      unusedFilter: true,
    });

    await page.getByRole('button', { name: 'Type' }).click();

    const option = page
      .getByRole('menu', { name: 'Filtering Options' })
      .getByRole('menuitemcheckbox', { name: 'Not Used in Entries' });

    await expect.element(option).not.toBeChecked();
    await option.click();
    await expect.poll(() => currentView.current.unused).toBe(true);
    // The file type filter is kept as is
    expect(currentView.current.filter).toBeUndefined();

    await page.getByRole('button', { name: 'Type' }).click();
    await expect.element(option).toBeChecked();
    await option.click();
    await expect.poll(() => currentView.current.unused).toBe(false);
  });

  test('leaves out the unused option unless asked', async () => {
    await render(SecondaryToolbar, {
      allItems: /** @type {any[]} */ (['a', 'b']),
      selectedItems: createRawState([]),
      totalCount: 2,
      sortKeys,
    });

    await page.getByRole('button', { name: 'Type' }).click();
    await expect.element(page.getByRole('menu', { name: 'Filtering Options' })).toBeInTheDocument();
    expect(page.getByRole('menuitemcheckbox').elements()).toHaveLength(0);
  });
});
