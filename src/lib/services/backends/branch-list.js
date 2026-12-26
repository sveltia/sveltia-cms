import {
  branchSelection,
  getBranchURL,
  getConfiguredBranch,
  isBranchAllowed,
} from '$lib/services/backends/branch-selection';
import { readNumberedPages } from '$lib/services/utils/paging';

/**
 * Narrow the branches of the repository down to the ones a user can switch to: those the
 * `other_branches` option allows, and the configured branch, without the Editorial Workflow ones.
 * @param {string[]} names Branch names returned by the Git host.
 * @param {string | undefined} configured Value of the `branch` backend option.
 * @returns {string[]} Unique branch names, with the configured branch first and the rest sorted.
 */
export const filterSelectableBranches = (names, configured) => {
  const selectable = [...new Set(names)]
    .filter((name) => name !== configured && isBranchAllowed(name))
    .sort((a, b) => a.localeCompare(b));

  return configured ? [configured, ...selectable] : selectable;
};

/**
 * Number of branches to ask for in a page.
 */
export const BRANCHES_PER_PAGE = 100;

/**
 * Read the pages of a branch list, one after another, until a page comes up short. The reading
 * stops after 5 pages, as a list longer than that is better searched than scrolled.
 * @param {(page: number) => Promise<string[]>} fetchPage Function to fetch the branch names of the
 * given page, counted from 1.
 * @returns {Promise<string[]>} Branch names.
 */
export const fetchBranchPages = async (fetchPage) =>
  (await readNumberedPages(fetchPage, { pageSize: BRANCHES_PER_PAGE, maxPages: 5, delay: 0 }))
    .results;

/**
 * Fetch the branches users can switch to with the branch menu. The current branch is always on the
 * list, even when the Git host doesn’t return it, e.g. because the list was cut short.
 * @param {() => Promise<string[]>} fetchBranches Function to fetch the names of all the branches.
 * @returns {Promise<string[]>} Branch names, with the configured branch first.
 */
export const listSelectableBranches = async (fetchBranches) => {
  const configured = getConfiguredBranch();
  const { branch: current } = branchSelection.current;
  const names = filterSelectableBranches(await fetchBranches(), configured);

  return current && !names.includes(current) ? [...names, current] : names;
};

/**
 * Open the CMS on the given branch. The page is loaded again, which resets everything that belongs
 * to the branch being left, and the sign-in is kept.
 * @param {string} branch Branch name.
 */
export const switchBranch = (branch) => {
  if (branch !== branchSelection.current.branch) {
    globalThis.location.assign(getBranchURL(branch, getConfiguredBranch()));
  }
};

/**
 * Leave the branch the URL asked for and open the CMS on the configured one, or the default branch
 * if none is configured. It’s the way out when the requested branch can’t be loaded.
 */
export const switchToConfiguredBranch = () => {
  const configured = getConfiguredBranch();

  globalThis.location.assign(getBranchURL(configured, configured));
};
