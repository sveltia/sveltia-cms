import { isObject } from '@sveltia/utils/object';

import { memoizeOnSource } from '$lib/services/utils/cache';
import { createRawState } from '$lib/services/utils/state.svelte';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import {
 * BaseEntryTemplateListItem,
 * EntryTemplate,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { RawEntryContent } from '$lib/types/public';
 */

/**
 * Folder holding the entry templates, relative to the root directory. A template of an entry
 * collection is stored in `.sveltia/templates/<collection name>/<id>.json`.
 */
export const ENTRY_TEMPLATES_DIR = '.sveltia/templates';

/**
 * Extension of an entry template file.
 */
const ENTRY_TEMPLATE_EXTENSION = '.json';

/**
 * Entry template files in the repository, with their text.
 * @type {{ current: BaseEntryTemplateListItem[] }}
 */
export const entryTemplateFiles = createRawState([]);

/**
 * Check whether the given path is in the {@link ENTRY_TEMPLATES_DIR entry templates folder}.
 * Nothing there is an entry or an asset, whether or not it’s a template file.
 * @param {string} path File path, relative to the root directory.
 * @returns {boolean} Result.
 */
export const isInEntryTemplatesDir = (path) => path.startsWith(`${ENTRY_TEMPLATES_DIR}/`);

/**
 * Split the path of an entry template file into its parts.
 * @param {string} path File path, relative to the root directory.
 * @returns {{ collectionName: string, id: string } | undefined} Parts, or `undefined` if it isn’t
 * the path of a template file.
 */
const parseTemplatePath = (path) => {
  if (!isInEntryTemplatesDir(path)) {
    return undefined;
  }

  const [collectionName, fileName, ...rest] = path.slice(ENTRY_TEMPLATES_DIR.length + 1).split('/');

  if (!collectionName || !fileName?.endsWith(ENTRY_TEMPLATE_EXTENSION) || rest.length) {
    return undefined;
  }

  // A hidden file is left out, as the local backend doesn’t list it
  if (fileName.startsWith('.')) {
    return undefined;
  }

  return { collectionName, id: fileName.slice(0, -ENTRY_TEMPLATE_EXTENSION.length) };
};

/**
 * Check whether the given path is that of an entry template file.
 * @param {string} path File path, relative to the root directory.
 * @returns {boolean} Result.
 */
export const isEntryTemplatePath = (path) => !!parseTemplatePath(path);

/**
 * Parse an entry template file. A file that isn’t valid is ignored, so it never breaks loading.
 * @param {BaseEntryTemplateListItem} file Template file.
 * @returns {EntryTemplate | undefined} Template, or `undefined` if the file is invalid.
 */
const parseTemplate = ({ path, text }) => {
  const pathInfo = parseTemplatePath(path);

  if (!pathInfo) {
    return undefined;
  }

  /** @type {unknown} */
  let data;

  try {
    data = JSON.parse(text ?? '');
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.warn(`Ignored the entry template ${path}: invalid JSON`, ex);

    return undefined;
  }

  if (!isObject(data) || !isObject(data.content)) {
    // eslint-disable-next-line no-console
    console.warn(`Ignored the entry template ${path}: no \`content\` object`);

    return undefined;
  }

  const { label, description, content } = data;
  const { collectionName, id } = pathInfo;

  return {
    id,
    collectionName,
    label: isNonEmptyString(label) ? label : id,
    ...(isNonEmptyString(description) && { description }),
    content: /** @type {Record<InternalLocaleCode, RawEntryContent>} */ (
      Object.fromEntries(
        // The content of a collection with a root List field is an array
        Object.entries(content).filter(([, values]) => isObject(values) || Array.isArray(values)),
      )
    ),
  };
};

/**
 * Get the templates of each collection, parsed from the template files. It’s built once and reused
 * until the files are replaced.
 */
const getTemplateIndex = memoizeOnSource(
  () => entryTemplateFiles.current,
  (files) => {
    /** @type {Map<string, EntryTemplate[]>} */
    const lists = new Map();
    /** @type {Map<string, Map<string, EntryTemplate>>} */
    const maps = new Map();

    files.forEach((file) => {
      const template = parseTemplate(file);

      if (!template) {
        return;
      }

      const { collectionName, id } = template;

      if (!lists.has(collectionName)) {
        lists.set(collectionName, []);
        maps.set(collectionName, new Map());
      }

      lists.get(collectionName)?.push(template);
      maps.get(collectionName)?.set(id, template);
    });

    lists.forEach((list) => {
      list.sort((a, b) => a.label.localeCompare(b.label));
    });

    return { lists, maps, all: [...lists.values()].flat() };
  },
);

/**
 * Get the entry templates of all collections, including ones for collections that don’t exist.
 * @returns {EntryTemplate[]} Templates.
 */
export const getAllEntryTemplates = () => getTemplateIndex().all;

/**
 * Get the entry templates of the given collection.
 * @param {string} collectionName Collection name.
 * @returns {EntryTemplate[]} Templates sorted by label.
 */
export const getEntryTemplates = (collectionName) =>
  getTemplateIndex().lists.get(collectionName) ?? [];

/**
 * Get an entry template of the given collection.
 * @param {string} collectionName Collection name.
 * @param {string} id Template ID, which is the file name without extension.
 * @returns {EntryTemplate | undefined} Template.
 */
export const getEntryTemplate = (collectionName, id) =>
  getTemplateIndex().maps.get(collectionName)?.get(id);
