import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { lockedBranch } from '$lib/services/backends/branch-access';
import { changeSet } from '$lib/services/backends/branch-selection';
import {
  checkBranchAccess,
  checkRepositoryAccess,
  fetchDefaultBranchName,
  fetchLastCommit,
  fetchProjectBranchHead,
  fetchProjectPermissions,
  getBaseURLs,
  getBranchPath,
  getProjectId,
  parseProjectPath,
  recordUnbornSetBranch,
  repository,
} from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { unbornSetBranch } from '$lib/services/backends/git/shared/working-repository';
import { NetworkError } from '$lib/services/utils/networking';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

// Mock dependencies
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);

describe('GitLab repository service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('repository object', () => {
    test('has expected structure', () => {
      expect(repository).toBeDefined();
      expect(typeof repository).toBe('object');
    });
  });

  describe('parseProjectPath', () => {
    test('splits a nested namespace from the project name', () => {
      expect(parseProjectPath('group/subgroup/project')).toEqual({
        owner: 'group/subgroup',
        repo: 'project',
      });

      expect(parseProjectPath('owner/repo')).toEqual({ owner: 'owner', repo: 'repo' });
    });

    test('returns nothing for a path without a namespace', () => {
      expect(parseProjectPath('project')).toEqual({});
    });
  });

  describe('getProjectId', () => {
    test('returns the percent-encoded project path', () => {
      Object.assign(repository, { owner: 'group/subgroup', repo: 'project' });

      expect(getProjectId()).toBe('group%2Fsubgroup%2Fproject');
    });

    test('addresses another project, such as an Open Authoring contributor’s fork', () => {
      expect(getProjectId({ owner: 'contributor', repo: 'project' })).toBe('contributor%2Fproject');
    });
  });

  describe('getBranchPath', () => {
    test('returns the REST API path of the branch with both names percent-encoded', () => {
      Object.assign(repository, { owner: 'group/subgroup', repo: 'project' });

      expect(getBranchPath('cms/posts/c#-tips')).toBe(
        '/projects/group%2Fsubgroup%2Fproject/repository/branches/cms%2Fposts%2Fc%23-tips',
      );
    });

    test('addresses a branch in another project, such as a contributor’s fork', () => {
      expect(getBranchPath('cms/posts/hello', { owner: 'contributor', repo: 'project' })).toBe(
        '/projects/contributor%2Fproject/repository/branches/cms%2Fposts%2Fhello',
      );
    });
  });

  describe('fetchProjectBranchHead', () => {
    test('reads the commit the branch points at in the configured project', async () => {
      Object.assign(repository, { owner: 'group', repo: 'project' });
      vi.mocked(fetchAPI).mockResolvedValue({ commit: { id: 'abc123' } });

      await expect(fetchProjectBranchHead('main')).resolves.toBe('abc123');
      expect(fetchAPI).toHaveBeenCalledWith('/projects/group%2Fproject/repository/branches/main');
    });

    test('reads a branch in another project, such as a contributor’s fork', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ commit: { id: 'abc123' } });

      await expect(
        fetchProjectBranchHead('cms/x', { owner: 'contributor', repo: 'project' }),
      ).resolves.toBe('abc123');
      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/contributor%2Fproject/repository/branches/cms%2Fx',
      );
    });

    test('answers undefined for a branch that doesn’t exist', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 404 } }),
      );

      await expect(fetchProjectBranchHead('gone')).resolves.toBeUndefined();
    });

    test('raises any other failure', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 500 } }),
      );

      await expect(fetchProjectBranchHead('main')).rejects.toThrow();
    });
  });

  describe('fetchLastCommit', () => {
    test('returns last commit hash and message successfully', async () => {
      const mockResponse = {
        project: {
          repository: {
            tree: {
              lastCommit: {
                sha: 'abc123',
                message: 'Test commit message',
              },
            },
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockResponse);
      Object.assign(repository, { branch: 'main' });

      const result = await fetchLastCommit();

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('query($fullPath: ID!, $branch: String!)'),
        // GitLab takes a bare name as the tag of the same name
        { branch: 'refs/heads/main' },
      );
      expect(result).toEqual({
        hash: 'abc123',
        message: 'Test commit message',
      });
    });

    test('throws error when project is not found', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({ project: null });

      await expect(fetchLastCommit()).rejects.toThrow('Failed to retrieve the last commit hash.');
    });

    test('throws error when branch is not found', async () => {
      const mockResponse = {
        project: {
          repository: {
            tree: null,
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockResponse);

      await expect(fetchLastCommit()).rejects.toThrow('Failed to retrieve the last commit hash.');
    });

    test('throws error when lastCommit is not found', async () => {
      const mockResponse = {
        project: {
          repository: {
            tree: {},
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockResponse);

      await expect(fetchLastCommit()).rejects.toThrow('Failed to retrieve the last commit hash.');
    });
  });

  describe('getBaseURLs', () => {
    test('returns correct URLs for repository with branch', () => {
      const repoURL = 'https://gitlab.com/owner/repo';
      const branch = 'main';
      const result = getBaseURLs(repoURL, branch);

      expect(result).toEqual({
        treeBaseURL: `${repoURL}/-/tree/${branch}`,
        blobBaseURL: `${repoURL}/-/blob/${branch}`,
        commitBaseURL: `${repoURL}/-/commit`,
      });
    });

    test('encodes a branch name with a character that ends a URL path', () => {
      const repoURL = 'https://gitlab.com/owner/repo';
      const result = getBaseURLs(repoURL, 'cms/posts/c#');

      expect(result.treeBaseURL).toBe(`${repoURL}/-/tree/cms/posts/c%23`);
      expect(result.blobBaseURL).toBe(`${repoURL}/-/blob/cms/posts/c%23`);
    });

    test('handles undefined branch', () => {
      const repoURL = 'https://gitlab.com/owner/repo';
      const result = getBaseURLs(repoURL, undefined);

      expect(result).toEqual({
        treeBaseURL: repoURL,
        blobBaseURL: '',
        commitBaseURL: `${repoURL}/-/commit`,
      });
    });
  });

  describe('checkRepositoryAccess', () => {
    beforeEach(() => {
      Object.assign(repository, { owner: 'test-owner', repo: 'test-repo' });
    });

    test('succeeds when the user can push to the repository', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { userPermissions: { pushCode: true } },
      });

      await expect(checkRepositoryAccess()).resolves.toBeUndefined();
      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('pushCode'));
    });

    test('says write access is missing when the user has a role lower than Developer', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { userPermissions: { pushCode: false } },
      });

      await expect(checkRepositoryAccess()).rejects.toMatchObject({
        message: 'Not a collaborator of the repository',
        cause: { message: 'repository_no_write_access:{"repo":"test-repo"}' },
      });
    });

    test('says there is no access when the project is not visible to the user', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({ project: null });

      await expect(checkRepositoryAccess()).rejects.toMatchObject({
        message: 'Not a collaborator of the repository',
        cause: { message: 'repository_no_access:{"repo":"test-repo"}' },
      });
    });

    test('reports a failed check rather than a raw error when the request fails', async () => {
      vi.mocked(fetchGraphQL).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 500 } }),
      );

      await expect(checkRepositoryAccess()).rejects.toThrow(
        'Failed to check the repository permission.',
      );

      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Failed to send the request'));

      await expect(checkRepositoryAccess()).rejects.toThrow(
        'Failed to check the repository permission.',
      );
    });

    test('passes on a network error', async () => {
      const error = new NetworkError('No answer');

      vi.mocked(fetchGraphQL).mockRejectedValue(error);
      await expect(checkRepositoryAccess()).rejects.toBe(error);
    });

    test('reports a failed check when the GraphQL endpoint is missing', async () => {
      vi.mocked(fetchGraphQL).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 404 } }),
      );

      await expect(checkRepositoryAccess()).rejects.toThrow(
        'Failed to check the repository permission.',
      );
    });

    test('treats an expired token as no access', async () => {
      vi.mocked(fetchGraphQL).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 401 } }),
      );

      await expect(checkRepositoryAccess()).rejects.toThrow('Not a collaborator of the repository');
    });
  });

  describe('fetchProjectPermissions', () => {
    beforeEach(() => {
      Object.assign(repository, { owner: 'test-owner', repo: 'test-repo' });
    });

    test('tells whether the project is visible and whether the user can push to it', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { userPermissions: { pushCode: true } },
      });
      await expect(fetchProjectPermissions()).resolves.toEqual({ found: true, canPush: true });

      vi.mocked(fetchGraphQL).mockResolvedValue({ project: null });
      await expect(fetchProjectPermissions()).resolves.toEqual({ found: false, canPush: false });
    });

    test.each([401, 403])('treats a %s as no access', async (status) => {
      // Open Authoring reads the permissions with this as well, so an expired token sends the user
      // back to the sign-in form there too
      vi.mocked(fetchGraphQL).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status } }),
      );

      await expect(fetchProjectPermissions()).rejects.toThrow(
        'Not a collaborator of the repository',
      );
    });

    test('reports a failed check on a rate limit', async () => {
      vi.mocked(fetchGraphQL).mockRejectedValue(
        new Error('Too Many Requests', { cause: { status: 429 } }),
      );

      await expect(fetchProjectPermissions()).rejects.toThrow(
        'Failed to check the repository permission.',
      );
    });
  });

  describe('checkBranchAccess', () => {
    beforeEach(() => {
      Object.assign(repository, { owner: 'test-owner', repo: 'test-repo', branch: 'release/1.0' });
      lockedBranch.current = undefined;
    });

    test('leaves the branch writable when the user can push to it', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ name: 'release/1.0', can_push: true });

      await checkBranchAccess();

      expect(lockedBranch.current).toBeUndefined();
      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/branches/release%2F1.0',
      );
    });

    test('locks the branch when the user can’t push to it', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ name: 'release/1.0', can_push: false });

      await checkBranchAccess();

      expect(lockedBranch.current).toBe('release/1.0');
    });

    test('unlocks the branch when the user can push to it again', async () => {
      lockedBranch.current = 'release/1.0';
      vi.mocked(fetchAPI).mockResolvedValue({ name: 'release/1.0', can_push: true });

      await checkBranchAccess();

      expect(lockedBranch.current).toBeUndefined();
    });

    test('leaves the branch writable when the request fails', async () => {
      lockedBranch.current = 'release/1.0';
      vi.mocked(fetchAPI).mockRejectedValue(new Error('Not Found'));

      await expect(checkBranchAccess()).resolves.toBeUndefined();
      expect(lockedBranch.current).toBeUndefined();
    });

    test('leaves the branch writable when the branch is unknown', async () => {
      Object.assign(repository, { branch: undefined });

      await checkBranchAccess();

      expect(lockedBranch.current).toBeUndefined();
      expect(fetchAPI).not.toHaveBeenCalled();
    });
  });

  describe('fetchDefaultBranchName', () => {
    test('fetches default branch name successfully', async () => {
      Object.assign(repository, {
        owner: 'test-owner',
        repo: 'test-repo',
        repoURL: 'https://gitlab.com/test-owner/test-repo',
      });

      const mockResponse = {
        project: {
          repository: {
            rootRef: 'main',
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockResponse);

      const result = await fetchDefaultBranchName();

      expect(result).toBe('main');
      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('query'));
    });

    test('throws error when project not found', async () => {
      Object.assign(repository, {
        owner: 'test-owner',
        repo: 'nonexistent-repo',
      });

      const mockResponse = {
        project: null,
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockResponse);

      await expect(fetchDefaultBranchName()).rejects.toThrow(
        'Failed to retrieve the default branch name.',
      );
    });

    test('throws error when repository is empty', async () => {
      Object.assign(repository, {
        owner: 'test-owner',
        repo: 'empty-repo',
      });

      const mockResponse = {
        project: {
          repository: {
            rootRef: null,
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockResponse);

      await expect(fetchDefaultBranchName()).rejects.toThrow(
        'Failed to retrieve the default branch name.',
      );
    });

    test('throws error when repository does not exist on project', async () => {
      Object.assign(repository, {
        owner: 'test-owner',
        repo: 'no-repo',
      });

      const mockResponse = {
        project: {
          repository: null,
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockResponse);

      await expect(fetchDefaultBranchName()).rejects.toThrow(
        'Failed to retrieve the default branch name.',
      );
    });
  });
});

describe('GitLab last commit of a contributor’s change set', () => {
  const lastCommit = { sha: 'abc', message: 'Update' };
  const project = { repository: { tree: { lastCommit } } };

  beforeEach(() => {
    vi.clearAllMocks();
    forkedRepository.current = { owner: 'contributor', repo: 'project' };
    changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
    Object.assign(repository, { branch: 'cms/=changes/a', baseBranch: 'main' });
  });

  afterEach(() => {
    changeSet.current = undefined;
    forkedRepository.current = undefined;
    unbornSetBranch.current = false;
    Object.assign(repository, { baseBranch: undefined, repoURL: '' });
  });

  test('is read from the fork', async () => {
    vi.mocked(fetchGraphQL).mockResolvedValue({ project });

    await expect(fetchLastCommit()).resolves.toEqual({ hash: 'abc', message: 'Update' });
    expect(fetchGraphQL).toHaveBeenCalledOnce();
    expect(fetchGraphQL).toHaveBeenCalledWith(expect.any(String), {
      fullPath: 'contributor/project',
      branch: 'refs/heads/cms/=changes/a',
    });
    expect(unbornSetBranch.current).toBe(false);
  });

  test('is read from the base branch until the branch of the set is created', async () => {
    vi.mocked(fetchGraphQL)
      .mockResolvedValueOnce({ project: { repository: { tree: null } } })
      .mockResolvedValueOnce({ project });

    await expect(fetchLastCommit()).resolves.toEqual({ hash: 'abc', message: 'Update' });
    expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.any(String), {
      branch: 'refs/heads/main',
    });
    expect(unbornSetBranch.current).toBe(true);
  });

  test('points the links at the base branch until the branch of the set is created', () => {
    const { owner, repo } = repository;

    Object.assign(repository, { repoURL: `https://gitlab.com/${owner}/${repo}` });
    recordUnbornSetBranch(true);
    expect(repository.blobBaseURL).toBe(`https://gitlab.com/${owner}/${repo}/-/blob/main`);

    recordUnbornSetBranch(false);
    expect(repository.blobBaseURL).toBe(
      'https://gitlab.com/contributor/project/-/blob/cms/%3Dchanges/a',
    );
  });

  test('doesn’t take a missing fork for a branch to be created', async () => {
    vi.mocked(fetchGraphQL).mockResolvedValue({ project: null });

    await expect(fetchLastCommit()).rejects.toThrow('Failed to retrieve the last commit hash.');
    expect(unbornSetBranch.current).toBe(false);
  });
});
