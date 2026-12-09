// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config/state';

import imagekitService, {
  closeWidget,
  FRAME_ORIGIN,
  getFrameURL,
  getLibraryOptions,
  getSelectedResources,
  getURLEndpoint,
  getWidgetSettings,
  isAssetURL,
  isEnabled,
  openWidget,
  parseMessage,
  sendSettings,
  WIDGET_VERSION,
  widgetFrame,
  widgetRequest,
} from './imagekit';

vi.mock('$lib/services/config/state', () => ({
  cmsConfig: { current: undefined },
}));

/**
 * @import { MediaField } from '$lib/types/public';
 */

const URL_ENDPOINT = 'https://ik.imagekit.io/demo';

/**
 * Set the site-level ImageKit options.
 * @param {any} options Options.
 */
const setOptions = (options) => {
  cmsConfig.current = /** @type {any} */ ({ media_libraries: { imagekit: options } });
};

describe('integrations/media-libraries/cloud/imagekit', () => {
  beforeEach(() => {
    setOptions({ url_endpoint: URL_ENDPOINT });
    widgetRequest.current = undefined;
    widgetFrame.current = undefined;
  });

  test('describes the service', () => {
    expect(imagekitService).toMatchObject({
      serviceType: 'cloud_storage',
      serviceId: 'imagekit',
      serviceLabel: 'ImageKit',
      serviceURL: 'https://imagekit.io/',
      showServiceLink: true,
      hotlinking: true,
      authType: 'widget',
      developerURL: 'https://imagekit.io/docs/',
      isEnabled,
      isAssetURL,
    });
    // The API can’t be reached from the browser, so files are only handled in the widget
    expect(imagekitService.list).toBeUndefined();
    expect(imagekitService.upload).toBeUndefined();
  });

  describe('getLibraryOptions', () => {
    test('reads the options from the site config by default', () => {
      expect(getLibraryOptions()).toEqual({ url_endpoint: URL_ENDPOINT });
    });

    test('reads the options from the given config', () => {
      const fieldConfig = /** @type {MediaField} */ ({
        name: 'image',
        widget: 'image',
        media_libraries: { imagekit: false },
      });

      expect(getLibraryOptions(fieldConfig)).toBe(false);
    });

    test('supports the legacy option', () => {
      cmsConfig.current = /** @type {any} */ ({
        media_library: { name: 'imagekit', url_endpoint: URL_ENDPOINT },
      });

      expect(getLibraryOptions()).toEqual({ name: 'imagekit', url_endpoint: URL_ENDPOINT });
    });
  });

  describe('getURLEndpoint', () => {
    test('returns the configured endpoint without a trailing slash', () => {
      expect(getURLEndpoint()).toBe(URL_ENDPOINT);
      setOptions({ url_endpoint: `${URL_ENDPOINT}//` });
      expect(getURLEndpoint()).toBe(URL_ENDPOINT);
      setOptions({ url_endpoint: 'https://images.example.com/' });
      expect(getURLEndpoint()).toBe('https://images.example.com');
    });

    test('takes a field-level endpoint over the site-level one', () => {
      const fieldConfig = /** @type {MediaField} */ ({
        name: 'image',
        widget: 'image',
        media_libraries: { imagekit: { url_endpoint: 'https://ik.imagekit.io/other' } },
      });

      expect(getURLEndpoint(fieldConfig)).toBe('https://ik.imagekit.io/other');
    });

    test('returns undefined unless a valid HTTPS URL without a query or hash is configured', () => {
      [
        undefined,
        123,
        '',
        'ik.imagekit.io/demo',
        'http://ik.imagekit.io/demo',
        // eslint-disable-next-line no-script-url
        'javascript:alert(1)',
        `${URL_ENDPOINT}?a=1`,
        `${URL_ENDPOINT}#a`,
      ].forEach((urlEndpoint) => {
        setOptions({ url_endpoint: urlEndpoint });
        expect(getURLEndpoint()).toBeUndefined();
      });

      setOptions(false);
      expect(getURLEndpoint()).toBeUndefined();
      cmsConfig.current = /** @type {any} */ ({});
      expect(getURLEndpoint()).toBeUndefined();
    });
  });

  test('isEnabled tells whether the endpoint is configured', () => {
    expect(isEnabled()).toBe(true);
    setOptions({});
    expect(isEnabled()).toBe(false);
  });

  test('isAssetURL tells whether a URL is under the endpoint', () => {
    expect(isAssetURL(`${URL_ENDPOINT}/blog/a.jpg`)).toBe(true);
    expect(isAssetURL(`${URL_ENDPOINT}-other/a.jpg`)).toBe(false);
    expect(isAssetURL('https://example.com/a.jpg')).toBe(false);
    setOptions({});
    expect(isAssetURL(`${URL_ENDPOINT}/blog/a.jpg`)).toBe(false);
  });

  describe('getWidgetSettings', () => {
    test('allows a single file and sets no initial view by default', () => {
      // A `fileType` view would be a search, where the widget offers no upload
      expect(getWidgetSettings()).toEqual({ multiple: false });
    });

    test('passes the config on, with the field’s options taking precedence', () => {
      setOptions({
        url_endpoint: URL_ENDPOINT,
        config: {
          initialView: { folderPath: '/blog' },
          toolbar: { showLogoutButton: false },
          multiple: false,
          maxFiles: 5,
        },
      });

      expect(getWidgetSettings({ multiple: true })).toEqual({
        initialView: { folderPath: '/blog' },
        toolbar: { showLogoutButton: false },
        multiple: true,
        maxFiles: 5,
      });

      const fieldConfig = /** @type {MediaField} */ ({
        name: 'images',
        widget: 'image',
        max: 3,
        media_libraries: { imagekit: { config: { loginViaSSO: true } } },
      });

      expect(getWidgetSettings({ fieldConfig, multiple: true })).toEqual({
        initialView: { folderPath: '/blog' },
        toolbar: { showLogoutButton: false },
        loginViaSSO: true,
        multiple: true,
        maxFiles: 3,
      });

      // `maxFiles` only applies to multiple selection
      expect(getWidgetSettings({ fieldConfig })).toEqual({
        initialView: { folderPath: '/blog' },
        toolbar: { showLogoutButton: false },
        loginViaSSO: true,
        multiple: false,
      });
    });

    test('allows 20 files by default', () => {
      expect(getWidgetSettings({ multiple: true })).toEqual({ multiple: true, maxFiles: 20 });
    });

    test('ignores a config that’s not an object', () => {
      setOptions({ url_endpoint: URL_ENDPOINT, config: 'x' });
      expect(getWidgetSettings()).toEqual({ multiple: false });
      setOptions(false);
      expect(getWidgetSettings()).toEqual({ multiple: false });
    });
  });

  describe('getFrameURL', () => {
    /**
     * Get the query parameters of the URL.
     * @param {Record<string, any>} settings Settings.
     * @returns {Record<string, string>} Parameters.
     */
    const getParams = (settings) => {
      const url = new URL(getFrameURL(settings));

      expect(url.origin + url.pathname).toBe(`${FRAME_ORIGIN}/media-library-widget`);

      return Object.fromEntries(url.searchParams);
    };

    const baseParams = {
      redirectTo: 'media-library-widget',
      isMediaLibraryWidget: 'true',
      widgetHost: window.location.href,
    };

    test('identifies the host page', () => {
      expect(getParams({ multiple: false })).toEqual(baseParams);
    });

    test('adds the settings that go in the URL', () => {
      expect(
        getParams({
          initialView: { folderPath: '/写真' },
          queryParams: { a: 1, b: true },
          loginViaSSO: true,
          widgetImagekitId: 'demo',
        }),
      ).toEqual({
        ...baseParams,
        mlWidgetInitialView: btoa(
          String.fromCharCode(...new TextEncoder().encode('{"folderPath":"/写真"}')),
        ),
        a: '1',
        b: 'true',
        loginViaSSO: 'true',
        widgetImagekitId: 'demo',
      });
    });

    test('leaves out an unknown initial view and settings in the wrong form', () => {
      expect(
        getParams({ initialView: { foo: 'bar' }, queryParams: 'x', loginViaSSO: false }),
      ).toEqual(baseParams);
      expect(getParams({ initialView: 'images' })).toEqual(baseParams);
    });
  });

  test('sendSettings posts the settings to the widget', () => {
    const postMessage = vi.fn();
    const frameWindow = /** @type {Window} */ (/** @type {unknown} */ ({ postMessage }));

    sendSettings(frameWindow, { multiple: true });
    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({ mlSettings: { multiple: true }, version: WIDGET_VERSION }),
      FRAME_ORIGIN,
    );
    // Nothing happens without a window
    sendSettings(null, { multiple: true });
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  describe('parseMessage', () => {
    const frameWindow = /** @type {Window} */ (/** @type {unknown} */ ({}));

    /**
     * Create a message event.
     * @param {Partial<MessageEvent>} init Event properties.
     * @returns {MessageEvent} Event.
     */
    const createEvent = (init) =>
      /** @type {MessageEvent} */ ({ origin: FRAME_ORIGIN, source: frameWindow, ...init });

    test('returns the data of a message from the widget', () => {
      const data = { eventType: 'INSERT', data: [] };

      expect(parseMessage(createEvent({ data }), frameWindow)).toBe(data);
    });

    test('ignores a message from elsewhere or in an unknown format', () => {
      const data = { eventType: 'INSERT', data: [] };

      expect(
        parseMessage(createEvent({ data, origin: 'https://evil.example' }), frameWindow),
      ).toBeUndefined();
      expect(parseMessage(createEvent({ data, source: window }), frameWindow)).toBeUndefined();
      expect(parseMessage(createEvent({ data }), undefined)).toBeUndefined();
      expect(parseMessage(createEvent({ data: 'INSERT' }), frameWindow)).toBeUndefined();
      expect(parseMessage(createEvent({ data: { eventType: 1 } }), frameWindow)).toBeUndefined();
    });
  });

  test('getSelectedResources returns the HTTPS URLs of the inserted files', () => {
    expect(
      getSelectedResources([
        { url: `${URL_ENDPOINT}/a.jpg`, name: 'a.jpg' },
        { url: 'http://ik.imagekit.io/demo/b.jpg' },
        // eslint-disable-next-line no-script-url
        { url: 'javascript:alert(1)' },
        { url: 'not a url' },
        { url: 1 },
        null,
        { url: 'https://images.example.com/c.jpg' },
      ]),
    ).toEqual([{ url: `${URL_ENDPOINT}/a.jpg` }, { url: 'https://images.example.com/c.jpg' }]);
    expect(getSelectedResources(undefined)).toEqual([]);
  });

  test('openWidget and closeWidget set the request', () => {
    const request = { settings: { multiple: false }, onSelect: vi.fn() };

    openWidget(request);
    expect(widgetRequest.current).toBe(request);
    expect(widgetFrame.current).toEqual({
      url: getFrameURL({ multiple: false }),
      settings: { multiple: false },
      json: '{"multiple":false}',
    });

    const frame = widgetFrame.current;

    closeWidget();
    expect(widgetRequest.current).toBeUndefined();
    // The frame is kept while the widget is closed
    expect(widgetFrame.current).toBe(frame);

    // The same settings keep the frame, and others replace it
    openWidget({ settings: { multiple: false }, onSelect: vi.fn() });
    expect(widgetFrame.current).toBe(frame);
    openWidget({ settings: { multiple: true }, onSelect: vi.fn() });
    expect(widgetFrame.current).not.toBe(frame);
    expect(widgetFrame.current?.settings).toEqual({ multiple: true });
  });
});
