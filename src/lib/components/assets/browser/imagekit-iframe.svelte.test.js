import { beforeEach, describe, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import {
  FRAME_ORIGIN,
  openWidget,
  sendSettings,
  widgetFrame,
  widgetRequest,
} from '$lib/services/integrations/media-libraries/cloud/imagekit';

import ImagekitIframe from './imagekit-iframe.svelte';

vi.mock('$lib/services/integrations/media-libraries/cloud/imagekit', async (importOriginal) => ({
  ...(await importOriginal()),
  sendSettings: vi.fn(),
}));

/**
 * Get the iframe.
 * @returns {HTMLIFrameElement | null} Iframe.
 */
const getIframe = () => document.querySelector('iframe#imagekit-iframe');

/**
 * Deliver a message as if it came from the widget.
 * @param {any} data Message data.
 * @param {object} [init] Event properties.
 * @param {string} [init.origin] Origin.
 * @param {Window | null} [init.source] Source window. Default: the iframe’s.
 */
const receiveMessage = (
  data,
  { origin = FRAME_ORIGIN, source = getIframe()?.contentWindow } = {},
) => {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
};

describe('ImagekitIframe', () => {
  beforeEach(() => {
    widgetRequest.current = undefined;
    widgetFrame.current = undefined;
  });

  test('loads the widget the first time it’s opened, and keeps it', async () => {
    await render(ImagekitIframe);
    expect(getIframe()).toBeNull();

    const onSelect = vi.fn();

    // A message before the widget is loaded is ignored
    receiveMessage({ eventType: 'CLOSE_MEDIA_LIBRARY_WIDGET' }, { source: window });

    openWidget({ settings: { multiple: false, initialView: { folderPath: '/blog' } }, onSelect });
    await expect.poll(getIframe).not.toBeNull();

    const iframe = /** @type {HTMLIFrameElement} */ (getIframe());
    const url = new URL(iframe.src);

    expect(iframe.title).toBe('ImageKit media library');
    expect(url.origin + url.pathname).toBe(`${FRAME_ORIGIN}/media-library-widget`);
    expect(url.searchParams.get('mlWidgetInitialView')).toBe(
      btoa(JSON.stringify({ folderPath: '/blog' })),
    );
    expect(iframe.sandbox.contains('allow-top-navigation')).toBe(false);
    await expect.poll(() => iframe.closest('dialog')?.open).toBe(true);

    // The settings are sent each time a page loads in the frame
    iframe.dispatchEvent(new Event('load'));
    expect(sendSettings).toHaveBeenLastCalledWith(iframe.contentWindow, {
      multiple: false,
      initialView: { folderPath: '/blog' },
    });

    // The widget closes itself
    receiveMessage({ eventType: 'CLOSE_MEDIA_LIBRARY_WIDGET' });
    expect(widgetRequest.current).toBeUndefined();
    await expect.poll(() => iframe.closest('dialog')?.open).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();

    // A page loading in the closed widget still gets the settings it was opened with
    iframe.dispatchEvent(new Event('load'));
    expect(sendSettings).toHaveBeenLastCalledWith(iframe.contentWindow, {
      multiple: false,
      initialView: { folderPath: '/blog' },
    });

    // Opened again with the same settings, the frame isn’t loaded again
    openWidget({ settings: { multiple: false, initialView: { folderPath: '/blog' } }, onSelect });
    await expect.poll(() => iframe.closest('dialog')?.open).toBe(true);
    expect(getIframe()).toBe(iframe);
    expect(iframe.src).toBe(url.href);

    // Dismissing the modal closes the widget
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => widgetRequest.current).toBeUndefined();

    // Other settings load it again
    openWidget({ settings: { multiple: true, maxFiles: 3 }, onSelect });
    await expect.poll(() => getIframe()?.src).not.toBe(url.href);
    expect(
      new URL(/** @type {string} */ (getIframe()?.src)).searchParams.has('mlWidgetInitialView'),
    ).toBe(false);
  });

  test('passes the inserted files on, and closes', async () => {
    await render(ImagekitIframe);

    const onSelect = vi.fn();

    openWidget({ settings: { multiple: true }, onSelect });
    await expect.poll(getIframe).not.toBeNull();

    // Messages from elsewhere, or of another type, are ignored
    receiveMessage({ eventType: 'INSERT', data: [] }, { origin: 'https://evil.example' });
    receiveMessage({ eventType: 'INSERT', data: [] }, { source: window });
    receiveMessage({ eventType: 'OTHER' });
    // So are files without a usable URL, and the widget stays open
    receiveMessage({ eventType: 'INSERT', data: [{ url: 'http://ik.imagekit.io/demo/a.jpg' }] });
    expect(onSelect).not.toHaveBeenCalled();
    expect(widgetRequest.current).toBeDefined();

    receiveMessage({
      eventType: 'INSERT',
      data: [
        { url: 'https://ik.imagekit.io/demo/a.jpg', name: 'a.jpg' },
        { url: 'https://ik.imagekit.io/demo/b.jpg', name: 'b.jpg' },
      ],
    });
    expect(onSelect).toHaveBeenCalledWith([
      { url: 'https://ik.imagekit.io/demo/a.jpg' },
      { url: 'https://ik.imagekit.io/demo/b.jpg' },
    ]);
    expect(widgetRequest.current).toBeUndefined();

    // A message arriving while the widget is closed is harmless
    receiveMessage({ eventType: 'INSERT', data: [{ url: 'https://ik.imagekit.io/demo/c.jpg' }] });
    expect(onSelect).toHaveBeenCalledOnce();
  });
});
