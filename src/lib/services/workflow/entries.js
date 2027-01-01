import { generateUUID } from '@sveltia/utils/crypto';

import { parseAssetFileInfo } from '$lib/services/backends/git/shared/parse-files';
import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { createFileList } from '$lib/services/backends/process';
import { isInRootDir } from '$lib/services/backends/root-dir';
import { allEntries, findEntryByPaths } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { isCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import {
  getEntriesByCollection,
  getEntriesInCollectionFolder,
  matchesCollectionFilter,
} from '$lib/services/contents/collection/entries';
import { getCollectionFileEntry } from '$lib/services/contents/collection/files';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { extractPathInfo, prepareEntries } from '$lib/services/contents/file/process';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { usesMultiFileStructure } from '$lib/services/contents/i18n/config';
import { getChangedPaths } from '$lib/services/utils/file-changes';
import { parseBranchName } from '$lib/services/workflow/branch';
import {
  getCompanionFileVersions,
  readCompanionFiles,
} from '$lib/services/workflow/companion-files';
import { isCompanionListable } from '$lib/services/workflow/companion-listing';
import { getUpstreamBranchName } from '$lib/services/workflow/forks';
import { getUnchangedLocales } from '$lib/services/workflow/unchanged-locales';

/**
 * @import {
 * Asset,
 * BaseEntryListItem,
 * BaseFileListItemProps,
 * CompanionEntry,
 * CompanionFileVersion,
 * Entry,
 * InternalEntryCollection,
 * EntryFolderInfo,
 * LocalizedEntry,
 * WorkflowStatus,
 * UnpublishedEntry,
 * WorkflowChangedFile,
 * UnpublishedEntryProps,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

/**
 * Get the given entry collection, which is known to exist.
 * @param {string} name Collection name.
 * @returns {InternalEntryCollection} Collection.
 */
const getEntryCollection = (name) => /** @type {InternalEntryCollection} */ (getCollection(name));

/**
 * Assign the given entry file to the given collection if its path is in one of the collection’s
 * folders. Collections can share a folder and tell their entries apart with the `filter` option,
 * but the file list assigns a file to the first of them only, so a file of the collection a pull
 * request was opened for may come with the folder of another one.
 * @param {BaseEntryListItem} file Entry file.
 * @param {string} collectionName Collection name.
 * @returns {BaseEntryListItem} Entry file, with the collection’s folder if the path is in it.
 * @see https://github.com/sveltia/sveltia-cms/issues/1149
 */
export const assignToCollection = (file, collectionName) => {
  if (file.folder.collectionName === collectionName) {
    return file;
  }

  const folder = getEntryFoldersByPath(file.path).find(
    (candidate) => candidate.collectionName === collectionName,
  );

  return folder ? { ...file, folder } : file;
};

/**
 * Find the folder of another collection an entry parsed for the given collection belongs to: an
 * entry the collection’s `filter` option excludes, in a folder it shares with a collection whose
 * filter the entry passes. That’s an entry of the other collection committed along with the entry
 * the pull request was opened for, such as one created from a Relation field.
 * @param {Entry} entry Entry.
 * @param {string} collectionName Name of the collection the entry was parsed for.
 * @returns {EntryFolderInfo | undefined} Folder of the other collection, if any.
 */
export const findOtherCollectionFolder = (entry, collectionName) => {
  const otherFolders = getEntryFoldersByPath(getEntryPaths(entry)[0]).filter(
    (folder) => folder.collectionName !== collectionName,
  );

  if (!otherFolders.length) {
    return undefined;
  }

  // Both collections exist, as the entry was parsed from a file in their folders
  if (matchesCollectionFilter(getEntryCollection(collectionName), entry)) {
    return undefined;
  }

  return otherFolders.find((folder) =>
    matchesCollectionFilter(getEntryCollection(folder.collectionName), entry),
  );
};

/**
 * Get the key that links the localized files of an entry with the multi-file i18n structure, as
 * {@link prepareEntries} does: the canonical slug if one of the files has it, or the sub path.
 * @param {Entry} entry Entry.
 * @param {string} canonicalSlugKey Property name of the canonical slug.
 * @returns {string} Key.
 */
const getLinkingKey = (entry, canonicalSlugKey) =>
  Object.values(entry.locales)
    .map(({ content }) => content[canonicalSlugKey])
    .find((value) => typeof value === 'string') ?? entry.subPath;

/**
 * Find the published version of an entry parsed from a pull request.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry parsed from the pull request.
 * @param {string[]} args.previousPaths File paths the pull request renamed the entry from.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name.
 * @returns {Entry | undefined} Published entry.
 */
const findPublishedEntry = ({ entry, previousPaths, collectionName, fileName }) => {
  // `allEntries` holds the version currently on the configured branch
  const publishedEntry = findEntryByPaths(new Set([...getEntryPaths(entry), ...previousPaths]));

  if (publishedEntry) {
    return publishedEntry;
  }

  // A locale turned on for the entry adds a file the published version doesn’t have, so a pull
  // request carrying only that file shares no path with it. Link the files the way the entry list
  // does instead: a collection file by its name, and an entry by its canonical slug or sub path
  if (fileName) {
    return getCollectionFileEntry(collectionName, fileName);
  }

  const collection = getCollection(collectionName);

  // Other structures keep every locale in the same file, which a path always finds
  if (!collection || !usesMultiFileStructure(collection._i18n.structureMap)) {
    return undefined;
  }

  const canonicalSlugKey = collection._i18n.canonicalSlug.key;
  const linkingKey = getLinkingKey(entry, canonicalSlugKey);

  return getEntriesByCollection(collectionName).find(
    (published) => getLinkingKey(published, canonicalSlugKey) === linkingKey,
  );
};

/**
 * Get the name of the collection the file list assigns the given entry file to: the first one with
 * the file in its folder.
 * @param {string} path File path.
 * @returns {string | undefined} Collection name.
 */
const getLoadedCollectionName = (path) => getEntryFoldersByPath(path)[0]?.collectionName;

/**
 * Find the published entries the given entry file joins once merged. With the multi-file i18n
 * structure, files are linked by their canonical slug or sub path. Only the files of one collection
 * are linked with each other: the one the file list assigns them to, which isn’t necessarily the
 * one showing them, as collections can share a folder or have one in the other’s.
 * @param {LocalizedEntry} file Localized entry of the file.
 * @returns {Entry[]} Entries. There’s more than one if they share a canonical slug by mistake.
 */
const findLinkedEntries = ({ path, content }) => {
  const collectionName = getLoadedCollectionName(path);
  const collection = collectionName ? getCollection(collectionName) : undefined;

  // A collection file is identified by its name, and other structures have one file per entry
  if (
    !collectionName ||
    collection?._type !== 'entry' ||
    !collection._i18n?.i18nEnabled ||
    !usesMultiFileStructure(collection._i18n.structureMap)
  ) {
    return [];
  }

  const {
    _file: { fullPathRegEx },
    _i18n: {
      defaultLocale,
      canonicalSlug: { key: canonicalSlugKey },
    },
  } = collection;

  const canonicalSlug = content[canonicalSlugKey];

  const linkingKey =
    typeof canonicalSlug === 'string'
      ? canonicalSlug
      : extractPathInfo({
          file: /** @type {BaseEntryListItem} */ ({ path, folder: {} }),
          fullPathRegEx,
          defaultLocale,
          isMultiFileStructure: true,
        }).subPath;

  return getEntriesInCollectionFolder(collectionName).filter(
    (entry) =>
      getLinkingKey(entry, canonicalSlugKey) === linkingKey &&
      getLoadedCollectionName(getEntryPaths(entry)[0]) === collectionName,
  );
};

/**
 * Find the added or changed files of the given entries that end up with other files than they’re
 * shown with. A file claiming the canonical slug or sub path of a published entry joins that entry
 * once merged: see {@link findLinkedEntries}. That’s refused in two cases: the file is shown along
 * with unchanged files of another published entry; or the entry it joins keeps a file in the same
 * locale, while the pull request looks like an edit of that entry, as it shows or changes some of
 * its files.
 *
 * Otherwise an entry with nothing but files of the pull request is let through, as all of it is
 * reviewed, and the CMS itself can give two entries the same canonical slug if the path doesn’t
 * have the slug. So is a file with a canonical slug no published entry has.
 * @param {Entry[]} shownEntries Entries the Review dialog shows.
 * @param {WorkflowChangedFile[]} files Files the pull request changes.
 * @returns {Set<string>} File paths.
 */
export const findWronglyLinkedPaths = (shownEntries, files) => {
  const changedPaths = new Set(getChangedPaths(files));

  return new Set(
    shownEntries.flatMap((entry) => {
      // Published entry whose unchanged files are shown, if any
      const shownId = findEntryByPaths(
        getEntryPaths(entry).filter((path) => !changedPaths.has(path)),
      )?.id;

      return Object.entries(entry.locales).flatMap(([locale, localizedEntry]) => {
        const { path } = localizedEntry;
        const linkedEntries = changedPaths.has(path) ? findLinkedEntries(localizedEntry) : [];

        const editedEntries = linkedEntries.filter((linkedEntry) =>
          shownId
            ? linkedEntry.id === shownId
            : getEntryPaths(linkedEntry).some((linkedPath) => changedPaths.has(linkedPath)),
        );

        const refused =
          (shownId && linkedEntries.length && !editedEntries.length) ||
          editedEntries.some(
            (linkedEntry) => getUnchangedLocales(linkedEntry, changedPaths)[locale],
          );

        return refused ? [path] : [];
      });
    }),
  );
};

/**
 * Fill in the parts of an unpublished entry that the pull request doesn’t carry. With the
 * multi-file i18n structure, an entry is spread over one file per locale and only the changed ones
 * are committed, so the rest have to come from the published version. Without them the editor shows
 * the untouched locales as disabled, and an entry whose default locale file isn’t in the pull
 * request has no slug of its own, because that’s read from that file alone.
 * A published file the pull request changes is never filled in: see {@link getUnchangedLocales}.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry parsed from the pull request.
 * @param {string[]} args.previousPaths File paths the pull request renamed the entry from.
 * @param {Set<string>} args.changedPaths File paths the pull request adds, changes, deletes or
 * renames, including those a file is renamed from.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name.
 * @param {Entry} [args.publishedEntry] Published version of the entry, if already known. Looked up
 * otherwise.
 * @returns {Entry} Entry with the unchanged locales merged in.
 */
export const completeEntry = ({
  entry,
  previousPaths,
  changedPaths,
  collectionName,
  fileName,
  publishedEntry = findPublishedEntry({ entry, previousPaths, collectionName, fileName }),
}) => {
  if (!publishedEntry) {
    return entry;
  }

  // The published files the pull request leaves in place
  const publishedLocales = getUnchangedLocales(publishedEntry, changedPaths);
  // The entry’s slug is the one in the default locale. With localized slugs, a pull request can
  // rename the file of another locale alone, whose slug mustn’t become the entry’s own
  const defaultLocale = getCollection(collectionName)?._i18n.defaultLocale ?? '_default';
  const keepsDefaultFile = !entry.locales[defaultLocale] && !!publishedLocales[defaultLocale];
  // The pull request’s own slug is authoritative if it renames the entry. Otherwise the published
  // entry is: the slug may have come from a non-default locale file here too
  const renamed = !!previousPaths.length && !!entry.slug && !keepsDefaultFile;

  return {
    ...publishedEntry,
    ...entry,
    // The pull request wins for the locales it carries; the others stay as published, unless it
    // changes or deletes their files
    locales: { ...publishedLocales, ...entry.locales },
    slug: renamed ? entry.slug : publishedEntry.slug,
    subPath: renamed ? entry.subPath : publishedEntry.subPath,
  };
};

/**
 * Parse the entries of other collections that ride along in a pull request: those created or
 * edited from a Relation field of the entry the pull request was opened for, and committed with it.
 * A new entry is one the configured branch doesn’t have yet, in a collection the CMS can create
 * entries in. An existing one is changed in the pull request; its unchanged locales come from the
 * published version, whose ID it keeps. That’s also how the CMS rewrites another entry along with
 * the entry, e.g. to update a reference to it on a rename, so such an entry is listed as edited
 * too.
 * A file of a file collection, which a Relation field can’t add to or edit, or of a collection the
 * CMS can’t write to that way, isn’t one of them: such a file is left for the publish check to
 * refuse.
 * @param {BaseEntryListItem[]} entryFiles Entry files in the pull request, with their text.
 * @param {string} collectionName Name of the collection the pull request was opened for.
 * @param {Set<string>} changedPaths File paths the pull request changes: see
 * {@link completeEntry}.
 * @returns {Promise<CompanionEntry[]>} Entries.
 */
const parseCompanions = async (entryFiles, collectionName, changedPaths) => {
  /**
   * Check whether the CMS can create an entry in the given collection.
   * @param {string} name Collection name.
   * @returns {boolean} Result.
   */
  const isCreatable = (name) => getEntryCollection(name).create !== false;

  // Neither kind can be in a collection the CMS can’t write to, so its files aren’t parsed at all
  const files = entryFiles.filter(
    ({ folder, text }) =>
      folder.collectionName !== collectionName &&
      folder.fileName === undefined &&
      text !== undefined &&
      isCompanionListable(folder.collectionName),
  );

  const results = await Promise.all(
    [...Map.groupBy(files, ({ folder }) => folder.collectionName)].map(
      async ([companionCollectionName, companionFiles]) =>
        (await prepareEntries(companionFiles)).entries.flatMap((entry) => {
          const publishedEntry = findPublishedEntry({
            entry,
            previousPaths: [],
            collectionName: companionCollectionName,
          });

          if (!publishedEntry) {
            return isCreatable(companionCollectionName)
              ? [{ collectionName: companionCollectionName, entry }]
              : [];
          }

          if (!isCompanionListable(companionCollectionName, publishedEntry)) {
            return [];
          }

          return [
            {
              collectionName: companionCollectionName,
              entry: {
                ...completeEntry({
                  entry,
                  previousPaths: [],
                  changedPaths,
                  collectionName: companionCollectionName,
                  publishedEntry,
                }),
                id: publishedEntry.id,
              },
              edited: true,
            },
          ];
        }),
    ),
  );

  return results.flat();
};

/**
 * Pick the entries a pull request was opened for out of those parsed from the files of its
 * collection. Renaming or deleting an entry rewrites the other entries of the collection that
 * reference it, in a collection with a Relation field pointing at itself, and moving an entry of a
 * nested collection moves the entries below it along. Those files are committed to the same branch,
 * but they belong to the entries the CMS rewrote, which are published as they were written and
 * aren’t listed: the publish check accounts for them. The branch name tells the entry apart, as it
 * carries the slug the entry had when the pull request was opened, either its published one or the
 * one it’s saved with; a new entry, which no other entry can reference yet, is the branch’s as
 * well. An entry renamed again after the pull request was opened matches neither, so if nothing
 * else does, the entry the pull request renamed is taken, the one highest up the tree if the
 * entries below it moved along. Otherwise a pull request that vacates a path of the collection
 * deletes the entry, which has no file left to parse, while one that doesn’t keeps every entry, so
 * it doesn’t vanish from the board.
 * @param {object} args Arguments.
 * @param {Entry[]} args.entries Entries parsed from the pull request.
 * @param {string} args.slug Entry slug, or collection file name, the branch name carries.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {string[]} args.previousPaths Paths of the collection’s entry files the pull request
 * renames or deletes.
 * @returns {Entry[]} Entries of the pull request.
 */
const findOwnEntries = ({ entries, slug, pullRequest, previousPaths: vacatedPaths }) => {
  const renames = new Map(
    pullRequest.files.flatMap(({ path, previousPath }) =>
      previousPath ? [[path, previousPath]] : [],
    ),
  );

  const candidates = entries.map((entry) => {
    const paths = getEntryPaths(entry);
    const previousPaths = paths.flatMap((path) => renames.get(path) ?? []);

    const publishedEntry =
      findEntryByPaths(paths) ??
      (previousPaths.length ? findEntryByPaths(previousPaths) : undefined);

    return { entry, publishedEntry, renamed: !!previousPaths.length };
  });

  const ownEntries = candidates
    .filter(
      ({ entry, publishedEntry }) =>
        !publishedEntry || entry.slug === slug || publishedEntry.slug === slug,
    )
    .map(({ entry }) => entry);

  if (ownEntries.length) {
    return ownEntries;
  }

  if (!vacatedPaths.length) {
    return entries;
  }

  /**
   * Get the depth of the given entry in its collection.
   * @param {Entry} entry Entry.
   * @returns {number} Number of path segments in its sub path.
   */
  const getDepth = (entry) => entry.subPath.split('/').length;

  const [movedEntry] = candidates
    .filter(({ renamed }) => renamed)
    .map(({ entry }) => entry)
    .sort((a, b) => getDepth(a) - getDepth(b));

  return movedEntry ? [movedEntry] : [];
};

/**
 * Add the published entries whose companion files the pull request changes to those its main files
 * stand for. Without a main file of its own entry, the files of the collection the pull request
 * holds, if any, are rewrites made along with it, so only the new ones are kept.
 * @param {object} args Arguments.
 * @param {Entry[]} args.ownEntries Entries the main files stand for.
 * @param {Entry[]} args.mainEntries Published entries whose companion files the pull request
 * changes.
 * @param {string} args.slug Entry slug the branch name carries.
 * @param {string[]} args.previousPaths Paths of the collection’s entry files the pull request
 * renames or deletes.
 * @returns {Entry[]} Entries of the pull request.
 */
const addCompanionFileOwners = ({ ownEntries, mainEntries, slug, previousPaths }) => {
  const vacated = new Set(previousPaths);

  // An entry whose own file is removed or renamed is dealt with by that file
  const owners = mainEntries.filter(
    (entry) => !getEntryPaths(entry).some((path) => vacated.has(path)),
  );

  const branchOwners = owners.filter((entry) => entry.slug === slug);

  if (
    branchOwners.length &&
    !ownEntries.some(
      (entry) => entry.slug === slug || findEntryByPaths(getEntryPaths(entry))?.slug === slug,
    )
  ) {
    return [...branchOwners, ...ownEntries.filter((e) => !findEntryByPaths(getEntryPaths(e)))];
  }

  // A branch named otherwise, e.g. by another CMS
  return ownEntries.length || previousPaths.length ? ownEntries : owners;
};

/**
 * Contents of one or more pull requests.
 * @typedef {object} PullRequestContents
 * @property {UnpublishedEntry[]} entries Unpublished entries.
 * @property {Asset[]} assets Assets committed along with the entries. These only exist on the
 * workflow branch until the entries are published.
 */

/**
 * Create the workflow properties of an unpublished entry, which tie it to its pull request.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest} args.pullRequest Pull request holding the entry.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {string[]} [args.previousPaths] Paths the entry occupied before the pull request.
 * @param {CompanionEntry[]} [args.companions] New entries of other collections in the pull request.
 * @param {CompanionFileVersion[]} [args.companionFiles] Versions of the companion files of the
 * entry the pull request holds.
 * @returns {UnpublishedEntryProps} Properties.
 */
export const createUnpublishedEntryProps = ({
  pullRequest,
  collectionName,
  fileName,
  previousPaths,
  companions = [],
  companionFiles = [],
}) => ({
  pullRequest,
  status: pullRequest.status,
  collectionName,
  fileName,
  previousPaths,
  ...(companions.length ? { companions } : {}),
  ...(companionFiles.length ? { companionFiles } : {}),
});

/**
 * Get the entry files the given pull request vacates. Editing the slug renames the entry file, so
 * the path it came from is kept, for the entry list to still match the draft with its published
 * counterpart. Both backends report a rename with the old path, and a file the pull request simply
 * deleted counts too.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} collectionName Name of the collection the branch is named after.
 * @returns {BaseEntryListItem[]} Vacated files of the collection.
 */
const getVacatedEntryFiles = (pullRequest, collectionName) => {
  const vacatedPaths = pullRequest.files.flatMap(({ path, deleted, previousPath }) => {
    if (previousPath) {
      return [previousPath];
    }

    return deleted ? [path] : [];
  });

  if (!vacatedPaths.length) {
    return [];
  }

  return createFileList(vacatedPaths.map((path) => toFileListItem(path)))
    .entryFiles.map((file) => assignToCollection(file, collectionName))
    .filter(({ folder }) => folder.collectionName === collectionName);
};

/**
 * Get the parsed entries to be handed over to another collection sharing the folder, which the
 * collection’s filter excludes, so they’re parsed as entries committed along with the entry. The
 * entry the branch is named after stays, even if an edit took it out of the filter, and so do the
 * entries if none would be left, so the pull request doesn’t vanish from the board.
 * @param {object} args Arguments.
 * @param {Entry[]} args.parsedEntries Entries parsed from the files of the collection.
 * @param {string} args.slug Slug of the entry the branch is named after.
 * @param {string} args.collectionName Name of the collection the branch is named after.
 * @returns {{ entry: Entry, folder: EntryFolderInfo }[]} Entries, with the folder of the
 * collection each one goes to.
 */
const getHandedOverEntries = ({ parsedEntries, slug, collectionName }) => {
  const candidates = parsedEntries.flatMap((entry) => {
    const folder = entry.slug !== slug && findOtherCollectionFolder(entry, collectionName);

    return folder ? [{ entry, folder }] : [];
  });

  return candidates.length < parsedEntries.length ? candidates : [];
};

/**
 * Get the entries of a pull request that only removes entry files, which has nothing to parse, so
 * the published entries it touches are reused. When it deletes all of an entry’s files, it’s an
 * Unpublish, and the published content is what the list and the editor display while the removal
 * awaits publication. Otherwise it only deletes the files of locales turned off for the entry: it’s
 * an edit without those locales. The other files of the collection it may carry are those of the
 * entries a removal rewrites. A file the pull request changes but that couldn’t be read isn’t shown
 * as published either: see {@link completeEntry}. If no locale is left, the entry is listed as
 * being deleted, and publishing it is refused, as the file is still changed.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {string} args.collectionName Name of the collection the branch is named after.
 * @param {string} [args.fileName] Collection file name of the vacated files, if any.
 * @param {string[]} args.previousPaths Paths of the entry files the pull request vacates.
 * @param {Set<string>} args.changedPaths File paths the pull request changes: see
 * {@link completeEntry}.
 * @returns {UnpublishedEntry[]} Entries.
 */
const getRemovedEntries = ({
  pullRequest,
  collectionName,
  fileName,
  previousPaths,
  changedPaths,
}) => {
  const removedPaths = new Set(previousPaths);

  const removedEntries = previousPaths.length
    ? allEntries.current.filter((entry) =>
        Object.values(entry.locales).some(({ path }) => removedPaths.has(path)),
      )
    : [];

  return removedEntries.map((entry) => {
    const locales = getUnchangedLocales(entry, changedPaths);

    if (Object.keys(locales).length) {
      return {
        ...entry,
        locales,
        workflow: createUnpublishedEntryProps({
          pullRequest,
          collectionName,
          fileName,
          previousPaths,
        }),
      };
    }

    return {
      ...entry,
      workflow: {
        pullRequest,
        // A removal opened before the dedicated status existed carries `pending_publish`, so the
        // status is taken from the contents rather than the label
        status: /** @type {WorkflowStatus} */ ('pending_deletion'),
        collectionName,
        fileName: undefined,
        previousPaths,
      },
    };
  });
};

/**
 * Parse the files in the given pull request. See {@link convertPullRequest}.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<PullRequestContents>} Entries and assets.
 */
const parsePullRequestContents = async (pullRequest) => {
  // A contributor’s branch is named like the CMS’s own, once the fork is taken off its name
  const parsed = parseBranchName(getUpstreamBranchName(pullRequest.branch));

  // A branch named without the root directory belongs to the site only if all its files are in the
  // directory; otherwise it’s another site’s in the monorepo, or a change the CMS can’t show. Nor
  // does the CMS name a branch after the internal collection of a companion file, whose content
  // couldn’t be opened in the editor before it’s published
  if (
    !parsed ||
    isCompanionCollectionName(parsed.collectionName) ||
    (parsed.rootDirMissing &&
      pullRequest.files.some(
        ({ path, previousPath }) =>
          !isInRootDir(path) || (previousPath !== undefined && !isInRootDir(previousPath)),
      ))
  ) {
    return { entries: [], assets: [] };
  }

  const { collectionName } = parsed;

  const files = /** @type {BaseFileListItemProps[]} */ (
    pullRequest.files
      .filter(({ deleted }) => !deleted)
      .map(({ path, sha, size, text }) => toFileListItem(path, { sha, size, text }))
  );

  const { entryFiles: listedEntryFiles, assetFiles } = createFileList(files);

  // Marked, so reading them leaves what a save to the configured branch starts from alone
  let entryFiles = listedEntryFiles.map((file) =>
    assignToCollection({ ...file, fromBranch: true }, collectionName),
  );

  const vacatedEntryFiles = getVacatedEntryFiles(pullRequest, collectionName);
  const previousPaths = vacatedEntryFiles.map(({ path }) => path);
  // Published files the pull request doesn’t leave as they are
  const changedPaths = new Set(getChangedPaths(pullRequest.files));

  // An image attached to an unpublished entry is committed to the workflow branch only, so it’s
  // missing from the asset list built from the configured branch. Parse it here so the entry
  // editor and the entry list can show it. The blob itself is fetched by its SHA, which works
  // regardless of the branch it lives on.
  const assets = assetFiles.map((file) => ({
    ...parseAssetFileInfo(file),
    workflow: { branch: pullRequest.branch },
  }));

  // Only keep the files that belong to the collection indicated by the branch name, so that a file
  // committed along with the entry doesn’t create a bogus entry. A binary file has no text, so it
  // can’t be parsed as an entry either.
  let targetFiles = entryFiles.filter(
    ({ folder, text }) => folder.collectionName === collectionName && text !== undefined,
  );

  const parsedEntries = targetFiles.length ? (await prepareEntries(targetFiles)).entries : [];
  // An entry another collection sharing the folder takes is parsed as one committed along with it
  const handedOver = getHandedOverEntries({ parsedEntries, slug: parsed.slug, collectionName });
  const handedOverEntries = new Set(handedOver.map(({ entry }) => entry));

  if (handedOver.length) {
    /** @type {Map<string, EntryFolderInfo>} */
    const handedOverFolders = new Map(
      handedOver.flatMap(({ entry, folder }) => getEntryPaths(entry).map((path) => [path, folder])),
    );

    entryFiles = entryFiles.map((file) => {
      const folder = handedOverFolders.get(file.path);

      return folder ? { ...file, folder } : file;
    });

    targetFiles = targetFiles.filter(({ path }) => !handedOverFolders.has(path));
  }

  const companionFiles = await readCompanionFiles({ entryFiles, pullRequest, collectionName });

  // Other entries of the collection the CMS rewrote along with the entry are left out
  const parsedOwnEntries = targetFiles.length
    ? findOwnEntries({
        entries: parsedEntries.filter((entry) => !handedOverEntries.has(entry)),
        slug: parsed.slug,
        pullRequest,
        previousPaths,
      })
    : [];

  // A pull request can change nothing but the companion files of an entry
  const ownEntries = companionFiles
    ? addCompanionFileOwners({
        ownEntries: parsedOwnEntries,
        mainEntries: companionFiles.mainEntries,
        slug: parsed.slug,
        previousPaths,
      })
    : parsedOwnEntries;

  /**
   * Add the versions of the companion files held in the pull request to the given entry, unless the
   * whole entry is being deleted.
   * @param {UnpublishedEntry} entry Unpublished entry.
   * @returns {UnpublishedEntry} Entry.
   */
  const addCompanionFiles = (entry) => {
    if (!companionFiles || entry.workflow.status === 'pending_deletion') {
      return entry;
    }

    const versions = getCompanionFileVersions({
      companionFiles,
      entry,
      publishedEntry: findPublishedEntry({ entry, previousPaths, collectionName }),
      collectionName,
      pullRequest,
    });

    return versions.length
      ? { ...entry, workflow: { ...entry.workflow, companionFiles: versions } }
      : entry;
  };

  // A pull request that only removes entry files has nothing to parse
  if (!ownEntries.length) {
    return {
      entries: getRemovedEntries({
        pullRequest,
        collectionName,
        fileName: vacatedEntryFiles[0]?.folder.fileName,
        previousPaths,
        changedPaths,
      }).map(addCompanionFiles),
      assets,
    };
  }

  const ownPaths = new Set(ownEntries.flatMap((entry) => getEntryPaths(entry)));
  const ownFile = targetFiles.find(({ path }) => ownPaths.has(path)) ?? targetFiles[0];
  const fileName = ownFile?.folder.fileName;
  const companions = await parseCompanions(entryFiles, collectionName, changedPaths);

  return {
    entries: ownEntries.map((entry) =>
      addCompanionFiles({
        ...completeEntry({ entry, previousPaths, changedPaths, collectionName, fileName }),
        workflow: createUnpublishedEntryProps({
          pullRequest,
          collectionName,
          fileName,
          previousPaths,
          companions,
        }),
      }),
    ),
    assets,
  };
};

/**
 * Convert the files in the given pull request to entries and assets in the canonical format, so
 * they can be displayed and edited with the regular entry list and editor components.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<PullRequestContents>} Entries and assets. There’s usually a single entry, but a
 * pull request can technically contain multiple entries.
 */
export const convertPullRequest = async (pullRequest) => {
  const contents = await parsePullRequestContents(pullRequest);

  if (!pullRequest.fork) {
    return contents;
  }

  // A removal reuses the published entry, ID included, which is fine as long as one pull request
  // at most stands for an entry. A contributor’s pull request can stand for the same entry as the
  // maintainers’ own, or as another contributor’s, so its entries get IDs of their own
  return {
    ...contents,
    entries: contents.entries.map((entry) => ({ ...entry, id: generateUUID() })),
  };
};

/**
 * Convert all the given pull requests to entries and assets.
 * @param {WorkflowPullRequest[]} pullRequests Pull requests.
 * @returns {Promise<PullRequestContents>} Entries and assets.
 */
export const convertPullRequests = async (pullRequests) => {
  const results = await Promise.all(pullRequests.map(convertPullRequest));

  return {
    entries: results.flatMap(({ entries }) => entries),
    assets: results.flatMap(({ assets }) => assets),
  };
};
