/*
 * Changes made by the `prePublish` event hooks to the entries being published, shared by the
 * publishing of entries and of change sets. The entries are already on a branch by then, so a
 * change is committed there before the branch is merged.
 */

import equal from 'fast-deep-equal';

import { callEventHooks } from '$lib/services/api/events';
import { copyContent } from '$lib/services/api/plain-content';
import { pollUntil } from '$lib/services/backends/git/shared/poll';
import { createEntryChangedRefusal } from '$lib/services/backends/git/shared/publish-refusal';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { resolveCacheDB } from '$lib/services/contents/draft/save/file-changes';
import {
  buildEntryUpdateChanges,
  createSyntheticDraft,
} from '$lib/services/contents/entry/changes';
import { createOwnLinkUpdater } from '$lib/services/contents/entry/links/update';
import { refreshPermalinks } from '$lib/services/contents/entry/permalink';
import { unflattenMap } from '$lib/services/utils/object';
import { recordApproval } from '$lib/services/workflow/status';

/**
 * @import {
 * CommitResults,
 * Entry,
 * FileChange,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalCollectionFile,
 * WorkflowBackendService,
 * WorkflowMergeState,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * An entry a `prePublish` hook has changed.
 * @typedef {object} EntryUpdate
 * @property {Entry} originalEntry Entry as it was before the hooks.
 * @property {Entry} updatedEntry Copy of the entry holding the changes.
 * @property {InternalCollection} collection Collection the entry belongs to.
 * @property {InternalCollectionFile} [collectionFile] Collection file. File/singleton collection
 * only.
 * @property {FileChange[]} changes Changes to the files of the entry the hooks have changed.
 */

/**
 * How long to wait for a Git service to report the head of a pull request it has just received a
 * commit for.
 */
const HEAD_POLL = { attempts: 5, interval: 1000 };
/**
 * Check whether two flattened contents hold the same data. They’re compared unflattened, as the
 * hooks get and return them, so a difference in how the key paths are laid out isn’t a change.
 * @param {FlattenedEntryContent | undefined} a Content.
 * @param {FlattenedEntryContent | undefined} b Another content.
 * @returns {boolean} Result.
 */
const isSameContent = (a, b) => equal(unflattenMap(copyContent(a)), unflattenMap(copyContent(b)));

/**
 * Call the `prePublish` hooks for the given entry, on a copy of it, as they replace the content in
 * place, and nothing must change unless the change is committed.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Entry being published.
 * @param {InternalCollection} args.collection Collection the entry belongs to.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @returns {Promise<EntryUpdate | undefined>} Update to commit, or `undefined` if the hooks haven’t
 * changed the content of the entry.
 * @throws {Error} When a hook throws, or the changed files can’t be formatted.
 */
export const runPrePublishHook = async ({ entry, collection, collectionFile }) => {
  const hookedEntry = {
    ...entry,
    locales: Object.fromEntries(
      Object.entries(entry.locales).map(([locale, localizedEntry]) => [
        locale,
        { ...localizedEntry, content: copyContent(localizedEntry.content) },
      ]),
    ),
  };

  await callEventHooks({ type: 'prePublish', entry: hookedEntry, collection, collectionFile });

  /**
   * Get the files whose content differs from that of the entry before the hooks.
   * @param {Entry} updatedEntry Entry to compare.
   * @returns {Set<string>} File paths.
   */
  const getChangedPaths = (updatedEntry) =>
    new Set(
      Object.entries(updatedEntry.locales)
        .filter(([locale, { content }]) => !isSameContent(content, entry.locales[locale].content))
        .map(([, { path }]) => path),
    );

  if (!getChangedPaths(hookedEntry).size) {
    return undefined;
  }

  const isIndexFile = isCollectionIndexFile(collection, entry);
  // The permalink stored with the entry can depend on a field the hooks have changed, like a date
  const refreshedEntry = refreshPermalinks({ collection, isIndexFile, entry: hookedEntry });

  // So can the URL of its page, which the entry can have a link to
  const updatedEntry = createOwnLinkUpdater({
    collection,
    collectionFile,
    originalEntry: entry,
    savingEntry: refreshedEntry,
  }).update(refreshedEntry);

  const changedPaths = getChangedPaths(updatedEntry);

  const draft = createSyntheticDraft({
    collection,
    collectionFile,
    isIndexFile,
  });

  const changes = await buildEntryUpdateChanges({
    collection,
    collectionFile,
    entry: updatedEntry,
    draft,
    cacheDB: resolveCacheDB(),
  });

  return {
    originalEntry: entry,
    updatedEntry,
    collection,
    collectionFile,
    // With a file for each locale, the files of the others are left as they are
    changes: changes.filter(({ path }) => changedPaths.has(path)),
  };
};

/**
 * Make sure the commit holding the changes of the hooks has been made on top of the head that was
 * checked. GitLab and Gitea/Forgejo only refuse a commit when one of the files being changed has
 * been changed by someone else, so it can land on top of a commit pushed since, which the merge
 * would then take along unseen.
 * @param {CommitResults} commit Commit results.
 * @param {string | undefined} previousHeadSHA Head that was checked.
 * @throws {Error} A `PUBLISH_REFUSED` error when the commit was made on top of another one.
 */
export const assertCommittedOnHead = ({ parentSha }, previousHeadSHA) => {
  // Not given by a backend that guards the head by itself, like GitHub
  if (parentSha !== undefined && parentSha !== previousHeadSHA) {
    throw createEntryChangedRefusal();
  }
};

/**
 * Check a pull request again once the changes of the hooks have been committed to it, and approve
 * it again if it was ready to be published, as the new commit can have dismissed the approval.
 * @param {object} args Arguments.
 * @param {WorkflowBackendService} args.workflow Workflow service.
 * @param {WorkflowPullRequest} args.pullRequest Pull request, with the new head.
 * @param {WorkflowStatus} args.status Stage of the entry or the change set.
 * @param {string | undefined} args.previousHeadSHA Head before the commit.
 * @param {(mergeState: WorkflowMergeState) => void | Promise<void>} args.verify Function that
 * checks the state of the pull request, and throws if it can’t be merged.
 * @returns {Promise<WorkflowMergeState>} State of the pull request as just read.
 * @throws {Error} When the check fails.
 */
export const recheckPullRequest = async ({
  workflow,
  pullRequest,
  status,
  previousHeadSHA,
  verify,
}) => {
  // A Git service can report the commit before it for a moment, so the pull request is read again
  // for a while if it does; any other head is left for the check to refuse
  const mergeState = await pollUntil(
    () => workflow.fetchMergeState(pullRequest),
    ({ headSHA }) => headSHA !== previousHeadSHA,
    HEAD_POLL,
  );

  await verify(mergeState);

  if (status === 'pending_publish') {
    // The merge follows, so the reviews aren’t read again
    await recordApproval(pullRequest, {
      /**
       * Pass, as the pull request has just been verified above.
       */
      verify: async () => {},
      skipReviewReload: true,
    });
  }

  return mergeState;
};
