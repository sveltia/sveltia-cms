import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import GroupSelect from './group-select.svelte';

const groups = [{ name: 'content', label: 'Content' }, { name: 'meta' }];

describe('GroupSelect', () => {
  test('moves the item to another group, but not to the one it’s in', async () => {
    const onMove = vi.fn();

    await render(GroupSelect, { label: 'Field Group', groups, current: groups[1], onMove });

    const select = page.getByRole('combobox', { name: 'Field Group' });

    await expect.element(select).toHaveTextContent('meta');
    await select.click();
    await expect.element(page.getByRole('option')).toHaveLength(2);
    await page.getByRole('option', { name: 'meta' }).click();
    expect(onMove).not.toHaveBeenCalled();

    await select.click();
    await page.getByRole('option', { name: 'Content' }).click();
    expect(onMove).toHaveBeenCalledExactlyOnceWith(groups[0]);
  });

  test('takes the item out of its group', async () => {
    const onMove = vi.fn();

    await render(GroupSelect, {
      label: 'Collection Group',
      groups,
      current: groups[0],
      noneLabel: 'None',
      onMove,
    });

    await page.getByRole('combobox', { name: 'Collection Group' }).click();
    await page.getByRole('option', { name: 'None' }).click();
    expect(onMove).toHaveBeenCalledExactlyOnceWith(undefined);
  });
});
