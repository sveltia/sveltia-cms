/**
 * Work out how the content files would be updated to match the fields renamed, removed or added in
 * the configuration editor. The files are read as they are and written back with the changes
 * applied, rather than serialized from the entries, as the running configuration still has the
 * fields as they were.
 */

import { getLoadedSha } from '$lib/services/backends/git/shared/loaded-files';
import { moveKeyPaths } from '$lib/services/config/editor/migration/apply';
import { applyToDocument } from '$lib/services/config/editor/migration/document';
import { getBaseText, setBaseText } from '$lib/services/config/editor/migration/sent-files';
import { getSkipReason, SkipError } from '$lib/services/config/editor/migration/skip';
import {
  getHolderChanges,
  groupTargets,
  isIndexTarget,
  isUsedElsewhere,
} from '$lib/services/config/editor/migration/targets';
import { isReadonly } from '$lib/services/config/readonly';
import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
import { getBaseCollectionName } from '$lib/services/contents/collection/companion-names';
import { getFieldHolder } from '$lib/services/contents/collection/entries/field-holder';
import { isArrayFileCollection } from '$lib/services/contents/collection/predicates';
import { getFieldComments, getSingleFileComments } from '$lib/services/contents/draft/save/content';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { losesValues } from '$lib/services/contents/fields/rich-text/instances/lost-values';
import { resolveFileConfig } from '$lib/services/contents/file/config';
import { FRONTMATTER_FORMATS, TOML_FORMATS } from '$lib/services/contents/file/constants';
import { getSavedFileConfig } from '$lib/services/contents/file/detected-formats';
import { formatEntryFile } from '$lib/services/contents/file/format';
import { parseEntryFile } from '$lib/services/contents/file/parse';
import { fileStates } from '$lib/services/contents/file/state';
import { readFileText } from '$lib/services/contents/file/text';
import { usesSingleFileStructure } from '$lib/services/contents/i18n/config';
import { isSameText } from '$lib/services/contents/resave';
import {
  ENTRY_TEMPLATES_DIR,
  entryTemplateFiles,
  getAllEntryTemplates,
} from '$lib/services/contents/templates';
import { getOrCreate } from '$lib/services/utils/cache';
import { forEachSequential, runInChunks } from '$lib/services/utils/scheduling';

/**
 * @import { IndexedDB } from '@sveltia/utils/storage';
 * @import { DocumentResult } from '$lib/services/config/editor/migration/document';
 * @import { FileGroup } from '$lib/services/config/editor/migration/targets';
 * @import {
 * ContentFieldChange,
 * EntryTemplate,
 * FileChange,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalLocaleCode,
 * MigrationPlan,
 * MigrationSkipReason,
 * } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * A change to a file, along with the collection it’s counted in.
 * @typedef {object} PlannedChange
 * @property {FileChange} change Change.
 * @property {InternalCollection} collection Collection.
 */

/**
 * @typedef {object} PlanContext
 * @property {IndexedDB | undefined} cacheDB File cache database.
 * @property {PlannedChange[]} changes Changes found so far.
 * @property {Map<string, MigrationSkipReason>} skipped Files left as they are.
 */

/**
 * Add the comments of the added fields, and move those of the others along with their fields.
 * @param {object} args Arguments.
 * @param {Record<string, string>} args.comments Comments of the fields as they are, keyed by key
 * path.
 * @param {DocumentResult} args.result What has been applied.
 * @returns {Record<string, string>} Comments keyed by the new key paths.
 */
const getNewComments = ({ comments, result }) => {
  const moved = moveKeyPaths(comments, result.moves, (segments) => segments.join('.'));

  result.filled.forEach(({ path, change }) => {
    // Only a change with a field has a value to add
    const { field } = /** @type {{ field: Field }} */ (change);
    const prefix = path.slice(0, -1).map((key) => `${key}.`);

    Object.assign(moved, getFieldComments([field], prefix.join('')));
  });

  return moved;
};

/**
 * Apply the changes to a file, and make a change to commit if anything would be different.
 * @param {PlanContext} ctx Context.
 * @param {object} args Arguments.
 * @param {string} args.path File path.
 * @param {FileGroup} args.group Entries stored in the file.
 * @returns {Promise<FileChange | undefined>} Change, or `undefined` if the file stays as it is.
 * @throws {SkipError} When the file must be left as it is.
 * @throws {Error} When the file can’t be read, parsed or formatted.
 */
const planFile = async ({ cacheDB }, { path, group }) => {
  const { targets } = group;
  const changes = [...group.changes];
  const [target] = targets;
  const { collection, collectionFile, entry } = target;
  const isIndexFile = isIndexTarget(target);
  const config = /** @type {InternalCollectionFile} */ (collectionFile ?? collection);
  const isArrayFile = !collectionFile && isArrayFileCollection(collection);
  const currentText = await readFileText(path, cacheDB);

  if (currentText === undefined) {
    throw new Error(`${path} could not be read.`);
  }

  const original = getBaseText(path, currentText);
  const folder = { collectionName: collection.name, fileName: collectionFile?.name };
  // What’s remembered about the text is kept aside, so what’s remembered about the file isn’t
  // touched by planning
  const statePath = `\u0000migration:${path}`;
  /** @type {any} */
  let parsed;
  /** @type {import('$lib/types/private').FileState} */
  let state;

  try {
    parsed = await parseEntryFile(/** @type {any} */ ({ path, text: original, folder }), {
      detached: true,
      statePath,
    });
    state = fileStates.get(statePath) ?? {};
  } finally {
    fileStates.delete(statePath);
  }

  const _file = getSavedFileConfig({
    _file: resolveFileConfig({ collection, collectionFile, isIndexFile }),
    format: state.format,
  });

  const { format, bodyField: { key: bodyKey = 'body', inline = false } = {} } = _file;

  // The text of a raw file isn’t made of fields
  if (format === 'raw') {
    throw new SkipError('body_field');
  }

  // The front matter has a `body` property, so the text below it isn’t in the parsed content
  if (state.hiddenBody) {
    throw new SkipError('data_loss');
  }

  const { i18nEnabled, structureMap } = config._i18n;
  const isSingleFile = i18nEnabled && usesSingleFileStructure(structureMap);

  const isFrontMatter =
    format === 'frontmatter' || FRONTMATTER_FORMATS.includes(/** @type {any} */ (format));

  // The path is one of the entry’s, so a locale has it
  const [locale] = /** @type {[string, any]} */ (
    Object.entries(entry.locales).find(([, localized]) => localized.path === path)
  );

  const options = {
    changes,
    i18n: config._i18n,
    locale: /** @type {InternalLocaleCode} */ (locale),
    isToml: TOML_FORMATS.includes(format),
    // With `single_file_default_root`, the default locale’s body is below the front matter
    bodyKey:
      isFrontMatter && !inline && !(i18nEnabled && structureMap.i18nSingleFile)
        ? bodyKey
        : undefined,
  };

  /** @type {DocumentResult} */
  let result;

  if (isArrayFile) {
    if (!Array.isArray(parsed)) {
      throw new Error(`${path} doesn’t contain an array.`);
    }

    const indexes = new Set(targets.map((t) => t.entry.arrayIndex));
    const items = [...parsed];

    result = {
      content: parsed,
      changed: false,
      conflict: false,
      bodyField: false,
      moves: [],
      filled: [],
    };

    items.forEach((item, index) => {
      if (!indexes.has(index)) {
        return;
      }

      const applied = applyToDocument({ content: item, basePath: [String(index)], options });

      items[index] = applied.content;
      result.changed ||= applied.changed;
      result.conflict ||= applied.conflict;
      result.moves.push(...applied.moves);
    });

    result.content = result.changed ? items : parsed;
  } else {
    result = applyToDocument({ content: parsed, options });
  }

  if (result.conflict) {
    throw new SkipError('conflict');
  }

  if (result.bodyField) {
    throw new SkipError('body_field');
  }

  // A file updated by a save that failed later may have to be written again, if the choice has
  // changed since
  if (!result.changed && original === currentText) {
    return undefined;
  }

  const fields = targets.flatMap(
    (t) =>
      /** @type {any} */ (
        getFieldHolder({
          collection: t.collection,
          collectionFile: t.collectionFile,
          isIndexFile: isIndexTarget(t),
        })
      ).fields ?? [],
  );

  const comments = isArrayFile
    ? {}
    : isSingleFile
      ? getSingleFileComments({ config, fields })
      : getFieldComments(fields);

  const { content, moves } = result;

  const data = await formatEntryFile({
    // The formatter may take the body out of the content
    content: Array.isArray(content) ? /** @type {any} */ ([...content]) : { ...content },
    _file,
    comments: getNewComments({ comments, result }),
    state: {
      leadingComment: state.leadingComment,
      valueSources: state.valueSources && moveKeyPaths(state.valueSources, moves),
    },
  });

  if (isSameText(currentText, data)) {
    return undefined;
  }

  const written = await parseEntryFile(/** @type {any} */ ({ path, text: data, folder }), {
    detached: true,
  });

  if (losesValues({ content }, { content: written })) {
    throw new SkipError('data_loss');
  }

  /** @type {FileChange} */
  const change = {
    action: 'update',
    path,
    data,
    previousSha: getLoadedSha(path),
  };

  setBaseText(change, original);

  return change;
};

/**
 * Plan the update of the files of an entry, or of a file storing all the entries of a collection.
 * All of them are left as they are if any has to be.
 * @param {PlanContext} ctx Context.
 * @param {FileGroup} group Entries.
 */
const planGroup = async (ctx, group) => {
  const {
    collection,
    targets: [{ entry }],
  } = group;

  const paths = getEntryPaths(entry);
  /** @type {(FileChange | undefined)[]} */
  let planned;

  try {
    if (isUsedElsewhere(group)) {
      throw new SkipError('shared');
    }

    planned = await forEachSequential(paths, (path) => planFile(ctx, { path, group }));
  } catch (ex) {
    const reason = getSkipReason(ex);

    paths.forEach((path) => ctx.skipped.set(path, reason));

    return;
  }

  planned.forEach((change) => {
    if (change) {
      ctx.changes.push({ change, collection });
    }
  });
};

/**
 * Plan the update of an entry template. Fields aren’t filled in, as a template only holds what’s
 * been chosen for it.
 * @param {PlanContext} ctx Context.
 * @param {object} args Arguments.
 * @param {EntryTemplate} args.template Template.
 * @param {ContentFieldChange[]} args.changes All the changes.
 */
const planTemplate = async (ctx, { template, changes }) => {
  const { collectionName, id } = template;
  const collection = getCollection(collectionName);

  if (collection?._type !== 'entry') {
    return;
  }

  const templateChanges = getHolderChanges(changes, { collection }).filter(
    ({ type }) => type !== 'fill',
  );

  if (!templateChanges.length) {
    return;
  }

  const path = `${ENTRY_TEMPLATES_DIR}/${collectionName}/${id}.json`;
  const file = entryTemplateFiles.current.find((f) => f.path === path);

  try {
    const currentText = /** @type {string} */ (file?.text);
    const baseText = getBaseText(path, currentText);
    const data = JSON.parse(baseText);
    let changed = false;

    const content = Object.fromEntries(
      Object.entries(data.content).map(([locale, value]) => {
        const result = applyToDocument({
          content: value,
          basePath: ['content', locale],
          options: {
            changes: templateChanges,
            // Each locale holds its own content, as if in a file of its own
            i18n: /** @type {any} */ ({ i18nEnabled: false }),
            isToml: false,
          },
        });

        if (result.conflict) {
          throw new SkipError('conflict');
        }

        changed ||= result.changed;

        return [locale, result.content];
      }),
    );

    const newText = changed ? `${JSON.stringify({ ...data, content }, null, 2)}\n` : baseText;

    if (isSameText(currentText, newText)) {
      return;
    }

    if (isReadonly({ collection })) {
      throw new SkipError('read_only');
    }

    /** @type {FileChange} */
    const change = { action: 'update', path, data: newText, previousSha: file?.sha };

    setBaseText(change, baseText);
    ctx.changes.push({ change, collection });
  } catch (ex) {
    ctx.skipped.set(path, getSkipReason(ex));
  }
};

/**
 * Work out what updating the content files along with the configuration would do. Nothing in memory
 * is changed.
 * @param {ContentFieldChange[]} changes Changes to the fields.
 * @returns {Promise<MigrationPlan>} Plan.
 */
export const planMigration = async (changes) => {
  /** @type {PlanContext} */
  const ctx = { cacheDB: resolveCacheDB(), changes: [], skipped: new Map() };

  if (changes.length) {
    const { groups, readonlyPaths } = groupTargets(changes);

    await runInChunks(groups, (group) => planGroup(ctx, group));
    await runInChunks(getAllEntryTemplates(), (template) =>
      planTemplate(ctx, { template, changes }),
    );

    const changedPaths = new Set(ctx.changes.map(({ change }) => change.path));

    readonlyPaths
      .filter((path) => !changedPaths.has(path) && !ctx.skipped.has(path))
      .forEach((path) => ctx.skipped.set(path, 'read_only'));
  }

  /** @type {Map<string, { name: string, label: string, count: number }>} */
  const collections = new Map();

  ctx.changes.forEach(({ collection }) => {
    // The files of a companion are counted as those of its parent collection
    const name = getBaseCollectionName(collection.name);

    getOrCreate(collections, name, () => ({
      name,
      label: getCollectionLabel(collection),
      count: 0,
    })).count += 1;
  });

  return {
    changes: ctx.changes.map(({ change }) => change),
    collections: [...collections.values()],
    fileCount: ctx.changes.length,
    skipped: [...ctx.skipped].map(([path, reason]) => ({ path, reason })),
  };
};

/**
 * Check whether two plans would write the same files with the same data, e.g. the plan shown to the
 * user and one made just before saving.
 * @param {MigrationPlan} a Plan.
 * @param {MigrationPlan} b Another plan.
 * @returns {boolean} Result.
 */
export const isSamePlan = (a, b) => {
  const data = new Map(a.changes.map((change) => [change.path, change.data]));

  return (
    a.changes.length === b.changes.length &&
    b.changes.every(({ path, data: otherData }) => data.has(path) && data.get(path) === otherData)
  );
};
