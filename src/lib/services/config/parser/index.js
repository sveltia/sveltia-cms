import { customComponentRegistry } from '$lib/services/api/registries';
import { resolveSiteLocale } from '$lib/services/app/locales';
import { warnDeprecation } from '$lib/services/config/deprecations';
import { parseAiProviders } from '$lib/services/config/parser/ai-providers';
import { parseBackendConfig } from '$lib/services/config/parser/backend';
import { parseCollections } from '$lib/services/config/parser/collections';
import { checkLivePreview } from '$lib/services/config/parser/collections/preview';
import { parseEditorOptions } from '$lib/services/config/parser/editor';
import { parseEditorComponent } from '$lib/services/config/parser/editor-components';
import { parseFields } from '$lib/services/config/parser/fields';
import { checkFieldConditions } from '$lib/services/config/parser/fields/condition';
import { parseI18nConfig } from '$lib/services/config/parser/i18n';
import { parseMediaConfig } from '$lib/services/config/parser/media';
import { parseMediaLibraries } from '$lib/services/config/parser/media-libraries';
import { parsePublishMode } from '$lib/services/config/parser/publish-mode';
import { parseSlugConfig } from '$lib/services/config/parser/slug';
import { parseThemeConfig } from '$lib/services/config/parser/theme';
import { addMessage, checkUnsupportedOptions } from '$lib/services/config/parser/utils/validator';
import { isInlinePatternComponent } from '$lib/services/contents/fields/rich-text/components/inline-pattern';
import { isHttpURL, isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { CmsConfig } from '$lib/types/public';
 * @import { ConfigParserCollectors, UnsupportedOption } from '$lib/types/private';
 */

/**
 * Unsupported options.
 * @type {UnsupportedOption[]}
 */
const UNSUPPORTED_OPTIONS = [
  // Sveltia CMS doesn’t use a proxy server for local workflow, so this option is not applicable.
  { type: 'warning', prop: 'local_backend', strKey: 'unsupported_ignored_option' },
  // Sveltia CMS doesn’t have performance issues with searching content, so this option is not
  // applicable.
  { type: 'warning', prop: 'search', strKey: 'unsupported_ignored_option' },
];

/**
 * Options that hold the URL of the site and have to be absolute. A `site_url` that isn’t a URL
 * isn’t rejected at runtime, but it’s then unusable as the base of every preview link, so the links
 * are silently dropped. The `display_url` option is only ever opened in a new tab, where a relative
 * path resolves against the CMS origin as well as an absolute URL does, so it’s not checked.
 * @type {(keyof CmsConfig)[]}
 */
const URL_OPTIONS = ['site_url'];

/**
 * Get one of the `preview_path` options of the collections and files, if there is any.
 * @param {CmsConfig} cmsConfig Raw CMS configuration.
 * @returns {string | undefined} Preview path.
 */
const getAnyPreviewPath = ({ collections, singletons }) => {
  /** @type {any[]} */
  const items = [collections, singletons].flatMap((list) =>
    Array.isArray(list) ? /** @type {any[]} */ (list) : [],
  );

  const files = items.flatMap((item) => (Array.isArray(item?.files) ? item.files : []));

  return [...items, ...files].map((item) => item?.preview_path).find(Boolean);
};

/**
 * Parse and validate the CMS configuration. It runs in `checkConfig()`, on a copy the JSON schema
 * has checked and the empty values have been removed from.
 * @param {CmsConfig} cmsConfig Raw CMS configuration.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @param {object} [options] Options.
 * @param {boolean} [options.partial] Whether the configuration is the public part of one whose
 * rest is in a private configuration file, which the CMS reads once the user has signed in. Only
 * the options the sign-in page uses are checked then: the rest, like the collections, may well be
 * missing, and is checked once the files are merged.
 * @throws {Error} If there is an error in the config.
 * @see https://decapcms.org/docs/configuration-options/
 */
export const parseCmsConfig = (cmsConfig, collectors, { partial = false } = {}) => {
  parseBackendConfig(cmsConfig, collectors, { partial });

  URL_OPTIONS.forEach((option) => {
    const url = cmsConfig[option];

    // An empty string is as good as none, and a value of another type is reported against the
    // JSON schema
    if (isNonEmptyString(url) && !isHttpURL(url)) {
      addMessage({
        strKey: 'invalid_url_option',
        values: { option, url },
        context: { cmsConfig },
        collectors,
      });
    }
  });

  // The option still works, but `logo.src` replaces it
  if (cmsConfig.logo_url !== undefined) {
    warnDeprecation('logo_url');
  }

  parseThemeConfig(cmsConfig, collectors);

  if (partial) {
    return;
  }

  parseEditorOptions({ editor: cmsConfig.editor, context: { cmsConfig }, collectors });
  parsePublishMode({ value: cmsConfig.publish_mode, context: { cmsConfig }, collectors });
  parseMediaConfig(cmsConfig, collectors);
  parseMediaLibraries({ config: cmsConfig, context: { cmsConfig }, collectors });
  parseSlugConfig(cmsConfig, collectors);
  parseI18nConfig(cmsConfig, collectors);
  parseCollections(cmsConfig, collectors);
  // Turned on for the whole site, the option only needs something to have a page
  checkLivePreview({
    editor: cmsConfig.editor,
    previewPath: getAnyPreviewPath(cmsConfig),
    context: { cmsConfig },
    collectors,
  });
  checkFieldConditions(cmsConfig, collectors);

  const { locale } = cmsConfig;

  // The value is used as the initial UI language; see `initAppLocale()`
  if (isNonEmptyString(locale) && !resolveSiteLocale(locale)) {
    addMessage({
      type: 'warning',
      strKey: 'unsupported_ui_locale',
      values: { locale },
      context: { cmsConfig },
      collectors,
    });
  }

  parseAiProviders(cmsConfig, collectors);

  checkUnsupportedOptions({
    UNSUPPORTED_OPTIONS,
    config: cmsConfig,
    context: { cmsConfig },
    collectors,
  });

  // Parse fields in custom editor components registered with `CMS.registerEditorComponent()`.
  // @todo Figure out how to handle lazy-loaded components, as they may not be parsed here.
  customComponentRegistry.forEach((definition, componentName) => {
    parseEditorComponent({ definition, componentName, cmsConfig, collectors });

    // A pattern-based inline component has no fields
    if (!isInlinePatternComponent(definition)) {
      parseFields(definition.fields, { cmsConfig, componentName }, collectors);
    }
  });
};
