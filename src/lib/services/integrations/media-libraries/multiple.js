import { cmsConfig } from '$lib/services/config';

/**
 * @import {
 * CmsConfig,
 * FieldLegacyMediaLibrary,
 * FieldMediaLibraries,
 * GlobalLegacyMediaLibrary,
 * MediaField,
 * MediaLibraries,
 * } from '$lib/types/public';
 */

/**
 * Helper to check `multiple` option in media libraries config.
 * @param {MediaLibraries | FieldMediaLibraries | undefined} mediaLibraries Media libraries
 * configuration.
 * @returns {boolean | undefined} Result of checking if any media library allows multiple files.
 */
export const hasMultipleInMediaLibraries = (mediaLibraries) => {
  if (!mediaLibraries) {
    return undefined;
  }

  // An empty YAML key gives `null`, which is the same as not configured
  const libs = Object.values(mediaLibraries);

  // @ts-ignore
  if (libs.some((lib) => lib?.config?.multiple === true)) {
    return true;
  }

  // @ts-ignore
  if (libs.some((lib) => lib?.config?.multiple === false)) {
    return false;
  }

  return undefined;
};

/**
 * Helper to check `multiple` option in media library config.
 * @param {GlobalLegacyMediaLibrary | FieldLegacyMediaLibrary | undefined} mediaLibrary Media
 * library configuration.
 * @returns {boolean | undefined} Result of checking if any media library allows multiple files.
 */
export const hasMultipleInMediaLibrary = (mediaLibrary) => {
  // @ts-ignore Stock Asset library doesn’t have `config` property
  if (!mediaLibrary?.config) {
    return undefined;
  }

  // @ts-ignore Stock Asset library doesn’t have `config` property
  const { multiple } = mediaLibrary.config;

  if (typeof multiple === 'boolean') {
    return multiple;
  }

  return undefined;
};

/**
 * Check if the field configuration allows multiple files.
 * @param {MediaField} fieldConfig Field configuration to check.
 * @param {CmsConfig | undefined} [siteConfig] CMS configuration, whose media library options apply
 * if the field has none. Default: the current one.
 * @returns {boolean} `true` if the field allows multiple files, `false` otherwise.
 */
export const isMultiple = (fieldConfig, siteConfig = cmsConfig.current) =>
  fieldConfig.multiple ??
  hasMultipleInMediaLibraries(fieldConfig.media_libraries) ??
  hasMultipleInMediaLibrary(fieldConfig.media_library) ??
  hasMultipleInMediaLibraries(siteConfig?.media_libraries) ??
  hasMultipleInMediaLibrary(siteConfig?.media_library) ??
  false;
