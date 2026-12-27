import { getPathInfo } from '@sveltia/utils/file';

import { checkBodyField, isFormatMismatch } from '$lib/services/config/parser/collections/format';
import {
  checkLivePreview,
  checkPathOptions,
} from '$lib/services/config/parser/collections/preview';
import { checkSummaryTemplate } from '$lib/services/config/parser/collections/templates';
import { parseEditorOptions } from '$lib/services/config/parser/editor';
import { parseFields } from '$lib/services/config/parser/fields';
import { checkI18nOverrides } from '$lib/services/config/parser/i18n';
import { checkFolderTemplateTags } from '$lib/services/config/parser/media';
import { forEachNamedItem } from '$lib/services/config/parser/utils/named-items';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import { mergeI18nConfigs } from '$lib/services/contents/i18n/config/merge';
import {
  canOmitLocalePlaceholder,
  hasLocalePlaceholder,
} from '$lib/services/contents/i18n/placeholder';

/**
 * @import { CmsConfig, CollectionFile, FileCollection } from '$lib/types/public';
 * @import { ConfigParserCollectors, InternalSingletonCollection } from '$lib/types/private';
 */

/**
 * Parse and validate a single collection file configuration.
 * @param {object} context Context.
 * @param {CmsConfig} context.cmsConfig Raw CMS configuration.
 * @param {FileCollection | InternalSingletonCollection} context.collection Collection config to
 * parse.
 * @param {CollectionFile} context.collectionFile File config to parse.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const parseCollectionFile = (context, collectors) => {
  const { cmsConfig, collection, collectionFile } = context;
  // @ts-ignore singleton files don’t have `format` property on their files
  const { file, format = collection.format, fields, i18n, summary } = collectionFile;

  const {
    preview_path: previewPath,
    link_path: linkPath,
    preview_path_date_field: previewPathDateField,
  } = collectionFile;

  // A `file` left empty or missing has been reported against the JSON schema, so its path isn’t
  // checked
  const filePath = typeof file === 'string' ? file : '';
  const { extension } = getPathInfo(filePath);

  if (isFormatMismatch(extension, format, fields)) {
    addMessage({
      strKey: 'file_format_mismatch',
      context,
      values: { extension, format },
      collectors,
    });
  }

  if ('companion_files' in collectionFile) {
    addMessage({ strKey: 'unsupported_companion_files', context, collectors });
  }

  if (collectionFile.admin !== undefined && collection.name !== SINGLETONS_COLLECTION_NAME) {
    addMessage({
      type: 'warning',
      strKey: 'collection_file_admin_ignored',
      context,
      collectors,
    });
  }

  if (!fields?.length) {
    addMessage({ strKey: 'collection_file_no_fields', context, collectors });
  }

  if (hasLocalePlaceholder(filePath) && !i18n) {
    // The `{{locale}}` placeholder in the `file` path is only valid if i18n is enabled for the
    // collection file. Otherwise, it will be replaced with the internal `_default` locale code,
    // which is likely not the intended behavior.
    addMessage({ strKey: 'collection_file_i18n_required', context, collectors });
  }

  if (hasLocalePlaceholder(filePath) && !canOmitLocalePlaceholder(filePath)) {
    // The `omit_default_locale_from_file_path` option can be set at the site, collection or file
    // level. With the placeholder anywhere it can’t be removed without
    // breaking the rest of the path, like `i18n/{{locale}}.yaml`, the option can’t apply, and the
    // default locale is kept in the path instead, which is worth a warning
    const config = mergeI18nConfigs({ cmsConfig, collection, file: collectionFile });

    if (config?.locales?.length && config.omit_default_locale_from_file_path) {
      addMessage({
        type: 'warning',
        strKey: 'locale_not_omitted_from_file_path',
        values: { file },
        context,
        collectors,
      });
    }
  }

  // Validate the `i18n` option against the collection’s configuration it builds on
  checkI18nOverrides(context, collectors);

  checkFolderTemplateTags({ config: collectionFile, context, collectors });

  parseEditorOptions({ editor: collectionFile.editor, context, collectors });

  parseFields(fields, context, collectors);

  checkBodyField({
    extension,
    format,
    // @ts-ignore A singleton collection doesn’t have the `body_field` option
    bodyField: collectionFile.body_field ?? collection.body_field,
    fields,
    context,
    collectors,
  });

  // A collection file’s own `preview_path` is used instead of the collection’s, not merged with
  // it, so the fields available to fill it in are the file’s own
  checkPathOptions({
    previewPath,
    linkPath,
    dateFieldName: previewPathDateField,
    fields: fields ?? [],
    context,
    collectors,
  });

  checkLivePreview({ editor: collectionFile.editor, previewPath, context, collectors });

  // Validate the `summary` option against the file’s fields, like an entry collection’s
  checkSummaryTemplate({ template: summary, fields, context, collectors });
};

/**
 * Parse and validate multiple collection file configurations.
 * @param {object} context Context.
 * @param {CmsConfig} context.cmsConfig Raw CMS configuration.
 * @param {FileCollection | InternalSingletonCollection} context.collection Collection config to
 * parse.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const parseCollectionFiles = (context, collectors) => {
  const { cmsConfig, collection } = context;

  forEachNamedItem(
    { items: collection.files, strKeyBase: 'collection_file_name', collectors, skipDividers: true },
    (/** @type {CollectionFile} */ collectionFile) => ({ cmsConfig, collection, collectionFile }),
    (_collectionFile, newContext) => parseCollectionFile(newContext, collectors),
  );

  // Turned on for the whole collection, the option only needs one of the files to have a page. A
  // singleton collection has no `editor` option of its own, and a value that isn’t a list has
  // already been reported
  const files = Array.isArray(collection.files) ? collection.files : [];

  checkLivePreview({
    editor: /** @type {FileCollection} */ (collection).editor,
    previewPath: files.map((file) => /** @type {any} */ (file).preview_path).find(Boolean),
    context,
    collectors,
  });
};
