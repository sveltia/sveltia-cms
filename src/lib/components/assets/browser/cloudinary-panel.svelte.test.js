import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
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

/** @type {HTMLIFrameElement} */
let widgetFrame;
/** @type {HTMLIFrameElement} */
let loginFrame;

/**
 * Deliver a message as if it came from the Cloudinary console.
 * @param {any} data Message data.
 * @param {object} [options] Options.
 * @param {string} [options.origin] Origin.
 * @param {Window | null} [options.source] Sender. The widget’s iframe by default.
 * @returns {void}
 */
const receiveMessage = (
  data,
  { origin = FRAME_ORIGIN, source = widgetFrame.contentWindow } = {},
) => {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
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
    widgetFrame = document.createElement('iframe');
    widgetFrame.id = 'cloudinary-iframe';
    loginFrame = document.createElement('iframe');
    document.body.append(widgetFrame, loginFrame);
  });

  afterEach(() => {
    widgetFrame.remove();
    loginFrame.remove();
  });

  test('asks to sign in first, then opens the library', async () => {
    // Stand in for the login tab
    vi.mocked(openNewTab).mockReturnValue(loginFrame.contentWindow);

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
    receiveMessage(JSON.stringify({ type: 'login', consoleDomain: 'console.cloudinary.com' }), {
      source: loginFrame.contentWindow,
    });
    expect(activated.current).toBe(true);
    expect(dialogOpen.current).toBe(true);

    dialogOpen.current = false;
    await page.getByRole('button', { name: 'Open Cloudinary' }).click();
    expect(dialogOpen.current).toBe(true);
  });

  test('sets up the widget even if its iframe is rendered after the panel', async () => {
    widgetFrame.remove();
    await render(CloudinaryPanel, { onSelect: vi.fn() });
    document.body.append(widgetFrame);

    const postMessage = vi.spyOn(/** @type {Window} */ (widgetFrame.contentWindow), 'postMessage');

    consoleLoaded.current = true;

    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('ML_WIDGET_SHOW'),
        FRAME_ORIGIN,
      ),
    );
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

    receiveMessage(JSON.stringify({ type: 'login', consoleDomain: 'x' }), {
      origin: 'https://evil.example',
    });
    receiveMessage('not json');
    receiveMessage(42);
    expect(activated.current).toBe(false);

    dialogOpen.current = true;
    receiveMessage({ type: 'ML_WIDGET_HIDE' }, { source: loginFrame.contentWindow });
    expect(dialogOpen.current).toBe(true);
  });

  test('stays open if no asset can be inserted', async () => {
    const onSelect = vi.fn();

    await render(CloudinaryPanel, { onSelect });
    dialogOpen.current = true;

    receiveMessage({ type: 'ML_WIDGET_INSERT_DATA', data: { assets: 'a' } });
    receiveMessage({ type: 'ML_WIDGET_INSERT_DATA' });
    expect(onSelect).not.toHaveBeenCalled();
    expect(dialogOpen.current).toBe(true);
  });

  test('configures the widget once the console is loaded', async () => {
    widgetFrame.dataset.mlId = 'ml-1';

    const postMessage = vi.spyOn(/** @type {Window} */ (widgetFrame.contentWindow), 'postMessage');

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
  });

  test('waits for the console to load before configuring the widget', async () => {
    const postMessage = vi.spyOn(/** @type {Window} */ (widgetFrame.contentWindow), 'postMessage');

    await render(CloudinaryPanel, { onSelect: vi.fn() });
    expect(postMessage).not.toHaveBeenCalled();

    consoleLoaded.current = true;
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce());
    // An `undefined` resource type is left out of the message
    expect(JSON.parse(postMessage.mock.calls[0][0]).data.config.folder).toEqual({
      path: 'photos',
    });
  });

  test('can be hidden', async () => {
    const { container } = await render(CloudinaryPanel, { onSelect: vi.fn(), hidden: true });

    expect(container.children).toHaveLength(0);
  });
});
