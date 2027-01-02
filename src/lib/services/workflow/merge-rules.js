import { unique } from '@sveltia/utils/array';

import { isInCmsFolder } from '$lib/services/assets/reserved';
import {
  createEntryChangedRefusal,
  createRefusal,
} from '$lib/services/backends/git/shared/publish-refusal';

/**
 * @import {
 * WorkflowChangedFile,
 * WorkflowFile,
 * WorkflowMergeState,
 * } from '$lib/types/private';
 */

/**
 * Git file modes of a regular file, executable or not. Anything else — a symbolic link, which a
 * site build would follow to a file outside the content, or a submodule, which brings in another
 * repository — isn’t something the CMS ever commits, and can’t be shown as an entry or an asset.
 */
export const REGULAR_FILE_MODES = ['100644', '100755'];

/**
 * Check whether the given change leaves a file the CMS could have committed as an entry’s asset: a
 * regular file added or changed outside the folder the CMS itself is served from.
 * @param {Omit<PathChange, 'change'> & { change: WorkflowChangedFile['status'] }} pathChange Path
 * change.
 * @returns {boolean} Result.
 */
export const isAssetUpload = ({ path, change, mode }) =>
  change !== 'removed' &&
  REGULAR_FILE_MODES.includes(/** @type {string} */ (mode)) &&
  !isInCmsFolder(path);

/**
 * How a pull request touches a single path: a rename touches two, removing one and adding the
 * other.
 * @typedef {{ path: string, change: 'added' | 'modified' | 'removed', mode?: string }} PathChange
 */

/**
 * Make sure the given pull request can be merged as the CMS has shown it, as far as the pull
 * request itself goes: it goes to the configured branch from a branch of the configured repository,
 * with all its files listed under names that can be read, and its branch points at the commit the
 * CMS has seen.
 * @param {{ headSHA?: string }} pullRequest Pull request.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @throws {Error} A `PUBLISH_REFUSED` error when the pull request can’t be merged.
 */
export const assertMergeable = ({ headSHA }, state) => {
  if (state.conflictingRef) {
    throw createRefusal({ reason: 'ref_conflict', paths: [], ref: state.conflictingRef });
  }

  if (!state.onConfiguredBranches || !state.complete) {
    throw createRefusal({ reason: 'other_changes', paths: [] });
  }

  if (!headSHA || state.headSHA !== headSHA) {
    throw createEntryChangedRefusal();
  }

  const unreadablePaths = unique(
    state.files
      .flatMap(({ path, previousPath }) => [path, previousPath ?? ''])
      .filter((path) => path.includes('\uFFFD')),
  );

  // The API has put a replacement character in place of what isn’t valid UTF-8 in a name. Two files
  // can then go by the same path, with only one of them shown, and a lookup by that path can find
  // another file, so there is no telling what the pull request changes
  if (unreadablePaths.length) {
    throw createRefusal({ reason: 'other_changes', paths: unreadablePaths });
  }
};

/**
 * Make sure every file the given pull request changes is one the CMS has listed, isn’t refused by
 * the given rule, and, unless it’s removed, is one the CMS could have uploaded: see
 * {@link isAssetUpload}.
 * @param {{ files: WorkflowFile[] }} pullRequest Pull request.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @param {(file: WorkflowChangedFile) => boolean} isRefused Whether the caller refuses the file.
 * @throws {Error} A `PUBLISH_REFUSED` error listing the files refused.
 */
export const assertListedFiles = ({ files }, state, isRefused) => {
  const shown = new Set(files.map(({ path }) => path));

  const paths = state.files
    .filter((file) => {
      const { path, status, mode } = file;

      return (
        !shown.has(path) ||
        isRefused(file) ||
        (status !== 'removed' && !isAssetUpload({ path, change: status, mode }))
      );
    })
    .map(({ path }) => path);

  if (paths.length) {
    throw createRefusal({ reason: 'other_changes', paths });
  }
};
