import { changeSet } from '$lib/services/backends/branch-selection';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

/**
 * Check whether the signed-in user can only propose changes entry by entry, because they’re an Open
 * Authoring contributor who can’t write to the configured repository. That keeps what writes
 * directly, like asset changes, re-saving, and deleting entries, out of reach. With a change set
 * open, everything goes to the set’s branch in their fork and is reviewed with it, so nothing is
 * held back.
 * @returns {boolean} Result.
 */
export const isContributorRestricted = () => openAuthoring.current && !changeSet.current;
