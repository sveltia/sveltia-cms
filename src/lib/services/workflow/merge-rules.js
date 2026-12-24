import { isInCmsFolder } from '$lib/services/assets/reserved';
import { PUBLISH_REFUSED } from '$lib/services/workflow/errors';

/**
 * @import {
 * WorkflowChangedFile,
 * WorkflowFile,
 * WorkflowMergeState,
 * } from '$lib/types/private';
 */

/**
 * Why publishing an entry was refused.
 * @typedef {object} PublishRefusal
 * @property {'entry_changed' | 'other_changes' | 'svg_images'} reason `entry_changed` when the
 * branch has moved on since the entry was loaded or saved, so what would be merged isn’t what was
 * reviewed; `svg_images` when all the pull request has besides is SVG images it adds or changes,
 * which the entry displays in fields that don’t allow them, along with their metadata files;
 * `other_changes` when the pull request changes something else the CMS doesn’t show for the entry,
 * goes somewhere other than the configured branch, or has too many files to tell.
 * @property {string[]} paths Paths of the files the CMS doesn’t account for, if any.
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
 * Create the error thrown when publishing is refused.
 * @param {PublishRefusal} refusal Refusal.
 * @returns {Error} Error.
 */
export const createRefusal = (refusal) => new Error(PUBLISH_REFUSED, { cause: refusal });

/**
 * Make sure the given pull request can be merged as the CMS has shown it, as far as the pull
 * request itself goes: it goes to the configured branch from a branch of the configured repository,
 * with all its files listed, and its branch points at the commit the CMS has seen.
 * @param {{ headSHA?: string }} pullRequest Pull request.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @throws {Error} A {@link PUBLISH_REFUSED} error when the pull request can’t be merged.
 */
export const assertMergeable = ({ headSHA }, state) => {
  if (!state.onConfiguredBranches || !state.complete) {
    throw createRefusal({ reason: 'other_changes', paths: [] });
  }

  if (!headSHA || state.headSHA !== headSHA) {
    throw createRefusal({ reason: 'entry_changed', paths: [] });
  }
};

/**
 * Make sure every file the given pull request changes is one the CMS has listed, isn’t refused by
 * the given rule, and, unless it’s removed, is one the CMS could have uploaded: see
 * {@link isAssetUpload}.
 * @param {{ files: WorkflowFile[] }} pullRequest Pull request.
 * @param {WorkflowMergeState} state Pull request state read right before the merge.
 * @param {(file: WorkflowChangedFile) => boolean} isRefused Whether the caller refuses the file.
 * @throws {Error} A {@link PUBLISH_REFUSED} error listing the files refused.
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
