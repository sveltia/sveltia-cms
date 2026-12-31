/**
 * Bring the rewrites of other entries in a pull request up to date. The CMS updates the links and
 * references to an entry in the other entries along with it, and commits their files to the pull
 * request. Once one of these entries is published with another change, the file on the branch is no
 * longer what the CMS would write, which is what the publish check looks for, so it’s worked out
 * again from the entry as it’s published now.
 *
 * Only a file that is provably such a rewrite is replaced: the same functions have to give the very
 * same text from a version of the entry the pull request can have been saved from. Anything else
 * may hold someone’s edit, and is left for the publish check to refuse. This is about not losing an
 * edit: what makes the merge safe is that the files are replaced, and the new commit is checked.
 */

import { findEntryByPaths } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { planNestedMoves } from '$lib/services/contents/collection/nested/move';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { mapConcurrently } from '$lib/services/utils/scheduling';
import { getUpdatedEntry } from '$lib/services/workflow';
import { getDeletionPlan } from '$lib/services/workflow/deletion-targets';
import {
  getExpectedRewrites,
  isExpectedRewrite,
  isMoved,
} from '$lib/services/workflow/merge-checks';
import { REGULAR_FILE_MODES } from '$lib/services/workflow/merge-rules';
import {
  fetchPublishedTexts,
  iterateVersions,
  parseVersion,
} from '$lib/services/workflow/published-versions';

/**
 * @import {
 * Entry,
 * FileChange,
 * InternalCollection,
 * UnpublishedEntry,
 * WorkflowChangedFile,
 * WorkflowMergeState,
 * } from '$lib/types/private';
 * @import { EntryVersion } from '$lib/services/workflow/published-versions';
 */

/**
 * Number of entries whose outdated files are brought up to date at most. A pull request with more
 * is refused.
 */
const MAX_OUTDATED_ENTRIES = 50;
/**
 * Number of entries looked into at a time.
 */
const ENTRY_CONCURRENCY = 5;

/**
 * What it takes to bring outdated rewrites up to date.
 * @typedef {object} OutdatedRewrites
 * @property {FileChange[]} changes Changes to commit to the branch.
 * @property {boolean} mergeable Whether the pull request can be merged as it is all the same,
 * without undoing anything published since: every file is the rewrite of the version at the merge
 * base, so a merge adds nothing but the rewrite to the entry as published by then. Never the case
 * for a deletion, as a reference made since would be left behind.
 */

/**
 * Entry whose files the pull request rewrites.
 * @typedef {object} RewrittenEntry
 * @property {string} id Entry ID.
 * @property {string} slug Slug for the changes.
 * @property {string[]} sourcePaths Paths of its published files, or, for one deleted since, of the
 * file on the branch.
 * @property {boolean} deleted Whether it has been deleted from the configured branch.
 * @property {Set<string>} paths Paths of the outdated files on the branch.
 */

/**
 * Find the entries the given files belong to.
 * @param {UnpublishedEntry} entry Unpublished entry being published.
 * @param {InternalCollection} collection Collection the entry belongs to.
 * @param {string[]} paths Paths of the files on the branch.
 * @returns {RewrittenEntry[]} Entries.
 */
const findRewrittenEntries = (entry, collection, paths) => {
  const { descendants, relocate } = planNestedMoves({
    collection,
    originalEntry: getUpdatedEntry(entry),
    savingEntry: entry,
  });

  /** @type {Map<string, Entry>} */
  const movedEntries = new Map(
    descendants.flatMap((source) =>
      [relocate(source)]
        .filter((movedEntry) => !!movedEntry)
        .flatMap((movedEntry) => getEntryPaths(movedEntry).map((path) => [path, source])),
    ),
  );

  /** @type {Map<string, RewrittenEntry>} */
  const entries = new Map();

  paths.forEach((path) => {
    const source = findEntryByPaths([path]) ?? movedEntries.get(path);
    const id = source?.id ?? path;
    const rewrittenEntry = entries.get(id);

    if (rewrittenEntry) {
      rewrittenEntry.paths.add(path);
    } else {
      entries.set(id, {
        id,
        slug: source?.slug ?? entry.slug,
        sourcePaths: source ? getEntryPaths(source) : [path],
        deleted: !source,
        paths: new Set([path]),
      });
    }
  });

  return [...entries.values()];
};

/**
 * Work out how to bring the outdated rewrites among the given files of a pull request up to date.
 * @param {UnpublishedEntry} entry Unpublished entry being published.
 * @param {WorkflowMergeState} state State of the pull request.
 * @param {string[]} paths Paths of the files the publish check doesn’t account for.
 * @returns {Promise<OutdatedRewrites | undefined>} Changes, or `undefined` unless every one of the
 * files is provably an outdated rewrite.
 * @throws {Error} When a version of a file can’t be read.
 */
const planRefresh = async (entry, { files, mergeBaseSHA }, paths) => {
  const collection = getCollection(entry.workflow.collectionName);
  const updatedEntry = getUpdatedEntry(entry);
  const changedFiles = new Map(files.map((file) => [file.path, file]));

  /**
   * Check whether the given file can be a rewrite: a regular file that’s still on the branch.
   * @param {string} path File path.
   * @returns {boolean} Result.
   */
  const isRewritable = (path) => {
    const { status, mode = '' } = /** @type {Partial<WorkflowChangedFile>} */ (
      changedFiles.get(path) ?? {}
    );

    return !!status && status !== 'removed' && REGULAR_FILE_MODES.includes(mode);
  };

  if (!mergeBaseSHA || !collection || !updatedEntry || !paths.every(isRewritable)) {
    return undefined;
  }

  const deletion = entry.workflow.status === 'pending_deletion';
  const collectionFile = getCollectionFile(collection, entry.workflow.fileName);
  const branchFiles = new Map(entry.workflow.pullRequest.files.map((file) => [file.path, file]));

  /**
   * Get the files the CMS writes along with the entry.
   * @param {EntryVersion} [version] Version of another entry to get the files of, instead of all
   * the published entries.
   * @returns {ReturnType<typeof getExpectedRewrites>} Accepted texts of each file.
   */
  const getRewrites = (version) =>
    getExpectedRewrites({
      entry,
      collection,
      updatedEntry,
      deletion,
      moved: isMoved(entry, updatedEntry),
      branchFiles,
      version,
    });

  // What the publish check goes by
  const expectedRewrites = await getRewrites();
  let mergeable = !deletion;
  let refused = false;

  /**
   * Work out how to bring the files of an entry up to date.
   * @param {RewrittenEntry} rewrittenEntry Entry.
   * @returns {Promise<FileChange[] | undefined>} Changes, or `undefined` if one of the files isn’t
   * provably an outdated rewrite, or it isn’t known what to replace it with.
   */
  const refreshEntry = async ({ id, slug, sourcePaths, deleted, paths: outdatedPaths }) => {
    const unproven = new Set(outdatedPaths);
    /** @type {Map<string, string>} */
    let baseTexts = new Map();

    // eslint-disable-next-line no-restricted-syntax
    for await (const { texts, isMergeBase } of iterateVersions(mergeBaseSHA, sourcePaths)) {
      const version = await parseVersion(texts, id);
      const rewrites = version ? await getRewrites(version) : new Map();

      unproven.forEach((path) => {
        // An earlier refresh has put the published text back if there was nothing to update in it.
        // That can’t be the one at the merge base, which the file would be unchanged from
        const isProven = rewrites.has(path)
          ? isExpectedRewrite({ path, change: 'modified' }, { rewrites, branchFiles })
          : !isMergeBase && texts.has(path) && texts.get(path) === branchFiles.get(path)?.text;

        if (isProven) {
          unproven.delete(path);
        }
      });

      if (isMergeBase) {
        baseTexts = texts;
        mergeable &&= !unproven.size && !deleted;
      }

      if (!unproven.size) {
        break;
      }
    }

    if (unproven.size) {
      return undefined;
    }

    // Read from the configured branch itself, as the published entries in the store can be out of
    // date, and a file worked out from them would undo what has been published since
    const publishedTexts = await fetchPublishedTexts(sourcePaths);

    if (deleted) {
      // Nothing is left to update, and the file isn’t to come back
      return publishedTexts.size
        ? undefined
        : [...outdatedPaths].map((path) => ({ action: 'delete', slug, path }));
    }

    const version = await parseVersion(publishedTexts, id);

    // Removing a reference the entry has got since can leave it invalid, which the user has to
    // deal with, as when deleting the entry
    if (
      !version ||
      (deletion &&
        getDeletionPlan(entry, { collection, collectionFile, getEntries: version.getEntries })
          .blockers.length)
    ) {
      return undefined;
    }

    const rewrites = await getRewrites(version);

    /**
     * Get the text a file is to have on the branch, unless the store is out of date.
     * @param {string} path File path.
     * @returns {string | null | undefined} Text, which is the published one if the CMS has nothing
     * to update in the entry any longer, or `null` for a file moved away.
     */
    const getCurrentText = (path) => {
      const text = rewrites.get(path)?.[0];

      if (text !== expectedRewrites.get(path)?.[0]) {
        return undefined;
      }

      return text === undefined ? publishedTexts.get(path) : text;
    };

    // A file of the same entry in another locale may only have got a link since
    const otherPaths = [...rewrites.keys()].filter(
      (path) =>
        !changedFiles.has(path) &&
        baseTexts.has(path) &&
        getCurrentText(path) !== publishedTexts.get(path),
    );

    const changes = [...outdatedPaths, ...otherPaths].map((path) => ({
      action: /** @type {const} */ ('update'),
      slug,
      path,
      data: getCurrentText(path),
    }));

    return changes.every(({ data }) => typeof data === 'string')
      ? /** @type {FileChange[]} */ (changes)
      : undefined;
  };

  const rewrittenEntries = findRewrittenEntries(entry, collection, paths);

  // Each one takes a number of requests, and anyone can put any number of files on the branch
  if (rewrittenEntries.length > MAX_OUTDATED_ENTRIES) {
    return undefined;
  }

  const results = await mapConcurrently(
    rewrittenEntries,
    async (rewrittenEntry) => {
      // One is enough for the whole pull request to be refused
      const changes = refused ? undefined : await refreshEntry(rewrittenEntry);

      refused ||= !changes;

      return changes ?? [];
    },
    { concurrency: ENTRY_CONCURRENCY },
  );

  return refused ? undefined : { changes: results.flat(), mergeable };
};

/**
 * Work out how to bring the outdated rewrites among the given files of a pull request up to date.
 * See {@link planRefresh}. A failure, e.g. because an earlier version of a file couldn’t be read,
 * is only logged, as nothing is proven then.
 * @param {UnpublishedEntry} entry Unpublished entry being published.
 * @param {WorkflowMergeState} state State of the pull request.
 * @param {string[]} paths Paths of the files the publish check doesn’t account for.
 * @returns {Promise<OutdatedRewrites | undefined>} Changes, or `undefined` unless every one of the
 * files is provably an outdated rewrite.
 */
export const findOutdatedRewrites = async (entry, state, paths) => {
  try {
    return await planRefresh(entry, state, paths);
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    return undefined;
  }
};
