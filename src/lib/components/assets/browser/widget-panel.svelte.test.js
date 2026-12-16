import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { initTestConfig } from '$lib/test/config';

import WidgetPanel from './widget-panel.svelte';

describe('WidgetPanel', () => {
  test('shows the panel of the given service', async () => {
    await initTestConfig({});

    const { unmount } = await render(WidgetPanel, { serviceId: 'imagekit', onSelect: vi.fn() });

    await expect.element(page.getByRole('button', { name: 'Open ImageKit' })).toBeVisible();
    unmount();

    await render(WidgetPanel, { serviceId: 'cloudinary', onSelect: vi.fn(), hidden: true });
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });
});
