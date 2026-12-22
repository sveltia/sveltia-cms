// @ts-nocheck
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import { resolveBaseBranch } from '$lib/services/backends/git/shared/repository';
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

  test('reads the file from the base branch while working on a change set', async () => {
    const args = createArgs({ branch: 'cms/@changes/a' });

    changeSet.current = { id: 'a', branch: 'cms/@changes/a' };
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
    expect(args.repository.branch).toBe('cms/@changes/a');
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
