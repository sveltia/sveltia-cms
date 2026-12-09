import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import {
  activated,
  consoleLoaded,
  dialogOpen,
  FRAME_ORIGIN,
} from '$lib/services/integrations/media-libraries/cloud/cloudinary';
import { openNewTab } from '$lib/services/utils/window';
import { initTestConfig } from '$lib/test/config';

import CloudinaryPanel from './cloudinary-panel.svelte';

vi.mock('$lib/services/utils/window', () => ({ openNewTab: vi.fn() }));

/**
 * Deliver a message as if it came from the Cloudinary console.
 * @param {any} data Message data.
 * @param {string} [origin] Origin.
 * @returns {void}
 */
const receiveMessage = (data, origin = FRAME_ORIGIN) => {
  window.dispatchEvent(new MessageEvent('message', { data, origin }));
};

describe('CloudinaryPanel', () => {
  beforeAll(async () => {
    await initTestConfig({
      media_libraries: {
        cloudinary: {
          config: { cloud_name: 'demo', api_key: '123', folder: { path: 'photos' } },
        },
      },
    });
  });

  beforeEach(() => {
    activated.current = false;
    consoleLoaded.current = false;
    dialogOpen.current = false;
    vi.spyOn(console, 'debug').mockImplementation(() => {});
  });

  test('asks to sign in first, then opens the library', async () => {
    await render(CloudinaryPanel, { onSelect: vi.fn() });

    await expect
      .element(page.getByText('After signing in, click the Sign In button again to continue.'))
      .toBeInTheDocument();
    await page.getByRole('button', { name: 'Activate Cloudinary' }).click();
    expect(openNewTab).toHaveBeenCalledWith(
      'https://console.cloudinary.com/console/media_library/cms_login?cms=true',
      { noopener: false },
    );

    // The console reports the sign-in
    receiveMessage(JSON.stringify({ type: 'login', consoleDomain: 'console.cloudinary.com' }));
    expect(activated.current).toBe(true);
    expect(dialogOpen.current).toBe(true);

    dialogOpen.current = false;
    await page.getByRole('button', { name: 'Open Cloudinary' }).click();
    expect(dialogOpen.current).toBe(true);
  });

  // The options are covered by the `getWidgetConfig` and `getSelectedResources` unit tests
  test('passes the selected assets on', async () => {
    const onSelect = vi.fn();

    await render(CloudinaryPanel, { onSelect });
    activated.current = true;
    dialogOpen.current = true;

    receiveMessage({
      type: 'ML_WIDGET_INSERT_DATA',
      data: {
        assets: [
          {
            secure_url: 'https://res.cloudinary.com/demo/a.png',
            derived: [{ secure_url: 'https://res.cloudinary.com/demo/c_fill/a.png' }],
          },
          { secure_url: 'https://res.cloudinary.com/demo/b.png' },
        ],
      },
    });

    // The transformed URL is preferred by default
    expect(onSelect).toHaveBeenCalledWith([
      { url: 'https://res.cloudinary.com/demo/c_fill/a.png' },
      { url: 'https://res.cloudinary.com/demo/b.png' },
    ]);
    expect(dialogOpen.current).toBe(false);

    dialogOpen.current = true;
    receiveMessage({ type: 'ML_WIDGET_HIDE' });
    expect(dialogOpen.current).toBe(false);
  });

  test('ignores messages from elsewhere or in an unknown format', async () => {
    await render(CloudinaryPanel, { onSelect: vi.fn() });

    receiveMessage(JSON.stringify({ type: 'login', consoleDomain: 'x' }), 'https://evil.example');
    receiveMessage('not json');
    receiveMessage(42);
    expect(activated.current).toBe(false);
  });

  test('configures the widget once the console is loaded', async () => {
    const iframe = document.createElement('iframe');

    iframe.id = 'cloudinary-iframe';
    iframe.dataset.mlId = 'ml-1';
    document.body.appendChild(iframe);

    const postMessage = vi.spyOn(/** @type {Window} */ (iframe.contentWindow), 'postMessage');

    try {
      // The iframe component has received the `consoleLoaded` message before the panel is shown
      consoleLoaded.current = true;

      await render(CloudinaryPanel, {
        onSelect: vi.fn(),
        kind: 'image',
        multiple: true,
        fieldConfig: /** @type {any} */ ({ name: 'image', widget: 'image', max: 3 }),
      });

      await vi.waitFor(() => expect(postMessage).toHaveBeenCalled());
      expect(JSON.parse(postMessage.mock.calls[0][0])).toEqual({
        type: 'ML_WIDGET_SHOW',
        data: {
          mlId: 'ml-1',
          config: {
            folder: { path: 'photos', resource_type: 'image' },
            multiple: true,
            max_files: 3,
          },
        },
      });
      expect(postMessage.mock.calls[0][1]).toBe(FRAME_ORIGIN);
    } finally {
      iframe.remove();
    }
  });

  test('waits for the console to load before configuring the widget', async () => {
    const iframe = document.createElement('iframe');

    iframe.id = 'cloudinary-iframe';
    document.body.appendChild(iframe);

    const postMessage = vi.spyOn(/** @type {Window} */ (iframe.contentWindow), 'postMessage');

    try {
      await render(CloudinaryPanel, { onSelect: vi.fn() });
      expect(postMessage).not.toHaveBeenCalled();

      consoleLoaded.current = true;
      await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce());
      // An `undefined` resource type is left out of the message
      expect(JSON.parse(postMessage.mock.calls[0][0]).data.config.folder).toEqual({
        path: 'photos',
      });
    } finally {
      iframe.remove();
    }
  });

  test('can be hidden', async () => {
    const { container } = await render(CloudinaryPanel, { onSelect: vi.fn(), hidden: true });

    expect(container.children).toHaveLength(0);
  });
});
