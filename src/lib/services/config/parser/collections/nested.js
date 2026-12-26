/* eslint-disable camelcase */

import { isObject } from '@sveltia/utils/object';
import { stripSlashes } from '@sveltia/utils/string';

import { checkSummaryTemplate } from '$lib/services/config/parser/collections/templates';
import { checkListViewOptions } from '$lib/services/config/parser/collections/views';
import { addMessage } from '$lib/services/config/parser/utils/validator';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 * @import { CmsConfig, EntryCollection } from '$lib/types/public';
 */

/**
 * Validate the `nested.folders` option of an entry collection: the path of each folder, which has
 * to be given once, and the `summary`, `sortable_fields`, `table_columns`, `view_groups` and
 * `view_filters` options that override the collection’s ones in the folder, checked the same way.
 * Only the options a folder has are checked, so a mistake in the collection’s own options is not
 * reported again for every folder. The value types and a missing `path` are reported against the
 * JSON schema.
 * @param {object} context Context.
 * @param {CmsConfig} context.cmsConfig Raw CMS configuration.
 * @param {EntryCollection} context.collection Collection config to parse.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @see https://sveltiacms.app/docs/collections/entries/nested#folder-options
 */
export const checkNestedFolders = (context, collectors) => {
  const { fields, nested } = context.collection;
  const folders = nested?.folders;

  if (!Array.isArray(folders)) {
    return;
  }

  /** @type {Set<string>} */
  const paths = new Set();

  folders.forEach((folder, index) => {
    if (!isObject(folder) || typeof folder.path !== 'string') {
      return;
    }

    const { path, summary, sortable_fields, table_columns, view_groups, view_filters } = folder;
    const folderPath = stripSlashes(path);

    // A folder without a path can’t be told apart, and the collection’s own options apply to the
    // collection folder itself
    if (!folderPath) {
      addMessage({
        strKey: 'schema_missing_option',
        values: { option: `nested.folders[${index}].path` },
        context,
        collectors,
      });

      return;
    }

    if (paths.has(folderPath)) {
      addMessage({
        strKey: 'duplicate_nested_folder_path',
        values: { path: folderPath },
        context,
        collectors,
      });
    }

    paths.add(folderPath);

    const folderContext = { ...context, nestedFolder: folderPath };

    checkSummaryTemplate({ template: summary, fields, context: folderContext, collectors });
    checkListViewOptions(
      { sortable_fields, table_columns, view_groups, view_filters },
      folderContext,
      collectors,
    );
  });
};
