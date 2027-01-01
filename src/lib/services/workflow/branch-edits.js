/**
 * Find the entries a pull request holds edits of, rather than only the rewrites an earlier rename
 * made, such as those made from a Relation field. Another rename has to start from these files, or
 * the edits would be lost.
 */

import { toFileListItem } from '$lib/services/backends/git/shared/tree';
import { createFileList } from '$lib/services/backends/process';
import { allEntries } from '$lib/services/contents';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getCollectionFilesByEntry } from '$lib/services/contents/collection/files';
import { isArrayFileCollection } from '$lib/services/contents/collection/predicates';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { prepareEntries } from '$lib/services/contents/file/process';
import { readFileText } from '$lib/services/contents/file/text';
import { assignToCollection, completeEntry } from '$lib/services/workflow/entries';

/**
 * @import {
 * Entry,
 * InternalCollection,
 * InternalCollectionFile,
 * WorkflowFile,
 * } from '$lib/types/private';
 */

/**
 * Entry edited on the branch.
 * @typedef {object} BranchEdit
 * @property {InternalCollection} collection Collection the entry is written under.
 * @property {InternalCollectionFile} [collectionFile] Collection file of the entry, if any.
 * @property {Set<string>} collectionNames Names of all the collections the entry is listed in, as
 * collections can share a folder.
 * @property {Entry} entry Entry as it is on the branch, with the ID of the published one.
 * @property {Entry} publishedEntry Published version of the entry.
 */

/**
 * Check whether a file on the branch is the way the earlier rename has left it.
 * @param {string} path File path.
 * @param {WorkflowFile} file File on the branch.
 * @param {Map<string, string | null>} rewrites Files of the earlier rename.
 * @returns {boolean} Result.
 */
export const isRewritten = (path, file, rewrites) => {
  const rewrite = rewrites.get(path);

  // A file the rename hasn’t written can’t be told apart by its text, which may be unreadable
  return rewrite !== undefined && (file.deleted ? null : file.text) === rewrite;
};

/**
 * Find the published entries the branch holds edits of. An entry the branch has removed is left
 * out of the list, but its ID is returned, so it’s not written back.
 * @param {object} args Arguments.
 * @param {Map<string, WorkflowFile>} args.branchFiles Files changed on the branch.
 * @param {Map<string, string | null>} args.rewrites Files of the earlier rename.
 * @param {Map<string, Entry>} args.movedEntries Entries the earlier rename has moved, as they were
 * then written, keyed by ID.
 * @param {Map<string, InternalCollection>} args.writtenEntries Collections of the entries the
 * rename writes, keyed by entry ID.
 * @param {Set<string>} args.excludeIds IDs of the entries to leave alone.
 * @returns {Promise<{ edits: BranchEdit[], removedIds: string[] }>} Edited and removed entries.
 * @throws {Error} When a file the rename would overwrite can’t be read.
 */
export const findBranchEdits = async ({
  branchFiles,
  rewrites,
  movedEntries,
  writtenEntries,
  excludeIds,
}) => {
  const cacheDB = resolveCacheDB();
  // Includes the paths files are renamed from, which are listed as deleted
  const changedPaths = new Set(branchFiles.keys());
  const deletedPaths = new Set([...branchFiles].flatMap(([p, f]) => (f.deleted ? [p] : [])));
  /** @type {BranchEdit[]} */
  const edits = [];
  /** @type {string[]} */
  const removedIds = [];

  /**
   * Check whether the file at the given path holds something other than what the CMS has written.
   * @param {string} path File path.
   * @returns {Promise<boolean>} Result.
   */
  const isEdited = async (path) => {
    const file = /** @type {WorkflowFile} */ (branchFiles.get(path));

    if (isRewritten(path, file, rewrites)) {
      return false;
    }

    // A file put back the way it’s published holds no edit either
    return (
      file.deleted || file.text === undefined || file.text !== (await readFileText(path, cacheDB))
    );
  };

  await Promise.all(
    allEntries.current.map(async (publishedEntry) => {
      const { id } = publishedEntry;
      const publishedPaths = getEntryPaths(publishedEntry);
      const movedEntry = movedEntries.get(id);

      const paths = [
        ...new Set([...publishedPaths, ...(movedEntry ? getEntryPaths(movedEntry) : [])]),
      ].filter((path) => branchFiles.has(path));

      if (excludeIds.has(id) || !paths.length) {
        return;
      }

      if (!(await Promise.all(paths.map(isEdited))).some(Boolean)) {
        return;
      }

      const presentPaths = paths.filter((path) => !deletedPaths.has(path));

      if (!presentPaths.length) {
        removedIds.push(id);

        return;
      }

      const collections = getAssociatedCollections(publishedEntry).filter((c) =>
        matchesCollectionFilter(c, publishedEntry),
      );

      // Written the same way as when it’s not edited, as another collection can share the folder
      const collection = writtenEntries.get(id) ?? collections[0];

      const files = presentPaths.map((path) => {
        const { sha, size, text } = /** @type {WorkflowFile} */ (branchFiles.get(path));

        return toFileListItem(path, { sha, size, text, fromBranch: true });
      });

      const readable = presentPaths.every((p) => branchFiles.get(p)?.text !== undefined);

      // Entries sharing a file can’t be told apart from the edits
      const [entry] =
        readable && collection && !isArrayFileCollection(collection)
          ? (
              await prepareEntries(
                createFileList(files).entryFiles.map((file) =>
                  assignToCollection(file, collection.name),
                ),
              )
            ).entries
          : [];

      // Every file has to have been read, or the rename would leave it out or overwrite it
      const readPaths = new Set(entry ? getEntryPaths(entry) : []);

      if (entry && presentPaths.every((path) => readPaths.has(path))) {
        edits.push({
          collection,
          collectionFile: getCollectionFilesByEntry(collection, publishedEntry)[0],
          collectionNames: new Set(collections.map(({ name }) => name)),
          publishedEntry,
          entry: {
            ...completeEntry({
              entry,
              previousPaths: movedEntry ? publishedPaths : [],
              changedPaths,
              collectionName: collection.name,
              publishedEntry,
            }),
            id,
          },
        });
      } else if (writtenEntries.has(id)) {
        throw new Error(`The changes to ${presentPaths[0]} in the pull request could not be read.`);
      }
    }),
  );

  return { edits, removedIds };
};
