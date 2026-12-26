import { _ } from '@sveltia/i18n';
import { sleep } from '@sveltia/utils/misc';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import {
  checkDirectCommitAllowed,
  createForkError,
  ensureForkPermission,
  isOpenAuthoringConfiguredFor,
  pollForFork,
  resolveBranchRepository,
  resolveSourceRepository,
  resolveWorkflowRepository,
  runOpenAuthoringSetUp,
  setUpForkFor,
  warnForkNotFastForwarded,
  warnForkSyncError,
} from '$lib/services/backends/git/shared/fork';
import { cmsConfig } from '$lib/services/config';
import {
  forkedRepository,
  openAuthoringInitialized,
  requestForkPermission,
} from '$lib/services/workflow/open-authoring';

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());
vi.mock('@sveltia/utils/misc', () => ({ sleep: vi.fn() }));
vi.mock('$lib/services/workflow/open-authoring', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  requestForkPermission: vi.fn(),
}));

describe('shared fork service', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    forkedRepository.current = undefined;
    openAuthoringInitialized.current = false;
  });

  describe('isOpenAuthoringConfiguredFor', () => {
    test('is on with the option for the given backend', () => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitea', open_authoring: true } });
      expect(isOpenAuthoringConfiguredFor('gitea')).toBe(true);
    });

    test('is on with the option for one of the given backend names', () => {
      cmsConfig.current = /** @type {any} */ ({
        backend: { name: 'forgejo', open_authoring: true },
      });
      expect(isOpenAuthoringConfiguredFor(['gitea', 'forgejo'])).toBe(true);
      expect(isOpenAuthoringConfiguredFor(['github', 'gitlab'])).toBe(false);
    });

    test('is off without the option, with another backend, or without a config', () => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitea' } });
      expect(isOpenAuthoringConfiguredFor('gitea')).toBe(false);

      cmsConfig.current = /** @type {any} */ ({
        backend: { name: 'gitea', open_authoring: 'true' },
      });
      expect(isOpenAuthoringConfiguredFor('gitea')).toBe(false);

      cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitea', open_authoring: true } });
      expect(isOpenAuthoringConfiguredFor('github')).toBe(false);

      cmsConfig.current = undefined;
      expect(isOpenAuthoringConfiguredFor('gitea')).toBe(false);
    });

    test('is off with Sveltia CMS Additions, which hands out the site’s own tokens', () => {
      cmsConfig.current = /** @type {any} */ ({
        backend: { name: 'gitea', open_authoring: true, auth_type: 'additions' },
      });
      expect(isOpenAuthoringConfiguredFor('gitea')).toBe(false);
    });
  });

  describe('resolveBranchRepository', () => {
    /** @type {any} */
    const repository = { owner: 'owner', repo: 'repo', branch: 'main' };

    test('is the workflow repository for a branch of its own', () => {
      expect(resolveBranchRepository(repository, 'cms/posts/hello')).toEqual({
        owner: 'owner',
        repo: 'repo',
        branch: 'cms/posts/hello',
      });

      forkedRepository.current = { owner: 'contributor', repo: 'repo' };
      expect(resolveBranchRepository(repository, 'cms/posts/hello')).toEqual({
        owner: 'contributor',
        repo: 'repo',
        branch: 'cms/posts/hello',
      });
    });

    test('is the contributor’s fork for the branch of a pull request from it', () => {
      expect(resolveBranchRepository(repository, 'acme/docs/website:cms/posts/hello')).toEqual({
        owner: 'acme/docs',
        repo: 'website',
        branch: 'cms/posts/hello',
      });
    });
  });

  describe('resolveSourceRepository', () => {
    /** @type {any} */
    const repository = { owner: 'owner', repo: 'repo', branch: 'main' };

    test('is the repository holding the workflow branch', () => {
      expect(resolveSourceRepository(repository, 'acme/website:cms/posts/hello')).toEqual({
        owner: 'acme',
        repo: 'website',
        branch: 'cms/posts/hello',
      });
    });

    test('is where the branch being worked on is without a workflow branch', () => {
      expect(resolveSourceRepository(repository, undefined)).toBe(repository);
    });
  });

  describe('resolveWorkflowRepository', () => {
    /** @type {any} */
    const repository = { owner: 'owner', repo: 'repo', branch: 'main' };

    test('is the configured repository without a fork', () => {
      expect(resolveWorkflowRepository(repository)).toEqual({ owner: 'owner', repo: 'repo' });
    });

    test('is the fork while contributing', () => {
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };
      expect(resolveWorkflowRepository(repository)).toEqual({
        owner: 'contributor',
        repo: 'repo',
      });
    });
  });

  describe('ensureForkPermission', () => {
    test('returns once the user agrees', async () => {
      vi.mocked(requestForkPermission).mockResolvedValue(true);

      await expect(
        ensureForkPermission({ repoPath: 'owner/repo', allowForking: true }),
      ).resolves.toBeUndefined();

      expect(requestForkPermission).toHaveBeenCalledWith('owner/repo');
    });

    test('stops when the service doesn’t allow forks', async () => {
      await expect(
        ensureForkPermission({ repoPath: 'owner/repo', allowForking: false }),
      ).rejects.toThrow('The repository does not allow forking');

      expect(requestForkPermission).not.toHaveBeenCalled();
    });

    test('stops when the user declines', async () => {
      vi.mocked(requestForkPermission).mockResolvedValue(false);

      await expect(
        ensureForkPermission({ repoPath: 'owner/repo', allowForking: true }),
      ).rejects.toThrow('Permission to fork the repository was declined');
    });
  });

  describe('createForkError', () => {
    test('logs the failure and creates an error naming the repository', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const ex = new Error('Forbidden');
      const result = createForkError('owner/repo', ex);

      expect(result.message).toBe('Failed to fork the repository.');
      expect(result.cause).toEqual(
        expect.objectContaining({ message: 'open_authoring.fork_failed' }),
      );
      expect(_).toHaveBeenCalledWith('open_authoring.fork_failed', {
        values: { repo: 'owner/repo' },
      });
      expect(error).toHaveBeenCalledWith('Failed to fork the repository.', ex);
    });
  });

  describe('pollForFork', () => {
    test('returns as soon as the fork is ready', async () => {
      const checkFork = vi.fn().mockResolvedValue('ready');

      await expect(pollForFork({ repoPath: 'me/repo', checkFork })).resolves.toBeUndefined();
      expect(checkFork).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    });

    test('waits between attempts until the copy is done', async () => {
      const checkFork = vi.fn().mockResolvedValueOnce('pending').mockResolvedValueOnce('ready');

      await pollForFork({ repoPath: 'me/repo', checkFork });
      expect(checkFork).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledTimes(1);
    });

    test('gives up as soon as the service says the copy failed', async () => {
      const checkFork = vi.fn().mockResolvedValue('failed');

      await expect(pollForFork({ repoPath: 'me/repo', checkFork })).rejects.toThrow(
        'The fork could not be created.',
      );

      expect(checkFork).toHaveBeenCalledTimes(1);
    });

    test('gives up after the last attempt', async () => {
      const checkFork = vi.fn().mockResolvedValue('pending');

      await expect(
        pollForFork({ repoPath: 'me/repo', checkFork, attemptsLeft: 2 }),
      ).rejects.toThrow('Timed out waiting for the fork to be created.');

      expect(checkFork).toHaveBeenCalledTimes(2);
    });
  });

  describe('runOpenAuthoringSetUp', () => {
    test('flags the set-up as done', async () => {
      const setUp = vi.fn(async () => {
        forkedRepository.current = { owner: 'contributor', repo: 'repo' };
      });

      await runOpenAuthoringSetUp(setUp);
      expect(forkedRepository.current).toEqual({ owner: 'contributor', repo: 'repo' });
      expect(openAuthoringInitialized.current).toBe(true);
    });

    test('clears a fork left over from an earlier session', async () => {
      forkedRepository.current = { owner: 'previous', repo: 'repo' };
      openAuthoringInitialized.current = true;

      // A maintainer’s set-up records no fork
      await runOpenAuthoringSetUp(async () => {});
      expect(forkedRepository.current).toBeUndefined();
      expect(openAuthoringInitialized.current).toBe(true);
    });

    test('leaves the set-up unflagged when it fails', async () => {
      await expect(
        runOpenAuthoringSetUp(async () => {
          throw new Error('No access to the repository');
        }),
      ).rejects.toThrow('No access to the repository');

      expect(openAuthoringInitialized.current).toBe(false);
    });
  });

  describe('setUpForkFor', () => {
    const fork = { owner: 'contributor', repo: 'repo' };

    /**
     * Create the set-up hooks.
     * @param {object} [options] Options.
     * @param {boolean} [options.canWrite] Whether the user can write to the repository.
     * @param {{ owner: string, repo: string }} [options.existingFork] Existing fork.
     * @returns {any} Arguments.
     */
    const createArgs = ({ canWrite = false, existingFork = undefined } = {}) => ({
      repository: { owner: 'owner', repo: 'repo', branch: '' },
      fetchAccess: vi.fn(async () => ({ canWrite, allowForking: true })),
      fetchDefaultBranchName: vi.fn(async () => {}),
      fetchFork: vi.fn(async () => existingFork),
      prepareFork: vi.fn(async () => {}),
      fetchForkingAllowed: vi.fn(({ allowForking }) => allowForking),
      createFork: vi.fn(async () => fork),
    });

    test('leaves a maintainer on the configured repository', async () => {
      const args = createArgs({ canWrite: true });

      await setUpForkFor(args);
      expect(args.fetchDefaultBranchName).not.toHaveBeenCalled();
      expect(args.fetchFork).not.toHaveBeenCalled();
      expect(forkedRepository.current).toBeUndefined();
    });

    test('takes an existing fork once it’s prepared', async () => {
      const args = createArgs({ existingFork: fork });

      await setUpForkFor(args);
      expect(args.fetchDefaultBranchName).toHaveBeenCalledOnce();
      expect(args.prepareFork).toHaveBeenCalledWith(fork);
      expect(args.createFork).not.toHaveBeenCalled();
      expect(forkedRepository.current).toEqual(fork);
    });

    test('creates a fork with the user’s permission', async () => {
      const args = createArgs();

      vi.mocked(requestForkPermission).mockResolvedValue(true);
      await setUpForkFor(args);
      expect(args.fetchForkingAllowed).toHaveBeenCalledWith({
        canWrite: false,
        allowForking: true,
      });
      expect(requestForkPermission).toHaveBeenCalledWith('owner/repo');
      expect(args.prepareFork).not.toHaveBeenCalled();
      expect(forkedRepository.current).toEqual(fork);
    });

    test('looks up the fork while the branch name is resolved', async () => {
      const args = createArgs({ existingFork: fork });
      const branch = Promise.withResolvers();

      args.fetchDefaultBranchName.mockReturnValue(branch.promise);

      const promise = setUpForkFor(args);

      await vi.waitFor(() => expect(args.fetchDefaultBranchName).toHaveBeenCalledOnce());
      expect(args.fetchFork).toHaveBeenCalledOnce();
      // The fork isn’t prepared until the branch name is known
      expect(args.prepareFork).not.toHaveBeenCalled();
      branch.resolve(undefined);
      await promise;
      expect(args.prepareFork).toHaveBeenCalledWith(fork);
      expect(forkedRepository.current).toEqual(fork);
    });

    test('reports a failure to resolve the branch name over a failed fork lookup', async () => {
      const args = createArgs();

      args.fetchDefaultBranchName.mockRejectedValue(new Error('Branch not found'));
      args.fetchFork.mockRejectedValue(new Error('Fork lookup failed'));

      await expect(setUpForkFor(args)).rejects.toThrow('Branch not found');
    });

    test('reports a failed fork lookup once the branch name is resolved', async () => {
      const args = createArgs();

      args.fetchFork.mockRejectedValue(new Error('Fork lookup failed'));

      await expect(setUpForkFor(args)).rejects.toThrow('Fork lookup failed');
      expect(args.createFork).not.toHaveBeenCalled();
    });

    test('works without the optional hooks', async () => {
      const args = createArgs({ existingFork: fork });

      delete args.fetchDefaultBranchName;
      delete args.prepareFork;

      await setUpForkFor(args);
      expect(forkedRepository.current).toEqual(fork);
    });

    test('doesn’t resolve a branch name that’s known already', async () => {
      const args = createArgs({ existingFork: fork });

      args.repository.branch = 'main';

      await setUpForkFor(args);
      expect(args.fetchDefaultBranchName).not.toHaveBeenCalled();
      expect(forkedRepository.current).toEqual(fork);
    });

    test('creates no fork when the user declines', async () => {
      const args = createArgs();

      vi.mocked(requestForkPermission).mockResolvedValue(false);
      await expect(setUpForkFor(args)).rejects.toThrow(
        'Permission to fork the repository was declined',
      );
      expect(args.createFork).not.toHaveBeenCalled();
      expect(forkedRepository.current).toBeUndefined();
    });
  });

  describe('checkDirectCommitAllowed', () => {
    test('lets a maintainer commit anywhere', () => {
      expect(() => checkDirectCommitAllowed({ commitType: 'create' })).not.toThrow();
      expect(() =>
        checkDirectCommitAllowed({ commitType: 'create', branch: 'cms/posts/hello' }),
      ).not.toThrow();
    });

    test('lets a contributor commit to a workflow branch', () => {
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      expect(() =>
        checkDirectCommitAllowed({ commitType: 'create', branch: 'cms/posts/hello' }),
      ).not.toThrow();
    });

    test('stops a contributor committing to the configured branch', () => {
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      expect(() => checkDirectCommitAllowed({ commitType: 'create' })).toThrow(
        'Cannot commit directly to the configured repository',
      );
    });
  });

  describe('checkDirectCommitAllowed with a change set', () => {
    const branch = 'cms/contributor/repo/=changes/spring-3f2a9c';
    const repository = /** @type {any} */ ({ branch });

    beforeEach(() => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name: 'github' } });
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };
      changeSet.current = { id: 'spring-3f2a9c', branch };
    });

    afterEach(() => {
      changeSet.current = undefined;
    });

    test('lets a contributor commit to the branch of the set in their fork', () => {
      expect(() => checkDirectCommitAllowed({ commitType: 'update' }, repository)).not.toThrow();
    });

    test('stops a commit to any other branch', () => {
      expect(() =>
        checkDirectCommitAllowed({ commitType: 'update' }, /** @type {any} */ ({ branch: 'main' })),
      ).toThrow('Cannot commit directly to the configured repository');
      expect(() => checkDirectCommitAllowed({ commitType: 'update' })).toThrow(
        'Cannot commit directly to the configured repository',
      );
    });

    test('stops a commit before the set has been moved to the fork', () => {
      changeSet.current = { id: 'spring-3f2a9c', branch: 'cms/=changes/spring-3f2a9c' };

      expect(() =>
        checkDirectCommitAllowed(
          { commitType: 'update' },
          /** @type {any} */ ({ branch: 'cms/=changes/spring-3f2a9c' }),
        ),
      ).toThrow('Cannot commit directly to the configured repository');
    });
  });

  describe('setUpForkFor with a change set', () => {
    /**
     * Create the arguments for a contributor who has a fork already.
     * @param {Record<string, any>} repository Repository info.
     * @returns {any} Arguments.
     */
    const createArgs = (repository) => ({
      repository,
      fetchAccess: vi.fn().mockResolvedValue({ canWrite: false }),
      fetchDefaultBranchName: vi.fn(async () => {
        repository.branch = 'main';

        return 'main';
      }),
      fetchFork: vi.fn().mockResolvedValue({ owner: 'contributor', repo: 'repo' }),
      prepareFork: vi.fn(),
    });

    beforeEach(() => {
      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
    });

    afterEach(() => {
      changeSet.current = undefined;
    });

    test('looks the base branch up without leaving the branch of the set', async () => {
      const repository = { owner: 'owner', repo: 'repo', branch: 'cms/=changes/a' };
      const args = createArgs(repository);

      await setUpForkFor(args);

      expect(repository).toEqual({
        owner: 'owner',
        repo: 'repo',
        branch: 'cms/=changes/a',
        baseBranch: 'main',
      });
      expect(args.prepareFork).toHaveBeenCalled();
    });

    test('takes the base branch known', async () => {
      const args = createArgs({ branch: 'cms/=changes/a', baseBranch: 'main' });

      await setUpForkFor(args);

      expect(args.fetchDefaultBranchName).not.toHaveBeenCalled();
    });

    test('leaves the lookup to later when the service doesn’t need it', async () => {
      const args = createArgs({ branch: 'cms/=changes/a' });

      delete args.fetchDefaultBranchName;
      await expect(setUpForkFor(args)).resolves.toBeUndefined();
    });
  });

  describe('fork sync warnings', () => {
    const fork = { owner: 'contributor', repo: 'site' };

    test('warns about a sync request that failed, with the error', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = new Error('Network error');

      warnForkSyncError(fork, error);

      expect(warn).toHaveBeenCalledWith(
        'Failed to sync the contributor/site fork with the upstream repository.',
        error,
      );
      warn.mockRestore();
    });

    test('warns about a fork that can’t be fast-forwarded', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      warnForkNotFastForwarded(fork);

      expect(warn).toHaveBeenCalledWith(
        'The contributor/site fork could not be fast-forwarded to the upstream repository.',
      );
      warn.mockRestore();
    });
  });
});
