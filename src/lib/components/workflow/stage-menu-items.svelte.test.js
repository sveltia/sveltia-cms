import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import StageMenuItems from './stage-menu-items.svelte';

describe('StageMenuItems', () => {
  test('offers the moves to the other stages, named by the action', async () => {
    const onSelect = vi.fn();

    await render(StageMenuItems, {
      stages: ['draft', 'pending_review', 'pending_publish'],
      current: 'pending_review',
      onSelect,
    });

    const items = page.getByRole('menuitem');

    expect(items.elements().map((el) => el.textContent?.trim())).toEqual([
      'Return to Draft',
      'Mark as Ready',
    ]);
    await items.first().click();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('draft');
  });
});
