import { buildNestedMoveChanges } from '$lib/services/contents/collection/nested/move';
import { buildTargetChanges } from '$lib/services/contents/entry/cascade';
import { getRelocations } from '$lib/services/contents/entry/links/relocations';
import { collectLinkTargets, createLinkUpdater } from '$lib/services/contents/entry/links/update';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { buildCascadeChanges } from '$lib/services/contents/entry/relations/cascade/update';

/**
 * @import { Entry, FileChange, SavingEntryUpdater } from '$lib/types/private';
 */

/**
 * @typedef {object} LinkOptions
 * @property {boolean} [updateLinks] Whether to update the links to the entries. `false` is for an
 * entry that has never been published: a pull request adding it can’t change any other entry.
 * @property {string[]} [excludeLinkIds] IDs of the entries whose links are left alone as the save
 * writes the entries itself.
 */

/**
 * Work out the changes to the other entries that a change to the location of an entry takes along:
 * those referring to it, those with a link to a page whose URL changes, and, in a nested
 * collection, those below it.
 * @param {Parameters<typeof buildCascadeChanges>[0] & LinkOptions} args Arguments for
 * `buildCascadeChanges()`, which `buildNestedMoveChanges()` shares, and options for the links.
 * @param {Entry[]} [editedEntries] Further entries to be moved from the given version, if they’re
 * below the moved one.
 * @returns {Promise<{ changes: FileChange[], cascadeEntries: Entry[], movedEntries: Entry[] }>}
 * File changes, referring or linking entries and moved entries. An entry is written once with all
 * of its updates: one both moved and referring to the renamed one is written by the move alone, and
 * is only listed among the moved ones.
 */
export const buildReferenceChanges = async (
  { updateLinks = true, excludeLinkIds = [], ...args },
  editedEntries = [],
) => {
  const { collection, originalEntry, updateEntry = async (entry) => entry, excludeIds } = args;
  const links = createLinkUpdater(updateLinks ? getRelocations(args) : []);
  /**
   * Update the links in an entry written for another reason, along with the other changes to it.
   * @type {SavingEntryUpdater}
   */
  const updateEntryAndLinks = async (...entryArgs) => links.update(await updateEntry(...entryArgs));
  const referenceArgs = { ...args, updateEntry: updateEntryAndLinks };

  // When the slug has been edited, the entries referencing this one through a Relation field have
  // to be rewritten in the same commit, or they would be left pointing at an entry that no longer
  // exists under that name
  const { changes: cascadeChanges, savingEntries: cascadeEntries } =
    await buildCascadeChanges(referenceArgs);

  // Moving an entry in a collection with nested entries takes everything below it to the new
  // location
  const { changes: moveChanges, savingEntries: movedEntries } = await buildNestedMoveChanges({
    ...referenceArgs,
    updatedEntries: [...cascadeEntries, ...editedEntries],
  });

  const movedIds = new Set(movedEntries.map(({ id }) => id));

  const movedPaths = new Set(
    cascadeEntries.filter(({ id }) => movedIds.has(id)).flatMap((entry) => getEntryPaths(entry)),
  );

  const linkTargets = originalEntry
    ? collectLinkTargets({
        links,
        collection,
        originalEntry,
        excludeIds: [
          ...cascadeEntries.map(({ id }) => id),
          ...movedIds,
          ...(excludeIds ?? []),
          ...excludeLinkIds,
        ],
      })
    : [];

  const { changes: linkChanges, savingEntries: linkingEntries } = await buildTargetChanges({
    targets: await Promise.all(
      linkTargets.map(async (target) => ({
        ...target,
        entry: await updateEntry(target.entry, target.collection, target.collectionFile),
      })),
    ),
    cacheDB: args.cacheDB,
  });

  return {
    changes: [
      ...cascadeChanges.filter(({ path }) => !movedPaths.has(path)),
      ...moveChanges,
      ...linkChanges,
    ],
    cascadeEntries: [...cascadeEntries.filter(({ id }) => !movedIds.has(id)), ...linkingEntries],
    movedEntries,
  };
};
