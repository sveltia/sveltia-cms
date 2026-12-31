import equal from 'fast-deep-equal';

import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import {
  getEntryDirPath,
  getSharedEntryFileName,
  isDescendantPath,
} from '$lib/services/contents/collection/nested';
import { hasLocalizedSlugs } from '$lib/services/contents/collection/slug';
import { rewriteEntryAssetReferences } from '$lib/services/contents/draft/save/asset-references';
import {
  buildEntryFileChanges,
  resolveCacheDB,
} from '$lib/services/contents/draft/save/file-changes';
import {
  fillCanonicalSlug,
  getContentDateTimeParts,
} from '$lib/services/contents/entry/canonical-slug';
import { createSyntheticDraft } from '$lib/services/contents/entry/changes';
import { mapEntryContent } from '$lib/services/contents/entry/locales';
import { recordSitePaths } from '$lib/services/contents/entry/path-records';
import { getEntryLocaleFile } from '$lib/services/contents/entry/paths';
import { collectRenameTargets } from '$lib/services/contents/entry/relations/cascade/update';
import { resolveFileConfig } from '$lib/services/contents/file/config';
import { getBaseName } from '$lib/services/utils/file';

/**
 * @import { IndexedDB } from '@sveltia/utils/storage';
 * @import {
 * Entry,
 * FileChange,
 * FileState,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * LocalizedEntry,
 * SavingEntryUpdater,
 * } from '$lib/types/private';
 * @import { EntryFilePlan } from '$lib/services/contents/draft/save/file-changes';
 */

/**
 * Folder an entry is being moved out of and into, in one locale.
 * @typedef {object} DirMove
 * @property {string} oldDir Folder the entry has been stored in.
 * @property {string} newDir Folder the entry is going to.
 */

/**
 * Swap the old folder path for the new one within a sub path.
 * @param {string} subPath Sub path below the old folder.
 * @param {DirMove} move Folder move.
 * @returns {string} Sub path below the new folder.
 */
const moveSubPath = (subPath, { oldDir, newDir }) => {
  const restPath = subPath.slice(oldDir.length + 1);

  return newDir ? `${newDir}/${restPath}` : restPath;
};

/**
 * Rewrite an entry’s file paths and slugs for its new location. The folders can go by a different
 * name in each locale, so each locale’s file is moved on its own, from and to the folder the moved
 * ancestor has in that locale. A file that isn’t stored below the ancestor’s folder in its locale
 * is left where it is.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry to be moved.
 * @param {DirMove} args.dirMove Folder move in the default locale.
 * @param {Record<InternalLocaleCode, DirMove>} args.localeDirMoves Folder move in each locale.
 * @returns {Entry | undefined} Moved entry, or `undefined` if none of its files moves. The original
 * is left untouched.
 * @see https://github.com/sveltia/sveltia-cms/issues/962
 */
const moveEntry = ({ entry, dirMove, localeDirMoves }) => {
  const { subPath } = entry;
  const newSubPath = moveSubPath(subPath, dirMove);
  let moved = false;

  const locales = Object.fromEntries(
    Object.entries(entry.locales).map(([locale, localizedEntry]) => {
      const { slug, path } = localizedEntry;
      const localeDirMove = localeDirMoves[locale];

      // A locale that was disabled leaves the entry with a path but no slug to move
      if (!slug || !isDescendantPath(localeDirMove.oldDir, slug)) {
        return [locale, localizedEntry];
      }

      const newLocaleSubPath = moveSubPath(slug, localeDirMove);

      // The folder may keep its name in this locale while it’s renamed in another
      if (newLocaleSubPath === slug) {
        return [locale, localizedEntry];
      }

      // Swap the old sub path for the new one within the full file path, leaving the collection
      // folder, any locale folder and the file extension in place
      const index = path.lastIndexOf(slug);

      /* v8 ignore next */
      if (index === -1) {
        return [locale, localizedEntry];
      }

      moved = true;

      return [
        locale,
        {
          ...localizedEntry,
          slug: newLocaleSubPath,
          path: `${path.slice(0, index)}${newLocaleSubPath}${path.slice(index + slug.length)}`,
        },
      ];
    }),
  );

  if (!moved) {
    return undefined;
  }

  return { ...entry, slug: newSubPath, subPath: newSubPath, locales };
};

/**
 * Refresh the canonical slug of a moved entry. Among nested entries with localized slugs, the
 * localized files are linked by the default locale’s sub path, which has just changed, so each file
 * gets the new one, or the link would go stale and stop matching the entry’s own location.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {Entry} args.entry Moved entry.
 * @returns {Entry} Entry with the canonical slug updated in every locale that has content. The
 * given entry is returned as is when the slugs aren’t localized, because the canonical slug is
 * then not maintained by the CMS.
 * @see https://github.com/sveltia/sveltia-cms/issues/962
 */
export const updateCanonicalSlug = ({ collection, entry }) => {
  if (!hasLocalizedSlugs(collection)) {
    return entry;
  }

  const {
    _i18n: {
      defaultLocale,
      canonicalSlug: { key, value: template },
    },
  } = collection;

  const { subPath, locales } = entry;
  const defaultContent = locales[defaultLocale]?.content ?? {};
  const { fields } = /** @type {InternalEntryCollection} */ (collection);

  const canonicalSlug = fillCanonicalSlug({
    template,
    slug: subPath,
    options: {
      collection: /** @type {InternalEntryCollection} */ (collection),
      locale: defaultLocale,
      content: defaultContent,
      // As on save, the date/time tags are filled from the entry’s own date
      dateTimeParts: getContentDateTimeParts({
        fields,
        /**
         * Get the content of the default locale.
         * @returns {FlattenedEntryContent} Content.
         */
        getContent: () => defaultContent,
        locale: defaultLocale,
      }),
      isIndexFile: isCollectionIndexFile(collection, entry),
    },
  });

  // Copy the content, which is shared with the entry in the store
  return mapEntryContent(entry, ({ localizedEntry: { content } }) => ({
    ...content,
    [key]: canonicalSlug,
  }));
};

/**
 * Build the `move` file changes for one entry that’s being relocated along with its ancestor.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {Entry} args.originalEntry Entry as it is stored now.
 * @param {Entry} args.movedEntry Same entry with its new paths.
 * @param {any} args.draft Synthetic draft used for serialization.
 * @param {IndexedDB} [args.cacheDB] File cache database, when available.
 * @param {boolean} [args.dryRun] Whether the changes are only looked at.
 * @param {Map<string, FileState>} [args.fileStates] See {@link buildEntryFileChanges}.
 * @returns {Promise<FileChange[]>} Changes, one per file the entry occupies: a `move` for a file
 * that goes elsewhere, or an `update` for one that stays put but has its canonical slug refreshed.
 * @see https://github.com/sveltia/sveltia-cms/issues/984
 */
const buildMoveChanges = async ({
  collection,
  originalEntry,
  movedEntry,
  draft,
  cacheDB,
  dryRun,
  fileStates,
}) => {
  const { defaultLocale } = collection._i18n;

  return buildEntryFileChanges({
    draft,
    config: collection,
    _file: resolveFileConfig({ collection, isIndexFile: draft.isIndexFile }),
    entry: movedEntry,
    cacheDB,
    dryRun,
    fileStates,
    /**
     * Plan the change to a file of the entry.
     * @param {InternalLocaleCode} [locale] Locale of the file, or `undefined` for the single file.
     * @returns {EntryFilePlan | undefined} Planned change.
     */
    planChange: (locale) => {
      if (locale === undefined) {
        // The default locale can be missing from a single-file i18n entry; another locale then
        // has the same path
        const { path: previousPath } = /** @type {LocalizedEntry} */ (
          getEntryLocaleFile(originalEntry, { defaultLocale })
        );

        const { slug, path } = /** @type {LocalizedEntry} */ (
          getEntryLocaleFile(movedEntry, { defaultLocale })
        );

        return { action: 'move', slug, path, previousPath, currentPath: previousPath };
      }

      const localizedEntry = movedEntry.locales[locale];

      if (!localizedEntry?.content) {
        return undefined;
      }

      const originalLocalizedEntry = originalEntry.locales[locale];
      const { path: previousPath } = originalLocalizedEntry;
      const moved = previousPath !== localizedEntry.path;

      // The file stays where it is when the folder isn’t localized the same way in this locale.
      // It still has to be rewritten if its canonical slug has been refreshed, though, or it would
      // no longer link to the files that have moved and the entry would fall apart on reload
      if (!moved && equal(localizedEntry.content, originalLocalizedEntry.content)) {
        return undefined;
      }

      return {
        action: moved ? 'move' : 'update',
        slug: localizedEntry.slug,
        path: localizedEntry.path,
        previousPath: moved ? previousPath : undefined,
        currentPath: previousPath,
      };
    },
  });
};

/**
 * Entries below a nested entry being moved, and how they move along with it.
 * @typedef {object} NestedMovePlan
 * @property {Entry[]} descendants Entries below the moved one, as stored. Empty if there’s nothing
 * to move.
 * @property {(entry: Entry) => Entry | undefined} relocate Function giving a version of one of the
 * entries its new location. It returns `undefined` if none of its files moves.
 */

/**
 * Find the entries that move along with a nested entry, and where they go. See
 * {@link buildNestedMoveChanges}.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the moved entry.
 * @param {Entry} [args.originalEntry] Moved entry as it was before the save.
 * @param {Entry} args.savingEntry Moved entry being saved.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] Function listing the entries to
 * look into in the collection, the published ones by default.
 * @returns {NestedMovePlan} Plan.
 */
export const planNestedMoves = ({
  collection,
  originalEntry,
  savingEntry,
  getEntries = getEntriesByCollection,
}) => {
  /** @type {NestedMovePlan} */
  const noMoves = {
    descendants: [],
    /**
     * Move nothing.
     * @returns {undefined} Nothing.
     */
    relocate: () => undefined,
  };

  const indexFileName = getSharedEntryFileName(collection);

  // An entry only owns its folder when it’s stored as the index file that names every entry in the
  // `subfolders` mode. Otherwise it’s a regular file sharing the folder with its siblings and with
  // whatever is below, none of which moves with it
  if (!originalEntry || !indexFileName || getBaseName(originalEntry.subPath) !== indexFileName) {
    return noMoves;
  }

  const oldDirPath = getEntryDirPath(originalEntry.subPath);
  const newDirPath = getEntryDirPath(savingEntry.subPath);

  // A folder can’t be moved into itself; the path editor rejects that before the save
  if (!oldDirPath || isDescendantPath(oldDirPath, newDirPath)) {
    return noMoves;
  }

  const descendants = getEntries(collection.name).filter(
    (entry) => entry.id !== originalEntry.id && isDescendantPath(oldDirPath, entry.subPath),
  );

  if (!descendants.length) {
    return noMoves;
  }

  const {
    _i18n: { allLocales },
  } = /** @type {InternalEntryCollection} */ (collection);

  /** @type {DirMove} */
  const dirMove = { oldDir: oldDirPath, newDir: newDirPath };

  // With localized slugs, the ancestor’s folder goes by a different name in each locale, and so
  // does its destination. A locale the ancestor doesn’t have, or is only getting now, falls back to
  // the default locale’s folder on that side
  const localeDirMoves = Object.fromEntries(
    allLocales.map((locale) => [
      locale,
      {
        oldDir: getEntryDirPath(originalEntry.locales[locale]?.slug ?? '') || oldDirPath,
        newDir: getEntryDirPath(savingEntry.locales[locale]?.slug ?? '') || newDirPath,
      },
    ]),
  );

  return {
    descendants,
    /**
     * Give an entry its new location.
     * @param {Entry} entry Entry.
     * @returns {Entry | undefined} Moved entry.
     */
    relocate: (entry) => {
      const movedEntry = moveEntry({ entry, dirMove, localeDirMoves });

      return movedEntry ? updateCanonicalSlug({ collection, entry: movedEntry }) : undefined;
    },
  };
};

/**
 * Build the file changes that move the whole subtree of a nested entry along with the
 * entry itself. In the `subfolders` mode, an entry stored as the index file owns the folder it’s
 * stored in, so relocating it with the path editor has to take everything below that folder with
 * it, or the descendants would be orphaned in a folder that no longer has an entry of its own.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection of the moved entry.
 * @param {Entry} [args.originalEntry] Moved entry as it was before the save. `undefined` for a new
 * entry, which has nothing below it yet.
 * @param {Entry} args.savingEntry Moved entry being saved.
 * @param {SavingEntryUpdater} [args.updateEntry] Function to make other changes to an entry below
 * the moved one that belong to the same commit.
 * @param {Entry[]} [args.updatedEntries] Entries with the references to the renamed entry already
 * updated, and `updateEntry` already applied, as returned by `buildCascadeChanges()`. An entry
 * below the moved one is moved from that version rather than the stored one, so its move holds the
 * new references; the caller has to leave out the cascade’s own change to it. Without the option,
 * the references are worked out here, e.g. to reproduce the files of a save.
 * @param {IndexedDB} [args.cacheDB] Pre-opened file-cache database to reuse.
 * @param {boolean} [args.recordRedirects] Whether to record the previous paths of the moved entries
 * on the live site in their `aliases`. `false` reproduces the files earlier versions of the CMS
 * wrote.
 * @param {boolean} [args.dryRun] Whether the changes are only looked at, so nothing remembered
 * about the files is changed.
 * @param {(collectionName: string) => Entry[]} [args.getEntries] See {@link planNestedMoves}.
 * @param {Map<string, FileState>} [args.fileStates] See {@link buildEntryFileChanges}.
 * @returns {Promise<{ changes: FileChange[], savingEntries: Entry[] }>} Collected changes and the
 * entries to be saved.
 * @see https://decapcms.org/docs/collection-nested/
 */
export const buildNestedMoveChanges = async ({
  collection,
  originalEntry,
  savingEntry,
  updateEntry = async (entry) => entry,
  updatedEntries,
  cacheDB,
  recordRedirects = true,
  dryRun,
  getEntries,
  fileStates,
}) => {
  /** @type {{ changes: FileChange[], savingEntries: Entry[] }} */
  const noChanges = { changes: [], savingEntries: [] };
  const moveArgs = { collection, originalEntry, savingEntry, getEntries };
  const { descendants, relocate } = planNestedMoves(moveArgs);

  if (!descendants.length) {
    return noChanges;
  }

  // The entries below referring to the renamed one are moved with the references updated
  const updated = new Map(updatedEntries?.map((entry) => [entry.id, entry]));

  const referencing = new Map(
    updatedEntries ? [] : collectRenameTargets(moveArgs).map(({ entry }) => [entry.id, entry]),
  );

  const movedEntries = (
    await Promise.all(
      descendants.map(async (entry) => {
        const movedEntry = relocate(
          // Before the move, as a relative path to an asset depends on where the entry is
          updated.get(entry.id) ??
            (await updateEntry(referencing.get(entry.id) ?? entry, collection)),
        );

        if (!movedEntry) {
          return [];
        }

        const isIndexFile = isCollectionIndexFile(collection, entry);

        // The references to the entry’s own assets by an absolute path filled with its slug, e.g.
        // `/blog/{{slug}}/images/photo.jpg`, follow the entry
        const rewrittenEntry = await rewriteEntryAssetReferences({
          collection,
          originalEntry: entry,
          savingEntry: movedEntry,
        });

        return [
          {
            originalEntry: entry,
            movedEntry: recordSitePaths({
              collection,
              isIndexFile,
              originalEntry: entry,
              entry: rewrittenEntry,
              recordRedirects,
            }),
          },
        ];
      }),
    )
  ).flat();

  // Nothing moves when the folder keeps its name in every locale
  if (!movedEntries.length) {
    return noChanges;
  }

  const db = resolveCacheDB(cacheDB);
  const draft = createSyntheticDraft({ collection });

  const perEntryChanges = await Promise.all(
    movedEntries.map(({ originalEntry: source, movedEntry }) =>
      buildMoveChanges({
        collection,
        originalEntry: source,
        movedEntry,
        draft,
        cacheDB: db,
        dryRun,
        fileStates,
      }),
    ),
  );

  return {
    changes: perEntryChanges.flat(),
    savingEntries: movedEntries.map(({ movedEntry }) => movedEntry),
  };
};
