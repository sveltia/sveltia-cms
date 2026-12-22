import { afterEach, describe, expect, test } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

import { getChangeSetFork, resolveWorkingRepository, unbornSetBranch } from './working-repository';

const fork = { owner: 'contributor', repo: 'site' };

const repository = /** @type {any} */ ({
  owner: 'owner',
  repo: 'repo',
  branch: 'cms/contributor/site/=changes/a',
  baseBranch: 'main',
});

describe('working repository', () => {
  afterEach(() => {
    changeSet.current = undefined;
    forkedRepository.current = undefined;
    unbornSetBranch.current = false;
  });

  test('is the configured one outside a change set', () => {
    forkedRepository.current = fork;

    expect(getChangeSetFork()).toBeUndefined();
    expect(resolveWorkingRepository(repository)).toBe(repository);
  });

  test('is the configured one for a maintainer with a change set', () => {
    changeSet.current = { id: 'a', branch: repository.branch };

    expect(getChangeSetFork()).toBeUndefined();
    expect(resolveWorkingRepository(repository)).toBe(repository);
  });

  test('is the fork for a contributor with a change set', () => {
    changeSet.current = { id: 'a', branch: repository.branch };
    forkedRepository.current = fork;

    expect(getChangeSetFork()).toEqual(fork);
    expect(resolveWorkingRepository(repository)).toEqual({ ...fork, branch: repository.branch });
  });

  test('is the base branch while the branch of the set is yet to be created', () => {
    changeSet.current = { id: 'a', branch: repository.branch };
    forkedRepository.current = fork;
    unbornSetBranch.current = true;

    expect(resolveWorkingRepository(repository)).toEqual({
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
    });
  });
});
