import { isObject } from '@sveltia/utils/object';

import {
  ASSET_COLLECTION_FOLDER_KEY_PREFIX,
  STANDARD_FOLDER_KEYS,
} from '$lib/services/assets/folder-keys';
import { getTemplateTags, hasTemplateTags } from '$lib/services/common/template/tags';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { RASTER_IMAGE_FORMATS, VECTOR_IMAGE_FORMATS } from '$lib/services/utils/media/image';
import { isSecureURL } from '$lib/services/utils/networking';
import { hasHttpScheme } from '$lib/services/utils/url';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 */

/**
 * Keys accepted by the `transformations` option. `raster_image` matches any supported raster image
 * format, while the other keys match a specific source format.
 * @type {string[]}
 */
const TRANSFORMATION_KEYS = ['raster_image', ...RASTER_IMAGE_FORMATS, ...VECTOR_IMAGE_FORMATS];

/**
 * Parse and validate raster image transformation options.
 * @param {object} args Arguments.
 * @param {string} args.key Transformation key, such as `raster_image` or `jpeg`.
 * @param {Record<string, any>} args.options Transformation options.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const parseRasterImageTransformation = ({ key, options, context, collectors }) => {
  const { quality } = options;
  const args = { values: { key }, context, collectors };

  if (quality !== undefined && !(Number.isSafeInteger(quality) && quality >= 0 && quality <= 100)) {
    addMessage({ ...args, strKey: 'invalid_transformation_quality' });
  }

  ['width', 'height'].forEach((prop) => {
    const value = options[prop];

    if (value !== undefined && !(Number.isSafeInteger(value) && value > 0)) {
      addMessage({ ...args, strKey: 'invalid_transformation_size', values: { key, prop } });
    }
  });
};

/**
 * Parse and validate the `transformations` option of the default media library. The options are
 * applied to files being uploaded, so any problem must be reported here rather than silently
 * ignored at upload time. Option types are checked against the JSON schema; what’s left is the
 * numeric ranges and the set of accepted keys, neither of which the schema can express.
 * @param {object} args Arguments.
 * @param {any} args.transformations File transformation option map.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const parseTransformations = ({ transformations, context, collectors }) => {
  if (!isObject(transformations)) {
    return;
  }

  Object.entries(transformations).forEach(([key, options]) => {
    // Unknown keys are silently ignored at upload time, and the schema allows them because unknown
    // options are tolerated everywhere else
    if (!TRANSFORMATION_KEYS.includes(key)) {
      addMessage({ strKey: 'invalid_transformation_key', values: { key }, context, collectors });

      return;
    }

    // Vector images only take an `optimize` flag, whose type the schema checks
    if (!isObject(options) || /** @type {string[]} */ (VECTOR_IMAGE_FORMATS).includes(key)) {
      return;
    }

    parseRasterImageTransformation({
      key,
      options: /** @type {Record<string, any>} */ (options),
      context,
      collectors,
    });
  });
};

/**
 * Parse and validate the `folders` option of the default media library. Its type is checked against
 * the JSON schema; what’s left is the folder names, which depend on the asset collections, and an
 * empty list, which offers no repository folder at all. The published schema checks the names too,
 * for editors, but the bundled one leaves them to this function, which tells the user which names
 * are accepted, and whether the asset collection exists, in one message.
 * @param {object} args Arguments.
 * @param {any} args.folders List of repository folders offered.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const parseFolders = ({ folders, context, collectors }) => {
  if (!Array.isArray(folders)) {
    return;
  }

  if (!folders.length) {
    addMessage({ type: 'warning', strKey: 'empty_library_folders', context, collectors });

    return;
  }

  const { asset_collections: assetCollections } = context.cmsConfig ?? {};

  const assetCollectionKeys = Array.isArray(assetCollections)
    ? assetCollections.map(({ name }) => `${ASSET_COLLECTION_FOLDER_KEY_PREFIX}${name}`)
    : [];

  folders.forEach((key) => {
    if (
      typeof key === 'string' &&
      !(/** @type {string[]} */ (STANDARD_FOLDER_KEYS).includes(key)) &&
      !assetCollectionKeys.includes(key)
    ) {
      addMessage({
        type: 'warning',
        strKey: 'invalid_library_folder',
        values: { key },
        context,
        collectors,
      });
    }
  });
};

/**
 * Check if a thumbnail URL template is an absolute path, which is resolved against the live site,
 * or a URL that’s requested over HTTPS, or HTTP on the local computer. A protocol-relative URL like
 * `//example.com` isn’t a path.
 * @param {string} url URL template.
 * @returns {boolean} Result.
 */
const isThumbnailURL = (url) =>
  /^\/(?![/\\])/.test(url) || (hasHttpScheme(url) && URL.canParse(url) && isSecureURL(url));

/**
 * Parse and validate the `thumbnail` option of the default media library, which is only supported
 * at the site level. Its type is checked against the JSON schema.
 * @param {object} args Arguments.
 * @param {any} args.thumbnail Thumbnail URL template.
 * @param {boolean} args.siteLevel Whether the option is set where it has an effect.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const parseThumbnail = ({ thumbnail, siteLevel, context, collectors }) => {
  if (thumbnail === undefined) {
    return;
  }

  if (!siteLevel) {
    addMessage({ type: 'warning', strKey: 'ignored_asset_thumbnail', context, collectors });

    return;
  }

  // A blank value is the same as none
  const template = typeof thumbnail === 'string' ? thumbnail.trim() : '';

  if (!template) {
    return;
  }

  const tags = getTemplateTags(template);

  // Only `{{sha}}` without a transformation can be filled in
  if (!tags.length || tags.some(({ content }) => content.trim() !== 'sha')) {
    addMessage({ strKey: 'invalid_asset_thumbnail_template', context, collectors });
  }

  if (!isThumbnailURL(template)) {
    addMessage({ strKey: 'invalid_asset_thumbnail_url', context, collectors });
  }
};

/**
 * Parse and validate the default media library options defined in the given site or field
 * configuration. Options for the other libraries are passed to their own SDK or API client, so they
 * are not validated here.
 * @param {object} args Arguments.
 * @param {Record<string, any>} args.config Site or field configuration.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const parseMediaLibraries = ({ config, context, collectors }) => {
  const { media_library: mediaLibrary, media_libraries: mediaLibraries } = config;
  const isSiteConfig = config === context.cmsConfig;
  /**
   * Configurations of the default library. `shared` marks the `all` options, which also apply to
   * the files uploaded to cloud storage services.
   * @type {{ libraryConfig: any, shared: boolean }[]}
   */
  const configs = [];

  if (isObject(mediaLibraries)) {
    // The `all` options are shared defaults for the default library
    configs.push({ libraryConfig: mediaLibraries.all, shared: true });

    if (isObject(mediaLibraries.default)) {
      configs.push({ libraryConfig: mediaLibraries.default.config, shared: false });
    }
  }

  // The legacy `media_library` option supports one library only, defaulting to the internal one
  if (isObject(mediaLibrary) && (mediaLibrary.name ?? 'default') === 'default') {
    configs.push({ libraryConfig: mediaLibrary.config, shared: false });
  }

  configs.forEach(({ libraryConfig, shared }) => {
    if (!isObject(libraryConfig)) {
      return;
    }

    parseTransformations({ transformations: libraryConfig.transformations, context, collectors });

    parseThumbnail({
      thumbnail: libraryConfig.thumbnail,
      siteLevel: isSiteConfig && !shared,
      context,
      collectors,
    });

    // Repository folders mean nothing to a cloud storage service
    if (!shared) {
      parseFolders({ folders: libraryConfig.folders, context, collectors });
    }
  });

  // There’s no entry to fill the tags with at the site level, unlike in a field
  if (isSiteConfig) {
    [mediaLibrary, ...(isObject(mediaLibraries) ? Object.values(mediaLibraries) : [])].forEach(
      (options) => {
        if (typeof options?.prefix === 'string' && hasTemplateTags(options.prefix)) {
          addMessage({
            type: 'warning',
            strKey: 'site_library_prefix_template',
            context,
            collectors,
          });
        }
      },
    );
  }
};
