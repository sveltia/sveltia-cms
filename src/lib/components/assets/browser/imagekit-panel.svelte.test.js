import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { widgetRequest } from '$lib/services/integrations/media-libraries/cloud/imagekit';
import { initTestConfig } from '$lib/test/config';

import ImagekitPanel from './imagekit-panel.svelte';

/**
 * @import { MediaField } from '$lib/types/public';
 */

describe('ImagekitPanel', () => {
  beforeAll(async () => {
    await initTestConfig({
      media_libraries: {
        imagekit: {
          url_endpoint: 'https://ik.imagekit.io/demo',
          config: { toolbar: { showLogoutButton: false } },
        },
      },
    });
  });

  beforeEach(() => {
    widgetRequest.current = undefined;
  });

  test('opens the widget set up for the field', async () => {
    const onSelect = vi.fn();
    const fieldConfig = /** @type {MediaField} */ ({ name: 'images', widget: 'image', max: 4 });

    await render(ImagekitPanel, { fieldConfig, multiple: true, onSelect });
    await page.getByRole('button', { name: 'Open ImageKit' }).click();

    expect(widgetRequest.current).toEqual({
      settings: {
        toolbar: { showLogoutButton: false },
        multiple: true,
        maxFiles: 4,
      },
      onSelect,
    });
  });

  test('allows a single file by default', async () => {
    await render(ImagekitPanel, { onSelect: vi.fn() });
    await page.getByRole('button', { name: 'Open ImageKit' }).click();

    expect(widgetRequest.current?.settings).toEqual({
      toolbar: { showLogoutButton: false },
      multiple: false,
    });
  });

  test('shows nothing while hidden', async () => {
    await render(ImagekitPanel, { hidden: true, onSelect: vi.fn() });

    expect(page.getByRole('button').elements()).toHaveLength(0);
  });
});
