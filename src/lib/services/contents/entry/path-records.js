import { isCompanionCollection } from '$lib/services/contents/collection/companion-config';
import { refreshPermalinks } from '$lib/services/contents/entry/permalink';
import { addRedirectAliases } from '$lib/services/contents/entry/redirects';

/**
 * @import { Entry, FlattenedEntryContent, InternalCollection } from '$lib/types/private';
 */

/**
 * Record the paths of an entry about to be saved on the live site: the previous one, if it has
 * changed, in the `aliases` list, and the current one in the permalink property. Every save that
 * can change the path goes through this, whichever way the entry is edited.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file.
 * @param {Entry} [args.originalEntry] Entry before the changes. `undefined` for a new entry.
 * @param {Entry} args.entry Entry with the changes applied.
 * @param {FlattenedEntryContent} [args.defaultContent] Content of the default locale to fill the
 * values shared with the other locales from, if the entry has none, e.g. when the locale is
 * disabled.
 * @param {boolean} [args.recordRedirects] Whether to add the previous path. `false` gives the form
 * an earlier version of the CMS wrote, for a pull request it saved to be checked against.
 * @returns {Entry} Entry with the properties updated, or the given entry if there’s nothing to do.
 */
export const recordSitePaths = ({
  collection,
  isIndexFile = false,
  originalEntry,
  entry,
  defaultContent,
  recordRedirects = true,
}) => {
  // A companion file is never a page of its own, so it gets no alias or permalink
  if (isCompanionCollection(collection)) {
    return entry;
  }

  return refreshPermalinks({
    collection,
    isIndexFile,
    entry: recordRedirects
      ? addRedirectAliases({ collection, isIndexFile, originalEntry, entry, defaultContent })
      : entry,
    defaultContent,
  });
};
