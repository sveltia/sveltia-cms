// @ts-nocheck
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { branchSelection, changeSet } from '$lib/services/backends/branch-selection';
import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import { resolveBaseBranch } from '$lib/services/backends/git/shared/repository';
import { cmsConfig } from '$lib/services/config';
import { forkedRepository, openAuthoringInitialized } from '$lib/services/workflow/open-authoring';

import { fetchRepositoryFiles, fetchRepositoryFileText } from './files';

vi.mock('$lib/services/backends/git/shared/fetch');

describe('fetchRepositoryFiles()', () => {
  const repository = { owner: 'owner', repo: 'repo', branch: 'main' };
  const lastCommit = { hash: 'abc', message: 'Update' };

  /**
   * Create the arguments.
   * @param {boolean} [openAuthoring] Whether Open Authoring is configured.
   * @returns {any} Arguments.
   */
  const createArgs = (openAuthoring = false) => ({
    isOpenAuthoringConfigured: vi.fn(() => openAuthoring),
    initOpenAuthoring: vi.fn().mockResolvedValue(undefined),
    repository,
    checkAccess: vi.fn(),
    checkBranchAccess: vi.fn(),
    fetchDefaultBranchName: vi.fn(),
    fetchLastCommit: vi.fn(),
    lastCommit,
    fetchFileList: vi.fn(),
    fetchFileContents: vi.fn(),
  });

  beforeEach(() => {
    forkedRepository.current = undefined;
    openAuthoringInitialized.current = false;
    vi.mocked(fetchAndParseFiles).mockResolvedValue(undefined);
  });

  test('hands the access checks and the rest of the arguments over', async () => {
    const args = createArgs();
    const fetchFileMetadata = vi.fn();

    await fetchRepositoryFiles({ ...args, fetchFileMetadata });

    expect(args.initOpenAuthoring).not.toHaveBeenCalled();
    expect(fetchAndParseFiles).toHaveBeenCalledWith({
      repository,
      checkAccess: args.checkAccess,
      checkBranchAccess: args.checkBranchAccess,
      fetchDefaultBranchName: args.fetchDefaultBranchName,
      fetchLastCommit: args.fetchLastCommit,
      lastCommit,
      fetchFileList: args.fetchFileList,
      fetchFileContents: args.fetchFileContents,
      fetchFileMetadata,
    });
    expect(vi.mocked(fetchAndParseFiles).mock.calls[0][0]).not.toHaveProperty(
      'isOpenAuthoringConfigured',
    );
  });

  test('sets the fork up before the files are fetched, skipping the access check', async () => {
    const args = createArgs(true);

    await fetchRepositoryFiles(args);

    expect(args.initOpenAuthoring).toHaveBeenCalledBefore(vi.mocked(fetchAndParseFiles));
    expect(fetchAndParseFiles).toHaveBeenCalledWith(
      expect.objectContaining({
        checkAccess: undefined,
        checkBranchAccess: args.checkBranchAccess,
      }),
    );
  });

  test('leaves the fork alone once it has been set up', async () => {
    const args = createArgs(true);

    openAuthoringInitialized.current = true;
    await fetchRepositoryFiles(args);

    expect(args.initOpenAuthoring).not.toHaveBeenCalled();
    expect(fetchAndParseFiles).toHaveBeenCalledWith(
      expect.objectContaining({ checkAccess: undefined }),
    );
  });

  test('skips the branch check for a contributor, whose changes go to their fork', async () => {
    const args = createArgs(true);

    openAuthoringInitialized.current = true;
    forkedRepository.current = { owner: 'contributor', repo: 'fork' };
    await fetchRepositoryFiles(args);

    expect(fetchAndParseFiles).toHaveBeenCalledWith(
      expect.objectContaining({ checkBranchAccess: undefined }),
    );
  });
});

describe('fetchRepositoryFiles() with a change set', () => {
  const lastCommit = { hash: 'abc', message: 'Update' };
  const startBranch = 'cms/=changes/spring-3f2a9c';
  const forkBranch = 'cms/contributor/site/=changes/spring-3f2a9c';

  /**
   * Create the arguments for a site with Open Authoring.
   * @param {object} [options] Options.
   * @param {boolean} [options.contributor] Whether the set-up ends on a fork.
   * @returns {any} Arguments.
   */
  const createArgs = ({ contributor = true } = {}) => ({
    isOpenAuthoringConfigured: vi.fn(() => true),
    initOpenAuthoring: vi.fn(async () => {
      forkedRepository.current = contributor ? { owner: 'contributor', repo: 'site' } : undefined;
      openAuthoringInitialized.current = true;
    }),
    repository: {
      owner: 'owner',
      repo: 'repo',
      branch: startBranch,
      baseBranch: 'main',
      repoURL: 'https://github.com/owner/repo',
    },
    getBaseURLs: vi.fn((repoURL, branch) => ({
      treeBaseURL: `${repoURL}/tree/${branch}`,
      blobBaseURL: `${repoURL}/blob/${branch}`,
      commitBaseURL: `${repoURL}/commit`,
    })),
    fetchDefaultBranchName: vi.fn(),
    fetchLastCommit: vi.fn(),
    lastCommit,
    fetchFileList: vi.fn(),
    fetchFileContents: vi.fn(),
  });

  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'github' } });
    forkedRepository.current = undefined;
    openAuthoringInitialized.current = false;
    changeSet.current = { id: 'spring-3f2a9c', branch: startBranch };
    vi.mocked(fetchAndParseFiles).mockResolvedValue(undefined);
  });

  afterEach(() => {
    changeSet.current = undefined;
    forkedRepository.current = undefined;
  });

  test('points the repository at a set on record in the fork, as after being offline', async () => {
    const args = createArgs();

    changeSet.current = { id: 'spring-3f2a9c', branch: forkBranch };
    await fetchRepositoryFiles(args);

    expect(args.repository.branch).toBe(forkBranch);
    expect(args.repository.blobBaseURL).toBe(
      `https://github.com/contributor/site/blob/${forkBranch}`,
    );
  });

  test('moves the set to the fork before the files are fetched', async () => {
    const args = createArgs();

    vi.mocked(fetchAndParseFiles).mockImplementation(async () => {
      expect(args.repository.branch).toBe(forkBranch);
    });
    await fetchRepositoryFiles(args);

    expect(changeSet.current).toEqual({ id: 'spring-3f2a9c', branch: forkBranch });
    expect(args.repository).toMatchObject({
      owner: 'owner',
      repo: 'repo',
      baseBranch: 'main',
      treeBaseURL: `https://github.com/contributor/site/tree/${forkBranch}`,
      blobBaseURL: `https://github.com/contributor/site/blob/${forkBranch}`,
    });
    expect(vi.mocked(fetchAndParseFiles).mock.calls[0][0]).not.toHaveProperty('getBaseURLs');

    // Nothing is left to move on a later call
    args.getBaseURLs.mockClear();
    await fetchRepositoryFiles(args);
    expect(args.getBaseURLs).not.toHaveBeenCalled();
  });

  test('leaves the set of a maintainer in the configured repository', async () => {
    const args = createArgs({ contributor: false });

    await fetchRepositoryFiles(args);

    expect(changeSet.current?.branch).toBe(startBranch);
    expect(args.getBaseURLs).not.toHaveBeenCalled();
  });

  test('moves the set back for a maintainer signing in after a contributor', async () => {
    const args = createArgs({ contributor: false });

    changeSet.current = { id: 'spring-3f2a9c', branch: forkBranch };
    args.repository.branch = forkBranch;
    await fetchRepositoryFiles(args);

    expect(args.repository.branch).toBe(startBranch);
    expect(args.repository.blobBaseURL).toBe(`https://github.com/owner/repo/blob/${startBranch}`);
  });

  test('doesn’t check the branch of the set when the private file is missing', async () => {
    const args = createArgs();
    const fetchText = vi.fn().mockResolvedValue(undefined);

    await expect(fetchRepositoryFileText({ ...args, fetchText })).resolves.toBeUndefined();
    expect(fetchText).toHaveBeenCalledWith('main');
    expect(args.fetchLastCommit).not.toHaveBeenCalled();
  });
});

describe('fetchRepositoryFileText()', () => {
  /**
   * Create the arguments.
   * @param {object} [options] Options.
   * @param {string} [options.branch] Configured branch.
   * @param {boolean} [options.openAuthoring] Whether Open Authoring is configured.
   * @param {boolean} [options.withCheck] Whether an access check applies.
   * @returns {any} Arguments.
   */
  const createArgs = ({ branch = 'main', openAuthoring = false, withCheck = true } = {}) => ({
    repository: { owner: 'owner', repo: 'repo', branch },
    fetchDefaultBranchName: vi.fn().mockResolvedValue('develop'),
    fetchLastCommit: vi.fn().mockResolvedValue({ hash: 'abc', message: 'Update' }),
    checkAccess: withCheck ? vi.fn().mockResolvedValue(undefined) : undefined,
    isOpenAuthoringConfigured: vi.fn(() => openAuthoring),
    fetchText: vi.fn().mockResolvedValue('app_title: Acme'),
  });

  test('reads the file on the configured branch without checking the access', async () => {
    const args = createArgs();

    await expect(fetchRepositoryFileText(args)).resolves.toBe('app_title: Acme');
    expect(args.fetchText).toHaveBeenCalledWith('main');
    expect(args.fetchDefaultBranchName).not.toHaveBeenCalled();
    expect(args.checkAccess).not.toHaveBeenCalled();
  });

  describe('with a branch chosen in the URL', () => {
    /**
     * Create the arguments, with the `branch` URL parameter selecting another branch.
     * @param {string} [configured] Configured branch.
     * @returns {any} Arguments.
     */
    const createOverriddenArgs = (configured) => {
      branchSelection.current = { branch: 'evil', overridden: true, configured };

      return createArgs({ branch: 'evil' });
    };

    afterEach(() => {
      branchSelection.current = { branch: undefined, overridden: false };
      changeSet.current = undefined;
    });

    test('reads the file from the configured branch', async () => {
      const args = createOverriddenArgs('main');

      await fetchRepositoryFileText(args);

      expect(args.fetchText).toHaveBeenCalledExactlyOnceWith('main');
      expect(args.fetchDefaultBranchName).not.toHaveBeenCalled();
      expect(args.repository.branch).toBe('evil');
    });

    test('reads the file from the default branch when none is configured', async () => {
      const args = createOverriddenArgs();

      args.fetchDefaultBranchName.mockImplementation(async () => {
        args.repository.branch = 'develop';

        return 'develop';
      });

      await fetchRepositoryFileText(args);

      expect(args.fetchText).toHaveBeenCalledExactlyOnceWith('develop');
      expect(args.repository.branch).toBe('evil');
    });

    test('reads a file of the site itself from the chosen branch', async () => {
      const args = createOverriddenArgs('main');

      await fetchRepositoryFileText({ ...args, working: true });

      expect(args.fetchText).toHaveBeenCalledExactlyOnceWith('evil');
      expect(args.fetchDefaultBranchName).not.toHaveBeenCalled();
    });

    test.each([
      ['main', 'main'],
      [undefined, 'develop'],
    ])('ignores it as the base of a change set, configured: %s', async (configured, expected) => {
      const args = createOverriddenArgs(configured);

      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
      args.repository.branch = 'cms/=changes/a';
      args.repository.baseBranch = 'evil';

      await fetchRepositoryFileText(args);

      expect(args.fetchText).toHaveBeenCalledExactlyOnceWith(expected);
      expect(args.repository).toMatchObject({ branch: 'cms/=changes/a', baseBranch: 'evil' });
    });
  });

  test('reads the file from the base branch while working on a change set', async () => {
    const args = createArgs({ branch: 'cms/=changes/a' });

    changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
    args.repository.baseBranch = 'main';
    await fetchRepositoryFileText(args);
    expect(args.fetchText).toHaveBeenLastCalledWith('main');
    await expect(resolveBaseBranch(args.repository, args.fetchDefaultBranchName)).resolves.toBe(
      'main',
    );
    expect(args.fetchDefaultBranchName).not.toHaveBeenCalled();

    // With no branch configured, the default one is looked up, and the set stays the one worked on
    args.repository.baseBranch = undefined;
    args.fetchDefaultBranchName.mockImplementation(async () => {
      args.repository.branch = 'develop';

      return 'develop';
    });
    await fetchRepositoryFileText(args);
    expect(args.fetchText).toHaveBeenLastCalledWith('develop');
    expect(args.repository.branch).toBe('cms/=changes/a');
    changeSet.current = undefined;
  });

  test('looks up the default branch when none is configured', async () => {
    const args = createArgs({ branch: '' });

    await fetchRepositoryFileText(args);

    expect(args.fetchText).toHaveBeenCalledWith('develop');
  });

  test('checks the access when the file is missing', async () => {
    const args = createArgs();

    args.fetchText.mockResolvedValue(undefined);

    await expect(fetchRepositoryFileText(args)).resolves.toBeUndefined();
    expect(args.checkAccess).toHaveBeenCalledOnce();

    args.checkAccess.mockRejectedValue(new Error('Not a collaborator'));

    await expect(fetchRepositoryFileText(args)).rejects.toThrow('Not a collaborator');
  });

  test('reports a configured branch that doesn’t exist rather than a missing file', async () => {
    const args = createArgs();

    args.fetchText.mockResolvedValue(undefined);
    args.fetchLastCommit.mockRejectedValue(new Error('Branch not found'));

    await expect(fetchRepositoryFileText(args)).rejects.toThrow('Branch not found');
  });

  test('doesn’t check a default branch that has just been looked up', async () => {
    const args = createArgs({ branch: '' });

    args.fetchText.mockResolvedValue(undefined);

    await expect(fetchRepositoryFileText(args)).resolves.toBeUndefined();
    expect(args.fetchLastCommit).not.toHaveBeenCalled();
  });

  test('reports the access error rather than a failed branch lookup', async () => {
    const args = createArgs({ branch: '' });

    args.fetchDefaultBranchName.mockRejectedValue(new Error('Repository not found'));
    args.checkAccess.mockRejectedValue(new Error('Not a collaborator'));

    await expect(fetchRepositoryFileText(args)).rejects.toThrow('Not a collaborator');
  });

  test('reports the failure itself when the access is fine', async () => {
    const args = createArgs();

    args.fetchText.mockRejectedValue(new Error('Server error'));

    await expect(fetchRepositoryFileText(args)).rejects.toThrow('Server error');
    expect(args.checkAccess).toHaveBeenCalledOnce();
  });

  test.each([
    ['with Open Authoring', { openAuthoring: true }],
    ['without an access check', { withCheck: false }],
  ])('doesn’t check the access %s', async (_label, options) => {
    const args = createArgs(options);

    args.fetchText.mockResolvedValue(undefined);

    await expect(fetchRepositoryFileText(args)).resolves.toBeUndefined();
    expect(args.checkAccess?.mock.calls.length ?? 0).toBe(0);

    args.fetchText.mockRejectedValue(new Error('Server error'));

    await expect(fetchRepositoryFileText(args)).rejects.toThrow('Server error');
  });
});
