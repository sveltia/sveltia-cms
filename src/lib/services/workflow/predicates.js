/**
 * @import { Entry, UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Check whether the given entry is an unpublished Editorial Workflow entry, which carries the pull
 * request holding it. This is a type guard, so the entry can be used as an unpublished one without
 * a cast once it has passed. The module has no imports, so even the lowest-level services can use
 * it without an import cycle.
 * @param {Entry | UnpublishedEntry | null | undefined} entry Entry.
 * @returns {entry is UnpublishedEntry} Result.
 */
export const isUnpublishedEntry = (entry) => !!entry && 'workflow' in entry && !!entry.workflow;

/**
 * Get the versions of the companion files that the pull request of an unpublished entry holds,
 * other than the files it deletes. See the `companion_files` collection option.
 * @param {Entry | UnpublishedEntry} entry Entry.
 * @returns {Entry[]} Companion entries. Empty for any other entry.
 */
export const getWorkflowFileEntries = (entry) =>
  isUnpublishedEntry(entry)
    ? (entry.workflow.companionFiles ?? []).flatMap(({ entry: file }) => file ?? [])
    : [];
