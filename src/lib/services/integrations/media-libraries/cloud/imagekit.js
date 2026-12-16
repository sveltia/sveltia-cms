import { isObject } from '@sveltia/utils/object';

import { cmsConfig } from '$lib/services/config/state';
import {
  findLibraryOptions,
  resolveLibraryOptions,
} from '$lib/services/integrations/media-libraries/options';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { MediaLibraryService, SelectedResource } from '$lib/types/private';
 * @import { CmsConfig, ImageKitMediaLibrary, MediaField } from '$lib/types/public';
 */

/**
 * @typedef {object} ImageKitWidgetRequest
 * @property {Record<string, any>} settings Settings sent to the widget, its `mlSettings`.
 * @property {(resources: SelectedResource[]) => void} onSelect Function called with the files the
 * user inserts.
 */

/**
 * Origin of the ImageKit Media Library widget, which is embedded in an iframe.
 * @see https://github.com/imagekit-developer/embeddable-media-library
 */
export const FRAME_ORIGIN = 'https://eml.imagekit.io';

/**
 * Version of the official widget script whose behavior the integration follows. It’s sent to the
 * widget along with the settings, as the widget adapts its toolbar to it.
 */
export const WIDGET_VERSION = '2.5.0';

/**
 * Widget settings that tell the widget what to show first. Only one of them can be given.
 */
const INITIAL_VIEW_KEYS = ['searchQuery', 'folderPath', 'fileId', 'collection', 'fileType'];

/**
 * The widget currently requested by a media library panel, or `undefined` if the widget is closed.
 * @type {{ current: ImageKitWidgetRequest | undefined }}
 */
export const widgetRequest = createRawState(undefined);

/**
 * The widget’s iframe: the URL it loads, and the settings it was loaded with, which are sent to it
 * each time a page loads in it, even when the widget has been closed in the meantime. Set the first
 * time the widget is opened, and kept while it’s closed, so the iframe stays. A new object means
 * the iframe has to load again.
 * @type {{ current: { url: string, settings: Record<string, any>, json: string } | undefined }}
 */
export const widgetFrame = createRawState(undefined);

/**
 * Get ImageKit library options from site config.
 * @param {CmsConfig | MediaField} [config] CMS configuration or field configuration.
 * @returns {ImageKitMediaLibrary | false | undefined} Configuration object, or `false` if
 * explicitly disabled.
 */
export const getLibraryOptions = (config = cmsConfig.current) =>
  findLibraryOptions('imagekit', config);

/**
 * Get the URL endpoint of the ImageKit account, without a trailing slash.
 * @param {MediaField} [fieldConfig] Field configuration.
 * @returns {string | undefined} URL endpoint, or `undefined` if it’s not configured or not a valid
 * HTTPS URL.
 */
export const getURLEndpoint = (fieldConfig) => {
  const options = resolveLibraryOptions('imagekit', fieldConfig);
  const urlEndpoint = options ? options.url_endpoint : undefined;

  if (typeof urlEndpoint !== 'string' || !URL.canParse(urlEndpoint)) {
    return undefined;
  }

  const { protocol, search, hash } = new URL(urlEndpoint);

  if (protocol !== 'https:' || search || hash) {
    return undefined;
  }

  return urlEndpoint.replace(/\/+$/, '');
};

/**
 * Check if ImageKit integration is enabled.
 * @param {MediaField} [fieldConfig] Field configuration.
 * @returns {boolean} True if enabled, false otherwise.
 */
export const isEnabled = (fieldConfig) => !!getURLEndpoint(fieldConfig);

/**
 * Whether the given URL points to a file under the configured URL endpoint.
 * @param {string} url URL.
 * @returns {boolean} Result.
 */
export const isAssetURL = (url) => {
  const urlEndpoint = getURLEndpoint();

  return !!urlEndpoint && url.startsWith(`${urlEndpoint}/`);
};

/**
 * Get the settings to send to the widget for a field: the `config` options, with the `multiple` and
 * `maxFiles` options taken from the field. There’s no default `initialView` for an Image field: a
 * `fileType` view is a search, where the widget offers no way to upload a file.
 * @param {object} args Arguments.
 * @param {MediaField} [args.fieldConfig] Field configuration.
 * @param {boolean} [args.multiple] Whether to allow selecting multiple files.
 * @returns {Record<string, any>} Settings.
 * @see https://github.com/imagekit-developer/embeddable-media-library#usage
 */
export const getWidgetSettings = ({ fieldConfig, multiple = false } = {}) => {
  const options = resolveLibraryOptions('imagekit', fieldConfig);
  const config = options && isObject(options.config) ? options.config : {};
  /** @type {Record<string, any>} */
  const settings = { ...config, multiple };

  if (multiple) {
    settings.maxFiles = fieldConfig?.max ?? config.maxFiles ?? 20;
  } else {
    delete settings.maxFiles;
  }

  return settings;
};

/**
 * Encode a string in Base64, as UTF-8, so a folder path or search query in any script can be given,
 * unlike with `btoa()` alone, which throws on a character outside Latin-1.
 * @param {string} str String.
 * @returns {string} Base64 string.
 */
const encodeBase64 = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str)));

/**
 * Get the URL of the widget to load in the iframe, with the settings that go in the query string.
 * @param {Record<string, any>} settings Widget settings.
 * @returns {string} URL.
 */
export const getFrameURL = (settings) => {
  const { initialView, queryParams, loginViaSSO, widgetImagekitId } = settings;

  const params = new URLSearchParams({
    redirectTo: 'media-library-widget',
    isMediaLibraryWidget: 'true',
    widgetHost: window.location.href,
  });

  if (isObject(initialView)) {
    const key = Object.keys(initialView)[0];

    if (INITIAL_VIEW_KEYS.includes(key)) {
      params.append('mlWidgetInitialView', encodeBase64(JSON.stringify(initialView)));
    }
  }

  if (isObject(queryParams)) {
    Object.entries(queryParams).forEach(([key, value]) => {
      params.append(key, String(value));
    });
  }

  if (loginViaSSO) {
    params.append('loginViaSSO', 'true');
  }

  if (widgetImagekitId) {
    params.append('widgetImagekitId', String(widgetImagekitId));
  }

  return `${FRAME_ORIGIN}/media-library-widget?${params}`;
};

/**
 * Send the settings to the widget. Like the official script, they should be sent each time a page
 * loads in the iframe, including after the user has signed in.
 * @param {Window | null | undefined} frameWindow Window of the widget’s iframe.
 * @param {Record<string, any> | undefined} settings Widget settings.
 */
export const sendSettings = (frameWindow, settings) => {
  frameWindow?.postMessage(
    JSON.stringify({ mlSettings: settings, version: WIDGET_VERSION }),
    FRAME_ORIGIN,
  );
};

/**
 * Parse a message from the widget.
 * @param {MessageEvent} event The message event.
 * @param {Window | null | undefined} frameWindow Window of the widget’s iframe.
 * @returns {Record<string, any> | undefined} Message data, or `undefined` if the message comes from
 * elsewhere or is in an unknown format.
 */
export const parseMessage = ({ origin, source, data }, frameWindow) => {
  if (origin !== FRAME_ORIGIN || !frameWindow || source !== frameWindow) {
    return undefined;
  }

  return isObject(data) && typeof data.eventType === 'string' ? data : undefined;
};

/**
 * Get the resources to insert from the files inserted in the widget.
 * @param {any} files The `data` of an `INSERT` message: a list of ImageKit file objects.
 * @returns {SelectedResource[]} Resources. Files without a valid HTTPS URL are left out.
 */
export const getSelectedResources = (files) =>
  (Array.isArray(files) ? files : [])
    .map((file) => (isObject(file) ? file.url : undefined))
    .filter((url) => typeof url === 'string' && URL.canParse(url) && url.startsWith('https://'))
    .map((url) => ({ url }));

/**
 * Open the widget, which the ImageKit iframe component shows in a modal dialog. The widget is
 * loaded again if the settings differ from the last ones, as some of them go in the URL.
 * @param {ImageKitWidgetRequest} request Request.
 */
export const openWidget = (request) => {
  const { settings } = request;
  const json = JSON.stringify(settings);

  // The settings other than those in the URL are only applied when the widget loads
  if (json !== widgetFrame.current?.json) {
    widgetFrame.current = { url: getFrameURL(settings), settings, json };
  }

  widgetRequest.current = request;
};

/**
 * Close the widget.
 */
export const closeWidget = () => {
  widgetRequest.current = undefined;
};

/**
 * ImageKit media library service integration. The ImageKit API doesn’t allow access from the
 * browser, as it sends no CORS headers, so the service has no `list`, `search` or `upload` method:
 * the ImageKit Media Library widget is used for authentication and file selection/uploading
 * instead.
 * @type {MediaLibraryService}
 */
export default {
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
};
