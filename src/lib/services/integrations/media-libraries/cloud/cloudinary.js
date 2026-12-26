import { isObject } from '@sveltia/utils/object';

import { cmsConfig } from '$lib/services/config/state';
import {
  findLibraryOptions,
  resolveLibraryOptions,
} from '$lib/services/integrations/media-libraries/options';
import { createRawState } from '$lib/services/utils/state.svelte';
import { isHttpsURL } from '$lib/services/utils/url';

/**
 * @import {
 * MediaLibraryAssetKind,
 * MediaLibraryService,
 * SelectedResource,
 * } from '$lib/types/private';
 * @import { CloudinaryMediaLibrary, CmsConfig, MediaField } from '$lib/types/public';
 */

/**
 * Whether the Cloudinary Media Library integration is activated.
 */
export const activated = createRawState(false);

/**
 * Whether the Cloudinary Media Library console is loaded.
 */
export const consoleLoaded = createRawState(false);

/**
 * Whether the Cloudinary Media Library dialog is open.
 */
export const dialogOpen = createRawState(false);

/**
 * Cloudinary Media Library console URL. Used for the popup and iframe src.
 */
export const CONSOLE_BASE_URL = 'https://console.cloudinary.com/console/media_library';

/**
 * Cloudinary Media Library iframe origin.
 */
export const FRAME_ORIGIN = new URL(CONSOLE_BASE_URL).origin;

/**
 * Cloudinary Media Library iframe’s `src` search parameters.
 */
export const FRAME_SRC_PARAMS = [
  'cloud_name',
  'api_key',
  'username',
  'timestamp',
  'signature',
  'integration',
  'use_saml',
  'saml_iframe_support',
];

/**
 * Cloudinary Media Library configuration properties.
 */
export const CONFIG_PROPS = [
  'integration',
  'inline_container',
  'z_index',
  'multiple',
  'max_files',
  'default_transformations',
  'insert_caption',
  'remove_header',
  'folder',
  'search',
  'collection',
  'asset',
  'transformation',
  'sandboxNotAllowedAttributes',
  'theme',
];

/**
 * Get Cloudinary library options from site config.
 * @param {CmsConfig | MediaField} [config] CMS configuration or field configuration.
 * @returns {CloudinaryMediaLibrary | false | undefined} Configuration object, or `false` if
 * explicitly disabled.
 */
export const getLibraryOptions = (config = cmsConfig.current) =>
  findLibraryOptions('cloudinary', config);

/**
 * @type {Map<string, CloudinaryMediaLibrary>}
 */
export const optionCacheMap = new Map();

/**
 * Get merged Cloudinary library options from site and field config.
 * Field config options override site config options.
 * @param {MediaField} [fieldConfig] Field configuration.
 * @returns {CloudinaryMediaLibrary} Merged configuration object.
 */
export const getMergedLibraryOptions = (fieldConfig) => {
  const cacheKey = fieldConfig ? JSON.stringify(fieldConfig) : 'global';
  const cache = optionCacheMap.get(cacheKey);

  if (cache) {
    return cache;
  }

  const resolved = /** @type {CloudinaryMediaLibrary} */ (
    resolveLibraryOptions('cloudinary', fieldConfig) || {}
  );

  const options = { ...resolved, config: { ...resolved.config } };

  optionCacheMap.set(cacheKey, options);

  return options;
};

/**
 * Get Cloudinary configuration from the site config, with the given field config merged.
 * @param {MediaField} [fieldConfig] Field configuration.
 * @returns {{ cloudName?: string; apiKey?: string }} Cloudinary configuration.
 */
export const getCloudConfig = (fieldConfig) => {
  const options = resolveLibraryOptions('cloudinary', fieldConfig);
  const { cloud_name: cloudName, api_key: apiKey } = (options ? options.config : undefined) ?? {};

  return { cloudName, apiKey };
};

/**
 * Check if Cloudinary integration is enabled.
 * @param {MediaField} [fieldConfig] Field configuration.
 * @returns {boolean} True if enabled, false otherwise.
 */
export const isEnabled = (fieldConfig) => {
  const { cloudName, apiKey } = getCloudConfig(fieldConfig);

  return !!(cloudName && apiKey);
};

/**
 * Whether the given URL points to a file in the configured Cloudinary product environment.
 * @param {string} url URL.
 * @returns {boolean} Result.
 */
export const isAssetURL = (url) => {
  const { cloudName } = getCloudConfig();

  return !!cloudName && url.startsWith(`https://res.cloudinary.com/${cloudName}/`);
};

/**
 * Get the configuration to send to the Cloudinary Media Library widget for a field: the supported
 * `config` options, with the `multiple` and `max_files` options taken from the field.
 * @param {object} [args] Arguments.
 * @param {MediaField} [args.fieldConfig] Field configuration.
 * @param {MediaLibraryAssetKind} [args.kind] Asset kind.
 * @param {boolean} [args.multiple] Whether to allow selecting multiple files.
 * @returns {Record<string, any>} Widget configuration.
 * @see https://cloudinary.com/documentation/media_library_widget#options
 */
export const getWidgetConfig = ({ fieldConfig, kind, multiple = false } = {}) => {
  // The merged options always have the `config` object
  const { config } = /** @type {{ config: Record<string, any> }} */ (
    getMergedLibraryOptions(fieldConfig)
  );

  const { folder } = config;

  return {
    ...Object.fromEntries(Object.entries(config).filter(([key]) => CONFIG_PROPS.includes(key))),
    multiple,
    max_files: fieldConfig?.max ?? config.max_files ?? 20,
    folder: {
      path: folder?.path ?? '',
      // The resource type filters the view. The configured one wins; otherwise an Image field shows
      // images only, while a File field shows every type, as a PDF file is an image and a video
      // file a video on Cloudinary. An `undefined` type is left out of the message
      resource_type: folder?.resource_type ?? kind,
    },
  };
};

/**
 * @typedef {object} CloudinaryAsset
 * @property {string} public_id Public ID, including the folder.
 * @property {string} [format] File format, which a raw file doesn’t have.
 * @property {string} secure_url HTTPS URL.
 * @property {{ secure_url: string }[]} [derived] Transformed versions of the asset.
 */

/**
 * Get the files to insert from the assets picked in the Cloudinary Media Library widget, as the
 * `output_filename_only` and `use_transformations` options say.
 * @param {any} assets The `assets` of an `ML_WIDGET_INSERT_DATA` message: a list of
 * {@link CloudinaryAsset} objects.
 * @param {MediaField} [fieldConfig] Field configuration.
 * @returns {SelectedResource[]} Files to insert. Assets without a valid HTTPS URL (or, with
 * `output_filename_only`, without a valid public ID) are left out.
 */
export const getSelectedResources = (assets, fieldConfig) => {
  const {
    output_filename_only: outputFilenameOnly = false,
    use_transformations: useTransformations = true,
  } = getMergedLibraryOptions(fieldConfig);

  return (Array.isArray(assets) ? assets : []).filter(isObject).flatMap((asset) => {
    const {
      secure_url: url,
      public_id: publicId,
      format,
      derived,
    } = /** @type {CloudinaryAsset} */ (asset);

    if (outputFilenameOnly) {
      if (typeof publicId !== 'string' || !publicId || typeof (format ?? '') !== 'string') {
        return [];
      }

      // Like Decap CMS, output the public ID, which includes the folder, with the format as the
      // extension. A raw file has no format, as its public ID ends with the extension already
      return [{ url: format ? `${publicId}.${format}` : publicId }];
    }

    const selectedURL = useTransformations ? (derived?.[0]?.secure_url ?? url) : url;

    return isHttpsURL(selectedURL) ? [{ url: selectedURL }] : [];
  });
};

/**
 * Whether a message was sent by a window expected to send it. A message that inserts files or hides
 * the widget has to come from the widget’s iframe. The `login` message comes from the tab opened to
 * sign in, which can’t be told apart reliably, e.g. once the CMS has been reloaded, so the origin
 * {@link parseMessage} checks is all that’s asked of it: the message only marks the library as
 * activated and opens the widget.
 * @param {MessageEvent} event The message event, whose origin is checked by {@link parseMessage}.
 * @param {string} type Message type.
 * @param {Window | null | undefined} frameWindow Window of the widget’s iframe.
 * @returns {boolean} Result.
 */
export const isExpectedSource = ({ source }, type, frameWindow) =>
  type === 'login' || (!!frameWindow && source === frameWindow);

/**
 * Parse a message from the Cloudinary Media Library console, which sends a JSON string.
 * @param {MessageEvent} event The message event.
 * @returns {Record<string, any> | undefined} Message data, or `undefined` if the message comes
 * from elsewhere or is in an unknown format.
 */
export const parseMessage = ({ origin, data }) => {
  if (origin !== FRAME_ORIGIN) {
    return undefined;
  }

  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return undefined;
    }
  }

  return isObject(data) ? data : undefined;
};

/**
 * Cloudinary media library service integration. Cloudinary has a CORS restriction that prevents
 * direct API access from the browser, so the service has no `list`, `search` or `upload` method:
 * the Cloudinary Media Library widget is used for authentication and file selection/uploading
 * instead.
 * @type {MediaLibraryService}
 */
export default {
  serviceType: 'cloud_storage',
  serviceId: 'cloudinary',
  serviceLabel: 'Cloudinary',
  serviceURL: 'https://cloudinary.com/',
  showServiceLink: true,
  hotlinking: true,
  authType: 'widget',
  developerURL: 'https://cloudinary.com/documentation/',
  apiKeyURL: 'https://console.cloudinary.com/settings/api-keys',
  apiKeyPattern: /^[A-Za-z0-9_-]{15,}$/,
  isEnabled,
  isAssetURL,
};
