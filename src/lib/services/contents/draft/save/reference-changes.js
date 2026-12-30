import { buildNestedMoveChanges } from '$lib/services/contents/collection/nested/move';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { buildCascadeChanges } from '$lib/services/contents/entry/relations/cascade/update';

/**
 * @import { Entry, FileChange } from '$lib/types/private';
 */

/**
 * Work out the changes to the other entries that a change to the location of an entry takes along:
 * those referring to it, and, in a nested collection, those below it.
 * @param {Parameters<typeof buildCascadeChanges>[0]} args Arguments for `buildCascadeChanges()`,
 * which `buildNestedMoveChanges()` shares.
 * @param {Entry[]} [editedEntries] Further entries to be moved from the given version, if they’re
 * below the moved one.
 * @returns {Promise<{ changes: FileChange[], cascadeEntries: Entry[], movedEntries: Entry[] }>}
 * File changes, referring entries and moved entries. An entry both moved and referring to the
 * renamed one is written by the move alone, which holds the new reference, and is only listed among
 * the moved ones.
 */
export const buildReferenceChanges = async (args, editedEntries = []) => {
  // When the slug has been edited, the entries referencing this one through a Relation field have
  // to be rewritten in the same commit, or they would be left pointing at an entry that no longer
  // exists under that name
  const { changes: cascadeChanges, savingEntries: cascadeEntries } =
    await buildCascadeChanges(args);

  // Moving an entry in a collection with nested entries takes everything below it to the new
  // location
  const { changes: moveChanges, savingEntries: movedEntries } = await buildNestedMoveChanges({
    ...args,
    updatedEntries: [...cascadeEntries, ...editedEntries],
  });

  const movedIds = new Set(movedEntries.map(({ id }) => id));

  const movedPaths = new Set(
    cascadeEntries.filter(({ id }) => movedIds.has(id)).flatMap((entry) => getEntryPaths(entry)),
  );

  return {
    changes: [...cascadeChanges.filter(({ path }) => !movedPaths.has(path)), ...moveChanges],
    cascadeEntries: cascadeEntries.filter(({ id }) => !movedIds.has(id)),
    movedEntries,
  };
};
