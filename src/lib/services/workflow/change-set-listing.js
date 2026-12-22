import { changeSet } from '$lib/services/backends/branch-selection';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { unbornSetBranch } from '$lib/services/backends/git/shared/working-repository';
import { getChangeSetId } from '$lib/services/workflow/branch';
import {
  changeSetRequests,
  clearChangeSetCommit,
  reviewedHead,
} from '$lib/services/workflow/change-set-state';

/**
 * @import { WorkflowBackendService, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * How long a pull request just opened may be missing from the listing, in milliseconds.
 */
const LISTING_DELAY = 60000;

/**
 * Keep what’s on record for the pull requests of the change sets, or of the assets uploaded from
 * the Asset Library, where the listing is behind: a request changed while the list was being read,
 * one whose branch still points at the recorded head, or one opened just now that isn’t listed yet.
 * A branch that can’t be read leaves the listing to be taken as it is.
 * @param {object} args Arguments.
 * @param {WorkflowPullRequest[]} args.openRequests Open pull requests as listed.
 * @param {WorkflowPullRequest[]} args.current Pull requests on record now.
 * @param {WorkflowPullRequest[]} args.before Those on record when the listing was started.
 * @param {WorkflowBackendService} args.workflow Workflow service.
 * @returns {Promise<WorkflowPullRequest[]>} Open pull requests.
 */
export const keepNewerRequests = async ({ openRequests, current, before, workflow }) => {
  const kept = await Promise.all(
    current.map(async (stored) => {
      if (!before.includes(stored)) {
        return stored;
      }

      const listed = openRequests.find(({ branch }) => branch === stored.branch);

      if (
        listed?.headSHA === stored.headSHA ||
        (!listed && Date.now() - Number(stored.createdDate) > LISTING_DELAY) ||
        !stored.headSHA
      ) {
        return undefined;
      }

      try {
        return (await workflow.fetchBranchHead(stored.branch)) === stored.headSHA
          ? stored
          : undefined;
      } catch (ex) {
        // eslint-disable-next-line no-console
        console.error('Failed to check the workflow branch for changes.', ex);

        return undefined;
      }
    }),
  );

  const newer = kept.filter((request) => !!request);

  return [
    ...openRequests.filter(({ branch }) => !newer.some((request) => request.branch === branch)),
    ...newer,
  ];
};

/**
 * Pick the pull requests of the change sets out of the open ones, and record them. While a change
 * set is being worked on, the entries of the other pull requests are left out, as their drafts
 * would stand in for the entries of the set.
 * @param {WorkflowPullRequest[]} openRequests Open pull requests.
 * @returns {{ listed: WorkflowPullRequest[], changed: boolean }} Pull requests to list the entries
 * and assets of, and whether the change sets have changed.
 */
export const takeChangeSetRequests = (openRequests) => {
  const sets = openRequests.filter(({ branch }) => !!getChangeSetId(branch));

  /**
   * Get what’s shown of the given change sets, to tell whether they have changed.
   * @param {WorkflowPullRequest[]} list Pull requests.
   * @returns {string} Key.
   */
  const getKey = (list) =>
    JSON.stringify(
      list.map(({ branch, headSHA, status, title, files }) => [
        branch,
        headSHA,
        status,
        title,
        files?.length,
      ]),
    );

  const changed = getKey(sets) !== getKey(changeSetRequests.current);

  if (changed) {
    changeSetRequests.current = sets;
  }

  sets.forEach(({ branch }) => clearChangeSetCommit(branch));

  // What the CMS has loaded of the set is what the user has seen. A request listed with another
  // head has been committed to since. A set whose branch is yet to be created has nothing to see:
  // its head is that of the base branch, which moves on without it
  if (changeSet.current && !unbornSetBranch.current) {
    const { branch } = changeSet.current;

    reviewedHead.current ??=
      repositoryHead.current || sets.find((request) => request.branch === branch)?.headSHA;
  }

  return { listed: changeSet.current ? [] : openRequests, changed };
};
