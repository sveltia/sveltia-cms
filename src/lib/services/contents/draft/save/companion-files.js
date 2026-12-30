import equal from 'fast-deep-equal';

import { getCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { getDraftAssetMetadataChanges } from '$lib/services/contents/draft/asset-metadata';
import {
  getCompanionSlugs,
  getDroppedLocales,
  getSavingFileDraft,
} from '$lib/services/contents/draft/companion-locales';
import { isCompanionFileToSave } from '$lib/services/contents/draft/entry-modified';
import { getHostDraft, setHostDraft } from '$lib/services/contents/draft/host-draft';
import { planEntryAssetMoves } from '$lib/services/contents/draft/save/asset-move';
import {
  createSavingEntryData,
  prepareSavingEntryData,
  removeDisabledLocales,
} from '$lib/services/contents/draft/save/changes';
import { createEntryPath } from '$lib/services/contents/draft/save/entry-path';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import { getUnpublishedEntryByDraft } from '$lib/services/workflow';

/**
 * @import {
 * Asset,
 * Entry,
 * EntryDraft,
 * EntrySlugVariants,
 * FileChange,
 * } from '$lib/types/private';
 * @import { ImageReplacement } from '$lib/services/assets/data/image-references';
 * @import { EntryAssetMovePlan } from '$lib/services/contents/draft/save/asset-move';
 * @import { PreparedEntryData } from '$lib/services/contents/draft/save/changes';
 */

/**
 * Data prepared for every file of an entry being saved.
 * @typedef {object} PreparedEntryFiles
 * @property {PreparedEntryData} main Data of the main file.
 * @property {PreparedEntryData[]} companions Data of each companion file to be written.
 * @property {EntryAssetMovePlan} [assetMovePlan] Plan of the assets moved along with the entry.
 * `undefined` if the entry has nothing to move.
 */

/**
 * Get the drafts of the companion files to be written by a save.
 * @param {EntryDraft} draft Main draft.
 * @returns {EntryDraft[]} Companion file drafts.
 */
export const getCompanionDraftsToSave = (draft) =>
  (draft.companionFiles ?? [])
    .map(({ draft: fileDraft }) => fileDraft)
    .filter((fileDraft) => isCompanionFileToSave({ draft, fileDraft }));

/**
 * Check whether saving with the given slugs would move a file of an entry.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.fileDraft Draft of the main file or a companion file.
 * @param {Entry} args.entry Entry of the file as it is stored now.
 * @param {EntrySlugVariants} args.slugs Slugs of the main entry.
 * @returns {boolean} Result.
 */
const isMoved = ({ fileDraft, entry, slugs: { defaultLocaleSlug, localizedSlugs } }) => {
  const draft = { ...fileDraft, originalEntry: entry };

  return Object.entries(entry.locales).some(
    ([locale, { path }]) =>
      createEntryPath({ draft, locale, slug: localizedSlugs?.[locale] ?? defaultLocaleSlug }) !==
      path,
  );
};

/**
 * Check whether the main file has to be written along with its companion files though it hasn’t
 * been changed. With the `slug_field` option, the localized files written before the option was
 * turned on take the default locale’s name on the next save. The companion files would otherwise be
 * moved away from the main ones they belong to.
 * @param {EntryDraft} draft Main draft of an existing entry.
 * @returns {boolean} Result.
 */
export const isMainFileMovedBySlugField = (draft) => {
  const { collection, isIndexFile, originalEntry } = draft;

  return (
    !!originalEntry &&
    !!getSlugKey({ collection, isIndexFile }) &&
    isMoved({ fileDraft: draft, entry: originalEntry, slugs: getSlugs({ draft }) })
  );
};

/**
 * Get a draft that writes a companion entry as it is stored now, which is used when the draft open
 * in the editor wasn’t made from that version, e.g. the file has been added or changed by someone
 * else and the user saves over it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.fileDraft Companion file draft.
 * @param {Entry} args.entry Companion entry as it is stored now.
 * @param {boolean} args.keepValues Whether to write the values of the draft rather than those of
 * the stored entry, as the user has edited them.
 * @returns {EntryDraft} Draft.
 */
const createStoredDraft = ({ fileDraft, entry, keepValues }) => {
  const locales = Object.fromEntries(
    Object.keys(fileDraft.originalLocales).map((locale) => [
      locale,
      !!entry.locales[locale]?.content,
    ]),
  );

  const values = keepValues
    ? {}
    : {
        currentLocales: locales,
        currentValues: Object.fromEntries(
          Object.entries(entry.locales).map(([locale, { content }]) => [
            locale,
            structuredClone(content),
          ]),
        ),
        files: {},
      };

  const storedDraft = {
    ...fileDraft,
    ...values,
    id: entry.id,
    isNew: false,
    originalEntry: entry,
    originalLocales: locales,
  };

  // The link to the main draft isn’t copied along with the properties
  setHostDraft(storedDraft, getHostDraft(fileDraft));

  return storedDraft;
};

/**
 * Get the companion entries of the entry being saved as they are stored now, in its pull request if
 * it has one.
 * @param {EntryDraft} draft Main draft of an existing entry.
 * @returns {ReturnType<typeof getCompanionFileEntries>} Companion entries.
 */
const getStoredCompanionEntries = (draft) =>
  getCompanionFileEntries(
    draft.collectionName,
    getUnpublishedEntryByDraft(draft) ?? /** @type {Entry} */ (draft.originalEntry),
  );

/**
 * Get the drafts of the companion files to be written by a save: those that have been changed, and,
 * when the slug of the entry has been changed, every other file that exists, which has to move
 * along. A file that doesn’t exist yet isn’t created by a rename. Each draft is given as a save
 * would write it, see {@link getSavingFileDraft}.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {EntrySlugVariants} args.slugs Slugs the entry is saved with.
 * @param {boolean} args.recreate Whether the entry is written anew, because someone else has
 * deleted it since the draft was opened.
 * @returns {EntryDraft[]} Companion file drafts.
 */
export const getCompanionDraftsToWrite = ({ draft, slugs: mainSlugs, recreate }) => {
  const slugs = getCompanionSlugs({ draft, slugs: mainSlugs });
  /**
   * Get a draft as a save would write it.
   * @param {EntryDraft} fileDraft Companion file draft.
   * @returns {EntryDraft} Draft.
   */
  const toSaving = (fileDraft) => getSavingFileDraft({ draft, fileDraft });
  const modified = new Set(getCompanionDraftsToSave(draft));
  const { originalEntry, companionFiles = [] } = draft;

  if (draft.isNew || !originalEntry || !companionFiles.length) {
    return [...modified].map(toSaving);
  }

  const existingEntries = getStoredCompanionEntries(draft);

  return companionFiles.flatMap(({ name, draft: fileDraft }) => {
    const entry = existingEntries.find((item) => item.name === name)?.entry;
    const isModified = modified.has(fileDraft);

    if (!entry) {
      // A file deleted along with the entry by someone else comes back with it
      return isModified || (recreate && fileDraft.originalEntry) ? [toSaving(fileDraft)] : [];
    }

    const base = fileDraft.originalEntry;

    if (!isMoved({ fileDraft, entry, slugs })) {
      // A file added by someone else in a locale turned off in the main draft has to be deleted
      const dropped = getDroppedLocales({ draft, locales: Object.keys(entry.locales) });

      if (!isModified && !dropped.length) {
        return [];
      }

      // A file added by someone else has to be updated: the Git services other than GitHub refuse
      // to create one that exists
      return [
        toSaving(
          base && (isModified || equal(base.locales, entry.locales))
            ? fileDraft
            : createStoredDraft({ fileDraft, entry, keepValues: isModified }),
        ),
      ];
    }

    if (base && (isModified || equal(base.locales, entry.locales))) {
      return [toSaving(fileDraft)];
    }

    return [toSaving(createStoredDraft({ fileDraft, entry, keepValues: isModified }))];
  });
};

/**
 * Check whether someone else has deleted a companion file since the draft was opened. The file is
 * then written anew, like the main file.
 * @param {EntryDraft} fileDraft Companion file draft.
 * @param {ReturnType<typeof getStoredCompanionEntries>} storedEntries Companion entries as they are
 * stored now.
 * @returns {boolean} Result.
 */
const isDeleted = ({ originalEntry, collectionName }, storedEntries) =>
  !!originalEntry && !storedEntries.find((item) => item.collectionName === collectionName)?.entry;

/**
 * Prepare every file of an entry to be saved, and plan the moves of its assets. The files added to
 * any of them are known by then, so the references in each file and the moves themselves are worked
 * out with the same names.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {EntryDraft[]} args.fileDrafts Companion file drafts, from
 * {@link getCompanionDraftsToWrite}.
 * @param {EntrySlugVariants} args.slugs Slugs of the entry.
 * @param {boolean} args.recreate Whether the entry is written anew.
 * @param {boolean} [args.dryRun] Whether to only work out what a save would write, e.g. for the
 * live preview.
 * @param {Asset[]} [args.reusedAssets] List the stored assets referred to are added to.
 * @returns {Promise<PreparedEntryFiles>} Prepared data.
 */
export const prepareEntryFiles = async ({
  draft,
  fileDrafts,
  slugs,
  recreate,
  dryRun = false,
  reusedAssets,
}) => {
  const { collection, originalEntry } = draft;
  const main = await prepareSavingEntryData({ draft, slugs, dryRun, reusedAssets });
  /** @type {PreparedEntryData[]} */
  const companions = [];

  // eslint-disable-next-line no-restricted-syntax
  for (const fileDraft of fileDrafts) {
    companions.push(
      // One after another, for a file added to more than one of them to be saved once
      // eslint-disable-next-line no-await-in-loop
      await prepareSavingEntryData({
        draft: fileDraft,
        // A companion file has no canonical slug
        slugs: { ...getCompanionSlugs({ draft, slugs }), canonicalSlug: undefined },
        dryRun,
        reusedAssets,
        priorSavingAssets: [main, ...companions].flatMap(({ savingAssets }) => savingAssets),
      }),
    );
  }

  if (draft.isNew || recreate || !originalEntry) {
    return { main, companions };
  }

  const storedEntries = getStoredCompanionEntries(draft);

  /**
   * Get an entry with the paths its files are saved to.
   * @param {Entry} entry Entry as it is stored now.
   * @param {PreparedEntryData} prepared Prepared data.
   * @returns {Entry} Entry.
   */
  const getPlannedEntry = (entry, { localizedEntryMap }) => ({
    ...entry,
    locales: /** @type {Entry['locales']} */ (localizedEntryMap),
  });

  const assetMovePlan = planEntryAssetMoves({
    collection,
    originalEntry,
    savingEntry: getPlannedEntry(originalEntry, main),
    // The files added to the entry, and the entry files themselves
    takenPaths: new Set(
      [main, ...companions].flatMap(({ changes, localizedEntryMap }) =>
        [...changes, ...Object.values(localizedEntryMap)].map(({ path }) => path),
      ),
    ),
    companionMoves: fileDrafts.flatMap((fileDraft, index) =>
      fileDraft.originalEntry && !isDeleted(fileDraft, storedEntries)
        ? [
            {
              collection: fileDraft.collection,
              originalEntry: fileDraft.originalEntry,
              savingEntry: getPlannedEntry(fileDraft.originalEntry, companions[index]),
            },
          ]
        : [],
    ),
  });

  return { main, companions, assetMovePlan };
};

/**
 * Work out the file changes of the companion files saved along with the entry. They take the slugs
 * of the main file, and the event hooks, which are called for the main file, don’t see them.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {EntryDraft[]} args.fileDrafts Companion file drafts, from
 * {@link getCompanionDraftsToWrite}.
 * @param {EntrySlugVariants} args.slugs Slugs of the entry.
 * @param {PreparedEntryFiles} args.prepared Data from {@link prepareEntryFiles}.
 * @param {ImageReplacement[]} args.otherReplacements Images replaced in the other files.
 * @param {boolean} [args.dryRun] See {@link prepareEntryFiles}.
 * @param {(entry: Entry, fileDraft: EntryDraft) => Entry} [args.updateLinks] Function updating the
 * links in a companion file to the pages that go to another URL with the save.
 * @returns {Promise<{ changes: FileChange[], savingAssets: Asset[], savingEntries: Entry[] }>} File
 * changes, files to save and entries of the companion files.
 */
export const buildCompanionFileChanges = async ({
  draft,
  fileDrafts,
  slugs,
  prepared: { companions, assetMovePlan },
  otherReplacements,
  dryRun = false,
  updateLinks = (entry) => entry,
}) => {
  /** @type {FileChange[]} */
  const changes = [];
  /** @type {Asset[]} */
  const assets = [];
  /** @type {Entry[]} */
  const savingEntries = [];
  const existingEntries = draft.originalEntry ? getStoredCompanionEntries(draft) : [];

  // eslint-disable-next-line no-restricted-syntax
  for (const [index, fileDraft] of fileDrafts.entries()) {
    // eslint-disable-next-line no-await-in-loop
    const result = await createSavingEntryData({
      draft: fileDraft,
      // A companion file has no canonical slug
      slugs: { ...getCompanionSlugs({ draft, slugs }), canonicalSlug: undefined },
      // The main file being written anew doesn’t mean this one is gone
      recreate: isDeleted(fileDraft, existingEntries),
      runPreSave: false,
      dryRun,
      otherReplacements,
      prepared: companions[index],
      assetMovePlan,
      /**
       * Update the links in the companion file.
       * @param {Entry} entry Entry of the companion file.
       * @returns {Entry} Updated entry.
       */
      updateLinks: (entry) => updateLinks(entry, fileDraft),
    });

    const savingEntry = removeDisabledLocales(result.savingEntry);

    changes.push(...result.changes);
    assets.push(...result.savingAssets);
    savingEntries.push(savingEntry);

    changes.push(...getDraftAssetMetadataChanges({ draft: fileDraft, changes, savingEntry }));
  }

  return { changes, savingAssets: assets, savingEntries };
};
