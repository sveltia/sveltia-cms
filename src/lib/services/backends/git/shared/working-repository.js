/*
 * Where the branch being worked on lives. That’s the configured repository, except while an Open
 * Authoring contributor works on a change set, whose branch is in their fork: everything about the
 * content of the set is then read from and committed to the fork, while pull requests, base branch
 * lookups, access checks and comparisons stay on the configured repository.
 */

import { changeSet, getBaseBranch } from '$lib/services/backends/branch-selection';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

/**
 * @import { RepositoryInfo, RepositoryPath } from '$lib/types/private';
 */

/**
 * Whether the branch of the contributor’s change set is yet to be created in their fork, which
 * GitLab only does with the first commit. Until then the set reads the base branch of the
 * configured project. It’s set by the GitLab backend as it looks the last commit up.
 * @type {{ current: boolean }}
 */
export const unbornSetBranch = { current: false };

/**
 * Get the fork holding the branch of the change set being worked on, if it’s a contributor’s.
 * @returns {RepositoryPath | undefined} Fork, or `undefined` if no change set is open, or the
 * signed-in user isn’t an Open Authoring contributor.
 */
export const getChangeSetFork = () => (changeSet.current ? forkedRepository.current : undefined);

/**
 * Get the repository the content of the branch being worked on is read from and committed to, along
 * with the branch to read there.
 * @param {RepositoryInfo} repository Configured repository.
 * @returns {RepositoryPath & { branch?: string }} The configured repository itself, or the
 * contributor’s fork and the set’s branch in it, or, while that branch is yet to be created, the
 * configured repository and its base branch.
 */
export const resolveWorkingRepository = (repository) => {
  const fork = getChangeSetFork();

  if (!fork) {
    return repository;
  }

  return unbornSetBranch.current
    ? { owner: repository.owner, repo: repository.repo, branch: getBaseBranch(repository) }
    : { ...fork, branch: repository.branch };
};
