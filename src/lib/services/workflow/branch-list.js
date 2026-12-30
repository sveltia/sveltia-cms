/**
 * Helpers for a list of items that each stand for a pull request, in the order they were added:
 * the unpublished entries, the asset pull requests and the change set pull requests.
 */

import { replaceOrAppend } from '$lib/services/utils/array';

/**
 * @import { WorkflowPullRequest, WorkflowStatus } from '$lib/types/private';
 */

/**
 * Replace the item of the same branch in the given list, in place, or append it if there is none.
 * Replacing in place keeps the order, so a status change doesn’t make a card jump to the end.
 * @template T
 * @param {T[]} items List.
 * @param {T} item Item to store.
 * @param {(item: T) => string} getBranch Function to get the workflow branch of an item.
 * @returns {T[]} New list.
 */
export const upsertByBranch = (items, item, getBranch) => {
  const branch = getBranch(item);

  return replaceOrAppend(items, item, (other) => getBranch(other) === branch);
};

/**
 * Leave the items of the given branch out of the given list.
 * @template T
 * @param {T[]} items List.
 * @param {string} branch Workflow branch name.
 * @param {(item: T) => string} getBranch Function to get the workflow branch of an item.
 * @returns {T[]} New list.
 */
export const removeByBranch = (items, branch, getBranch) =>
  items.filter((item) => getBranch(item) !== branch);

/**
 * Put a pull request that has been moved to another stage back into the given list. What has been
 * saved while the service was being asked is kept: the head commit and the files of the item in the
 * list win over those of the update, which was made from an older copy. One that has been removed
 * from the list meanwhile isn’t added back.
 * @param {WorkflowPullRequest[]} requests Pull requests as they are now.
 * @param {string} branch Workflow branch of the pull request moved.
 * @param {WorkflowPullRequest} updated Pull request returned by the service.
 * @param {WorkflowStatus} status New stage.
 * @returns {WorkflowPullRequest[]} New list.
 */
export const applyMovedRequest = (requests, branch, updated, status) =>
  requests.map((latest) =>
    latest.branch === branch
      ? {
          ...latest,
          ...updated,
          status,
          // An item without a head takes the one of the update
          headSHA: latest.headSHA ?? updated.headSHA,
          files: latest.files,
        }
      : latest,
  );
