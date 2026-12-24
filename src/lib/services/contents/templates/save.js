import { truncate } from '@sveltia/utils/string';
import equal from 'fast-deep-equal';

import { lockedBranch } from '$lib/services/backends/branch-access';
import { tryCheckForRemoteChanges } from '$lib/services/backends/remote-check';
import { saveChanges } from '$lib/services/backends/save';
import { slugify } from '$lib/services/common/slug';
import { isReadonly } from '$lib/services/config/readonly';
import {
  ENTRY_TEMPLATES_DIR,
  entryTemplateFiles,
  getEntryTemplates,
} from '$lib/services/contents/templates';
import { getTemplateContent } from '$lib/services/contents/templates/content';
import { foldPath } from '$lib/services/utils/file';
import { isContributorRestricted } from '$lib/services/workflow/write-access';

/**
 * @import {
 * BaseEntryTemplateListItem,
 * EntryDraft,
 * EntryTemplate,
 * FileChange,
 * InternalCollection,
 * } from '$lib/types/private';
 */

export { hasUnsavableTemplateReferences } from '$lib/services/contents/templates/content';

/**
 * Maximum number of characters in a template ID, which keeps the file name within the limit of any
 * file system.
 */
const MAX_ID_LENGTH = 50;
/**
 * Template IDs that can’t be used: a `config.json` file in a folder named like the one the CMS is
 * served from, which the folder of a collection named `admin` or `cms` is, is taken for the CMS
 * configuration and can’t be published.
 */
const RESERVED_IDS = ['config'];

/**
 * Check whether the signed-in user can save, rename and delete the entry templates of the given
 * collection. Templates are committed straight to the working branch, even in a collection with
 * Editorial Workflow, so a user who can’t push to it can’t manage them, nor can an Open Authoring
 * contributor without a change set open.
 * @param {InternalCollection | undefined} collection Collection.
 * @returns {boolean} Result.
 */
export const canManageEntryTemplates = (collection) =>
  collection?._type === 'entry' &&
  !lockedBranch.current &&
  !isContributorRestricted() &&
  !isReadonly({ collection });

/**
 * Normalize a template label to compare it with another one.
 * @param {string} label Label.
 * @returns {string} Normalized label.
 */
const normalizeLabel = (label) => label.trim().normalize().toLowerCase();

/**
 * Find the template with the given label, which saving a template with the label replaces.
 * @param {string} collectionName Collection name.
 * @param {string} label Label, compared without case or surrounding whitespace.
 * @returns {EntryTemplate | undefined} Template.
 */
export const findEntryTemplateByLabel = (collectionName, label) => {
  const normalized = normalizeLabel(label);

  return getEntryTemplates(collectionName).find(
    (template) => normalizeLabel(template.label) === normalized,
  );
};

/**
 * Get the path of a template file.
 * @param {string} collectionName Collection name.
 * @param {string} id Template ID.
 * @returns {string} Path.
 */
const getTemplatePath = (collectionName, id) =>
  `${ENTRY_TEMPLATES_DIR}/${collectionName}/${id}.json`;

/**
 * Get the file of a template.
 * @param {EntryTemplate} template Template.
 * @returns {BaseEntryTemplateListItem} File.
 * @throws {Error} If the file is no longer there.
 */
const getTemplateFile = ({ collectionName, id }) => {
  const path = getTemplatePath(collectionName, id);
  const file = entryTemplateFiles.current.find((f) => f.path === path);

  if (!file) {
    throw new Error(`The entry template ${path} no longer exists.`);
  }

  return file;
};

/**
 * Make up the ID of a new template from its label. It’s the file name, so it mustn’t be used by any
 * other file, including one that isn’t a valid template, even with a different case.
 * @param {string} collectionName Collection name.
 * @param {string} label Label.
 * @returns {string} ID.
 */
const createTemplateId = (collectionName, label) => {
  const slug = slugify(label, { fallback: false }).replace(/[/\\]/g, '-');
  const base = truncate(slug, MAX_ID_LENGTH, { ellipsis: '' }).replace(/^\.+/, '') || 'template';
  const takenPaths = new Set(entryTemplateFiles.current.map(({ path }) => foldPath(path)));
  let id = base;

  for (
    let number = 2;
    RESERVED_IDS.includes(id.toLowerCase()) ||
    takenPaths.has(foldPath(getTemplatePath(collectionName, id)));
    number += 1
  ) {
    id = `${base}-${number}`;
  }

  return id;
};

/**
 * Serialize the data of a template file.
 * @param {Record<string, any>} data Data.
 * @returns {string} File text.
 */
const formatTemplateFile = (data) => `${JSON.stringify(data, null, 2)}\n`;

/**
 * Trim a template label and make sure there’s one.
 * @param {string} label Label.
 * @returns {string} Trimmed label.
 * @throws {Error} If the label is blank.
 */
const trimLabel = (label) => {
  const trimmed = label.trim();

  if (!trimmed) {
    throw new Error('An entry template needs a label.');
  }

  return trimmed;
};

/**
 * Commit changes to template files.
 * @param {FileChange[]} changes Changes.
 * @param {'saveTemplate' | 'deleteTemplate'} commitType Commit type.
 */
const commitTemplateChanges = async (changes, commitType) => {
  await saveChanges({ changes, options: { commitType } });
};

/**
 * Write new data to the file of an existing template, unless nothing changes.
 * @param {BaseEntryTemplateListItem} file Template file.
 * @param {(data: Record<string, any>) => Record<string, any>} update Function to make the new data
 * from the current one, which keeps the properties the CMS doesn’t know.
 */
const updateTemplateFile = async ({ path, sha, text }, update) => {
  const data = JSON.parse(/** @type {string} */ (text));
  const newData = update(data);

  if (equal(data, newData)) {
    return;
  }

  await commitTemplateChanges(
    [{ action: 'update', path, previousSha: sha, data: formatTemplateFile(newData) }],
    'saveTemplate',
  );
};

/**
 * Save the entry open in the editor as a template. A template with the same label is replaced,
 * keeping its ID, description and any property the CMS doesn’t know. One that someone else has
 * added since the site data was loaded isn’t, as the user hasn’t been told it would be.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {string} args.label Template label.
 * @returns {Promise<void>}
 */
export const saveEntryTemplate = async ({ draft, label }) => {
  const { collectionName } = draft;
  const trimmed = trimLabel(label);
  // Looked up before the check too, as that’s what the user has been told about
  const known = findEntryTemplateByLabel(collectionName, trimmed);
  // Parsed and written as JSON, so it compares equal with the data of an unchanged file
  const content = JSON.parse(JSON.stringify(getTemplateContent(draft)));

  // Bring the template files up to date first, so a colleague’s commit isn’t reverted with the file
  // as it was when the site data was loaded
  await tryCheckForRemoteChanges();

  const existing = findEntryTemplateByLabel(collectionName, trimmed);

  if (existing && !known) {
    // The dialog now notes that the template is replaced, so the user can try again
    throw new Error(`An entry template labeled “${trimmed}” has just been added.`);
  }

  if (existing) {
    await updateTemplateFile(getTemplateFile(existing), (data) => ({
      ...data,
      label: trimmed,
      content,
    }));

    return;
  }

  const path = getTemplatePath(collectionName, createTemplateId(collectionName, trimmed));

  await commitTemplateChanges(
    [{ action: 'create', path, data: formatTemplateFile({ label: trimmed, content }) }],
    'saveTemplate',
  );
};

/**
 * Rename a template. Only the label changes, not the file name, which the `default_template` option
 * and links use.
 * @param {object} args Arguments.
 * @param {EntryTemplate} args.template Template.
 * @param {string} args.label New label.
 * @returns {Promise<void>}
 */
export const renameEntryTemplate = async ({ template, label }) => {
  const trimmed = trimLabel(label);

  if (trimmed === template.label) {
    return;
  }

  // See `saveEntryTemplate()`
  await tryCheckForRemoteChanges();
  // Throws if the template has been deleted meanwhile, so it isn’t brought back
  await updateTemplateFile(getTemplateFile(template), (data) => ({ ...data, label: trimmed }));
};

/**
 * Delete a template.
 * @param {EntryTemplate} template Template.
 * @returns {Promise<void>}
 */
export const deleteEntryTemplate = async (template) => {
  // See `saveEntryTemplate()`
  await tryCheckForRemoteChanges();

  const { path, sha } = getTemplateFile(template);

  await commitTemplateChanges([{ action: 'delete', path, previousSha: sha }], 'deleteTemplate');
};
