/**
 * @import { Entry, LocalizedEntryMap } from '$lib/types/private';
 */

/**
 * Get the locales of a published entry whose files a pull request leaves as they are, which stand
 * for the same locales in the pull request. A file the pull request changes is left out, even when
 * its version there couldn’t be read, e.g. because of a syntax error or binary content: showing the
 * published one instead would hide the change, which the site can still be able to read. So is the
 * file of a locale turned off for the entry, which is deleted. Anything filling in the published
 * version of an entry under review has to go through this function.
 * @param {Entry | undefined} entry Published entry, if any.
 * @param {Set<string>} changedPaths File paths the pull request adds, changes, deletes or renames,
 * including those a file is renamed from. See `getChangedPaths()`.
 * @returns {LocalizedEntryMap} Locales.
 */
export const getUnchangedLocales = (entry, changedPaths) =>
  Object.fromEntries(
    Object.entries(entry?.locales ?? {}).filter(([, { path }]) => !changedPaths.has(path)),
  );
