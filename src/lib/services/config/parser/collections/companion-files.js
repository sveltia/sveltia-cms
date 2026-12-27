import { escapeRegExp, stripSlashes } from '@sveltia/utils/string';

import { getTemplateTags } from '$lib/services/common/template/tags';
import { checkBodyField, isFormatMismatch } from '$lib/services/config/parser/collections/format';
import { parseFields } from '$lib/services/config/parser/fields';
import { checkI18nOverrides } from '$lib/services/config/parser/i18n';
import { forEachNamedItem } from '$lib/services/config/parser/utils/named-items';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { getCompanionRawCollection } from '$lib/services/contents/collection/companion-config';
import { detectFileExtension } from '$lib/services/contents/file/config';
import { EXTENSION_FORMAT_MAP } from '$lib/services/contents/file/constants';
import { getMarkdownExtensions } from '$lib/services/contents/file/extensions';
import {
  createStructureMap,
  determineDefaultLocale,
  determineOmitDefaultLocale,
  determineStructure,
} from '$lib/services/contents/i18n/config';
import { I18N_STRUCTURES } from '$lib/services/contents/i18n/config/constants';
import { mergeI18nConfigs } from '$lib/services/contents/i18n/config/merge';
import { hasLocalePlaceholder } from '$lib/services/contents/i18n/placeholder';
import { buildPathByStructure } from '$lib/services/contents/i18n/structure-path';

/**
 * @import { CmsConfig, CompanionFile, EntryCollection } from '$lib/types/public';
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 */

/**
 * Stand-in for the slug in the paths compared with each other.
 */
const SLUG_PLACEHOLDER = '*';

/**
 * Check that a `path` option of a collection with companion files only uses the `{{slug}}` tag,
 * and uses it at least once, so the files of an entry can be told from their paths.
 * @param {object} args Arguments.
 * @param {string} args.path Option value.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 * @returns {boolean} Whether the path is valid.
 */
const checkPathTags = ({ path, context, collectors }) => {
  const tags = getTemplateTags(path);

  if (tags.some(({ content }) => content !== 'slug')) {
    addMessage({ strKey: 'invalid_companion_path_tag', values: { path }, context, collectors });

    return false;
  }

  if (!tags.length) {
    addMessage({ strKey: 'companion_path_slug_required', values: { path }, context, collectors });

    return false;
  }

  return true;
};

/**
 * Check the `path` option of a companion file, which is relative to the collection folder and has
 * no file extension.
 * @param {object} args Arguments.
 * @param {CompanionFile} args.companion Companion file.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 * @returns {boolean} Whether the path is valid.
 */
const checkCompanionPath = ({ companion, context, collectors }) => {
  const { path, extension, format } = companion;

  if (typeof path !== 'string' || !path) {
    // A value of another type is reported against the JSON schema
    if (path === '' || path === undefined) {
      addMessage({ strKey: 'companion_file_no_path', context, collectors });
    }

    return false;
  }

  const segments = stripSlashes(path).split('/');

  const extensions = [
    ...Object.keys(EXTENSION_FORMAT_MAP),
    ...getMarkdownExtensions(),
    'html',
    'txt',
    detectFileExtension({ extension, format }),
  ];

  const extensionRegex = new RegExp(`\\.(?:${extensions.map(escapeRegExp).join('|')})$`, 'i');

  if (
    segments.some((segment) => !segment || segment === '.' || segment === '..') ||
    extensionRegex.test(segments[segments.length - 1])
  ) {
    addMessage({ strKey: 'invalid_companion_file_path', values: { path }, context, collectors });

    return false;
  }

  return checkPathTags({ path, context, collectors });
};

/**
 * Get the paths a file of an entry would have, one for each locale, with a stand-in for the slug.
 * @param {object} args Arguments.
 * @param {CmsConfig} args.cmsConfig Raw CMS configuration.
 * @param {any} args.collection Collection definition, which may stand for a companion file.
 * @returns {string[]} Paths.
 */
const getSamplePaths = ({ cmsConfig, collection }) => {
  const { folder, path, extension, format } = collection;
  const config = mergeI18nConfigs({ cmsConfig, collection });
  const locales = config?.locales ?? [];
  const i18nEnabled = !!locales.length;
  const allLocales = i18nEnabled ? locales : ['_default'];
  const defaultLocale = determineDefaultLocale(i18nEnabled, allLocales, config?.default_locale);

  const structure = i18nEnabled
    ? determineStructure(
        config?.structure ?? I18N_STRUCTURES.SINGLE_FILE,
        undefined,
        folder,
        undefined,
      )
    : I18N_STRUCTURES.SINGLE_FILE;

  const omit = determineOmitDefaultLocale(
    !!config?.omit_default_locale_from_file_path,
    createStructureMap(i18nEnabled, structure),
  );

  return allLocales.map((locale) =>
    buildPathByStructure({
      basePath: stripSlashes(folder),
      // An option without a value is `null` in YAML
      path: stripSlashes(path ?? '{{slug}}').replaceAll('{{slug}}', SLUG_PLACEHOLDER),
      extension: detectFileExtension({ extension, format }),
      locale,
      omitLocale: omit && locale === defaultLocale,
      structure,
    }),
  );
};

/**
 * Validate the `companion_files` option of an entry collection.
 * @param {object} context Context.
 * @param {CmsConfig} context.cmsConfig Raw CMS configuration.
 * @param {EntryCollection} context.collection Collection config to parse.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const checkCompanionFiles = (context, collectors) => {
  const { cmsConfig, collection } = context;
  const { companion_files: companions, folder, file, path, nested, meta } = collection;

  // A collection stored in one file is reported along with its other unsupported options
  if (companions === undefined || typeof file === 'string') {
    return;
  }

  [
    ['nested', nested],
    ['meta.path', meta?.path],
  ].forEach(([prop, value]) => {
    if (value !== undefined) {
      addMessage({
        strKey: 'companion_files_unsupported_option',
        values: { prop: /** @type {string} */ (prop) },
        context,
        collectors,
      });
    }
  });

  const hasFolder = typeof folder === 'string';

  // An option without a value, which is `null` in YAML, is the same as none, and a value of another
  // type is reported against the JSON schema
  const mainPathValid =
    (path ?? undefined) === undefined ||
    (typeof path === 'string' && checkPathTags({ path, context, collectors }));

  /** @type {Set<string>} */
  const takenPaths = new Set(
    hasFolder && mainPathValid ? getSamplePaths({ cmsConfig, collection }) : [],
  );

  forEachNamedItem(
    { items: companions, strKeyBase: 'companion_file_name', collectors },
    (/** @type {CompanionFile} */ companion) => ({
      cmsConfig,
      collection,
      companionFile: companion,
    }),
    (companion, companionContext) => {
      const { fields, extension, format, body_field: bodyField } = companion;

      if (isFormatMismatch(extension, format)) {
        addMessage({
          strKey: 'file_format_mismatch',
          values: { extension, format },
          context: companionContext,
          collectors,
        });
      }

      const pathValid = checkCompanionPath({ companion, context: companionContext, collectors });

      // The `i18n` option builds on the collection’s, like a collection file’s
      checkI18nOverrides(
        { cmsConfig, collection, collectionFile: /** @type {any} */ (companion) },
        collectors,
      );

      if (!fields?.length) {
        addMessage({ strKey: 'companion_file_no_fields', context: companionContext, collectors });
      }

      if (!hasFolder) {
        return;
      }

      const rawCollection = getCompanionRawCollection(collection, companion);

      // The companion’s fields are parsed as those of its own collection, whose internal name
      // the collected Relation and media fields are resolved with
      const fieldContext = {
        cmsConfig,
        collection: rawCollection,
        companionFile: companion,
      };

      parseFields(fields, fieldContext, collectors);
      checkBodyField({
        extension,
        format,
        bodyField,
        fields,
        context: companionContext,
        collectors,
      });

      // Without a locale, there’s no telling which folder the file goes in
      const merged = mergeI18nConfigs({ cmsConfig, collection: rawCollection });

      if (hasLocalePlaceholder(folder) && !merged) {
        addMessage({
          strKey: 'companion_file_i18n_required',
          context: companionContext,
          collectors,
        });

        return;
      }

      if (!pathValid) {
        return;
      }

      const paths = getSamplePaths({ cmsConfig, collection: rawCollection });

      if (paths.some((samplePath) => takenPaths.has(samplePath))) {
        addMessage({
          strKey: 'duplicate_companion_path',
          values: { path: companion.path },
          context: companionContext,
          collectors,
        });
      }

      paths.forEach((samplePath) => takenPaths.add(samplePath));
    },
  );
};
