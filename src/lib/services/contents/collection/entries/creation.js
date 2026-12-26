import { isReadonly } from '$lib/services/config/readonly';
import { countQuotaEntries } from '$lib/services/contents/collection/entries/count';

/**
 * @import { EntryCollection } from '$lib/types/public';
 */

/**
 * Check whether the user can create an entry in an entry collection: the collection allows it,
 * isn’t read-only and has room left under its `limit`, which the entries only existing in a pull
 * request count toward as well. A limit of `0` means no entries can ever be created.
 * @param {EntryCollection} collection Entry collection.
 * @returns {boolean} Result.
 */
export const canCreateEntry = (collection) => {
  const { name } = collection;
  // An option left blank in a YAML file is `null`, which is the same as leaving it out
  const create = collection.create ?? true;
  const limit = collection.limit ?? Infinity;

  return (
    create &&
    !isReadonly({ collection }) &&
    // The entries are only counted if there’s a limit
    (limit === Infinity || countQuotaEntries(name) < limit)
  );
};
