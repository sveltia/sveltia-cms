import { backend } from '$lib/services/backends';
import { listSelectableBranches } from '$lib/services/backends/branch-list';
import { branchSelection, isBranchSwitchingEnabled } from '$lib/services/backends/branch-selection';

/**
 * Create the state behind a list of the branches the user can switch to. Each component showing
 * such a list has its own, and decides when to load it.
 * @returns {{
 * readonly available: boolean,
 * readonly currentBranch: string | undefined,
 * readonly branches: string[] | undefined,
 * readonly failed: boolean,
 * load: () => Promise<void>,
 * }} State. `available` is whether the backend can list branches and switching between them is
 * allowed, `branches` stays `undefined` until {@link load} succeeds, and `failed` is whether the
 * last attempt failed.
 */
export const createBranchListState = () => {
  /** @type {string[] | undefined} */
  let branches = $state();
  let failed = $state(false);
  let loading = false;
  const available = $derived(!!backend.current?.fetchBranches && isBranchSwitchingEnabled());

  const currentBranch = $derived(
    branchSelection.current.branch ?? backend.current?.repository?.branch,
  );

  /**
   * Fetch the branch list, unless it’s already there or being fetched. A failed attempt can be
   * retried by calling this again.
   */
  const load = async () => {
    const fetchBranches = backend.current?.fetchBranches;

    if (!fetchBranches || branches || loading) {
      return;
    }

    loading = true;
    failed = false;

    try {
      branches = await listSelectableBranches(fetchBranches);
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
  };

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described above */
    get available() {
      return available;
    },
    get currentBranch() {
      return currentBranch;
    },
    get branches() {
      return branches;
    },
    get failed() {
      return failed;
    },
    /* eslint-enable jsdoc/require-jsdoc */
    load,
  };
};
