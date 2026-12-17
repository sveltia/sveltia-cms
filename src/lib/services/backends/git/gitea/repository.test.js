import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { lockedBranch, mergeLockedBranch } from '$lib/services/backends/branch-access';
import { REPOSITORY_INFO_PLACEHOLDER } from '$lib/services/backends/git/shared/repository';
import { NetworkError } from '$lib/services/utils/networking';

import {
  _resetRepositoryInfoCache,
  checkBranchAccess,
  checkRepositoryAccess,
  fetchBranch,
  fetchDefaultBranchName,
  fetchLastCommit,
  fetchRepositoryAccess,
  getBaseURLs,
  getRepositoryInfo,
  repository,
} from './repository.js';

// Mock dependencies with vi.hoisted to ensure proper hoisting
const getMock = vi.hoisted(() => vi.fn());
const fetchAPIMock = vi.hoisted(() => vi.fn());

const { mockUser } = vi.hoisted(() => ({
  mockUser: { account: /** @type {{ id: number } | undefined} */ ({ id: 1 }) },
}));

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());

vi.mock('$lib/services/backends/git/shared/api', () => ({
  fetchAPI: fetchAPIMock,
  graphqlVars: {},
}));

vi.mock('$lib/services/user/account.svelte', () => ({
  user: mockUser,
}));

describe('Gitea Repository Service', () => {
  const mockRepo = 'test-repo';
  const mockOwner = 'test-owner';
  const mockRepoURL = 'https://gitea.example.com/test-owner/test-repo';

  beforeEach(() => {
    vi.clearAllMocks();

    // Reset the repository info cache
    _resetRepositoryInfoCache();
    mockUser.account = { id: 1 };

    // Mock _ to return a translation function (following pattern from other tests)
    // @ts-ignore
    getMock.mockReturnValue((key, options) => {
      switch (key) {
        case 'repository_no_access':
          return `No access to repository ${options?.values?.repo || 'unknown'}`;
        case 'repository_not_found':
          return `Repository ${options?.values?.repo || 'unknown'} not found`;
        case 'repository_empty':
          return `Repository ${options?.values?.repo || 'unknown'} is empty`;
        default:
          return key;
      }
    });

    // Reset repository object
    Object.assign(repository, {
      ...REPOSITORY_INFO_PLACEHOLDER,
      owner: mockOwner,
      repo: mockRepo,
      repoURL: mockRepoURL,
    });
  });

  afterEach(() => {
    // Reset the repository cache between tests
    vi.resetModules();
  });

  describe('getBaseURLs', () => {
    test('should generate correct URLs with branch', () => {
      const repoURL = 'https://gitea.example.com/owner/repo';
      const branch = 'main';
      const result = getBaseURLs(repoURL, branch);

      expect(result).toEqual({
        treeBaseURL: 'https://gitea.example.com/owner/repo/src/branch/main',
        blobBaseURL: 'https://gitea.example.com/owner/repo/src/branch/main',
        commitBaseURL: 'https://gitea.example.com/owner/repo/commit',
      });
    });

    test('should encode a branch name with a character that ends a URL path', () => {
      const repoURL = 'https://gitea.example.com/owner/repo';
      const result = getBaseURLs(repoURL, 'cms/posts/c#');

      expect(result.treeBaseURL).toBe(`${repoURL}/src/branch/cms/posts/c%23`);
      expect(result.blobBaseURL).toBe(`${repoURL}/src/branch/cms/posts/c%23`);
    });

    test('should generate correct URLs without branch', () => {
      const repoURL = 'https://gitea.example.com/owner/repo';
      const result = getBaseURLs(repoURL);

      expect(result).toEqual({
        treeBaseURL: 'https://gitea.example.com/owner/repo',
        blobBaseURL: '',
        commitBaseURL: 'https://gitea.example.com/owner/repo/commit',
      });
    });

    test('should handle empty repoURL', () => {
      const result = getBaseURLs('', 'main');

      expect(result).toEqual({
        treeBaseURL: '/src/branch/main',
        blobBaseURL: '/src/branch/main',
        commitBaseURL: '/commit',
      });
    });
  });

  describe('fetchRepositoryAccess', () => {
    test('reports read and write access from the repository’s own permissions', async () => {
      fetchAPIMock.mockResolvedValue({ permissions: { pull: true, push: true } });
      await expect(fetchRepositoryAccess()).resolves.toEqual({ canRead: true, canWrite: true });

      _resetRepositoryInfoCache();
      fetchAPIMock.mockResolvedValue({ permissions: { pull: true } });
      await expect(fetchRepositoryAccess()).resolves.toEqual({ canRead: true, canWrite: false });

      _resetRepositoryInfoCache();
      fetchAPIMock.mockResolvedValue({});
      await expect(fetchRepositoryAccess()).resolves.toEqual({ canRead: false, canWrite: false });
    });
  });

  describe('checkRepositoryAccess', () => {
    test('should pass when user has push permissions', async () => {
      const mockRepoInfo = {
        permissions: {
          pull: true,
          push: true,
        },
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      await expect(checkRepositoryAccess()).resolves.toBeUndefined();
      expect(fetchAPIMock).toHaveBeenCalledWith(`/repos/${mockOwner}/${mockRepo}`);
    });

    test('should report no access when user has no pull permissions', async () => {
      const mockRepoInfo = {
        permissions: {
          pull: false,
          push: false,
        },
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      await expect(checkRepositoryAccess()).rejects.toMatchObject({
        message: 'Not a collaborator of the repository',
        cause: { message: 'repository_no_access' },
      });
    });

    test('should say write access is missing when user can only read the repository', async () => {
      fetchAPIMock.mockResolvedValue({ permissions: { pull: true, push: false } });

      await expect(checkRepositoryAccess()).rejects.toMatchObject({
        message: 'Not a collaborator of the repository',
        cause: { message: 'repository_no_write_access' },
      });
    });

    test('should report no access when permissions are missing', async () => {
      const mockRepoInfo = {};

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      await expect(checkRepositoryAccess()).rejects.toMatchObject({
        message: 'Not a collaborator of the repository',
        cause: { message: 'repository_no_access' },
      });
    });

    // A private repository answers someone without access with a 404, as on GitHub
    test.each([401, 403, 404])('should report no access on a %i', async (status) => {
      fetchAPIMock.mockRejectedValue(new Error('Denied', { cause: { status } }));

      await expect(checkRepositoryAccess()).rejects.toMatchObject({
        message: 'Not a collaborator of the repository',
        cause: { message: 'repository_no_access' },
      });
    });

    test.each([
      ['a server error', new Error('Server error', { cause: { status: 500 } })],
      ['a rate limit', new Error('Too many requests', { cause: { status: 429 } })],
      ['a non-error rejection', undefined],
    ])('should report a failed check rather than a missing repository on %s', async (_, error) => {
      fetchAPIMock.mockRejectedValue(error);

      await expect(checkRepositoryAccess()).rejects.toThrow(
        'Failed to check the repository permission.',
      );
    });

    test('should pass on a network error', async () => {
      const error = new NetworkError('No answer');

      fetchAPIMock.mockRejectedValue(error);
      await expect(checkRepositoryAccess()).rejects.toBe(error);
    });
  });

  describe('checkBranchAccess', () => {
    beforeEach(() => {
      Object.assign(repository, { owner: 'test-owner', repo: 'test-repo', branch: 'release/1.0' });
    });

    afterEach(() => {
      lockedBranch.current = undefined;
      mergeLockedBranch.current = undefined;
    });

    test('leaves the branch writable when the user can push and merge', async () => {
      fetchAPIMock.mockResolvedValue({ user_can_push: true, user_can_merge: true });

      await checkBranchAccess();

      expect(lockedBranch.current).toBeUndefined();
      expect(mergeLockedBranch.current).toBeUndefined();
      expect(fetchAPIMock).toHaveBeenCalledWith('/repos/test-owner/test-repo/branches/release/1.0');
    });

    test('locks what the user can’t do on the branch', async () => {
      fetchAPIMock.mockResolvedValue({ user_can_push: false, user_can_merge: true });

      await checkBranchAccess();

      expect(lockedBranch.current).toBe('release/1.0');
      expect(mergeLockedBranch.current).toBeUndefined();

      fetchAPIMock.mockResolvedValue({ user_can_push: true, user_can_merge: false });

      await checkBranchAccess();

      expect(lockedBranch.current).toBeUndefined();
      expect(mergeLockedBranch.current).toBe('release/1.0');
    });

    test('leaves the branch writable when the request fails', async () => {
      lockedBranch.current = 'release/1.0';
      mergeLockedBranch.current = 'release/1.0';
      fetchAPIMock.mockRejectedValue(new Error('Not Found'));

      await expect(checkBranchAccess()).resolves.toBeUndefined();
      expect(lockedBranch.current).toBeUndefined();
      expect(mergeLockedBranch.current).toBeUndefined();
    });

    test('leaves the branch writable when the branch is unknown', async () => {
      Object.assign(repository, { branch: undefined });

      await checkBranchAccess();

      expect(lockedBranch.current).toBeUndefined();
      expect(fetchAPIMock).not.toHaveBeenCalled();
    });

    test('reads the permissions from the branch just fetched for the last commit, once', async () => {
      fetchAPIMock.mockResolvedValue({ commit: { id: 'abc' }, user_can_push: false });

      expect(await fetchBranch()).toEqual({ commit: { id: 'abc' }, user_can_push: false });
      await checkBranchAccess();

      expect(fetchAPIMock).toHaveBeenCalledTimes(1);
      expect(lockedBranch.current).toBe('release/1.0');

      // A later check asks again
      fetchAPIMock.mockResolvedValue({ user_can_push: true });
      await checkBranchAccess();

      expect(fetchAPIMock).toHaveBeenCalledTimes(2);
      expect(lockedBranch.current).toBeUndefined();
    });

    test('asks again when the branch was fetched for another branch or user', async () => {
      fetchAPIMock.mockResolvedValue({ user_can_push: false });
      await fetchBranch();
      Object.assign(repository, { branch: 'main' });
      fetchAPIMock.mockResolvedValue({ user_can_push: true });
      await checkBranchAccess();

      expect(fetchAPIMock).toHaveBeenLastCalledWith('/repos/test-owner/test-repo/branches/main');
      expect(lockedBranch.current).toBeUndefined();

      fetchAPIMock.mockResolvedValue({ user_can_push: false });
      await fetchBranch();
      mockUser.account = { id: 2 };
      fetchAPIMock.mockResolvedValue({ user_can_push: true });
      await checkBranchAccess();

      expect(fetchAPIMock).toHaveBeenCalledTimes(4);
      expect(lockedBranch.current).toBeUndefined();
    });
  });

  describe('fetchLastCommit', () => {
    const mockBranch = 'main';

    beforeEach(() => {
      repository.branch = mockBranch;
    });

    test('should fetch and return last commit information', async () => {
      const mockBranchResponse = {
        commit: {
          id: 'abc123def456',
          message: 'Update README.md',
        },
      };

      fetchAPIMock.mockResolvedValue(mockBranchResponse);

      const result = await fetchLastCommit();

      expect(result).toEqual({
        hash: 'abc123def456',
        message: 'Update README.md',
      });
      expect(fetchAPIMock).toHaveBeenCalledWith(
        `/repos/${mockOwner}/${mockRepo}/branches/${mockBranch}`,
      );
    });

    test('should encode the branch name', async () => {
      fetchAPIMock.mockResolvedValue({ commit: { id: 'abc', message: 'Message' } });
      repository.branch = 'release#1';

      try {
        await fetchLastCommit();
      } finally {
        repository.branch = 'main';
      }

      // Left as is, `#` would start a fragment and cut the request URL short
      expect(fetchAPIMock).toHaveBeenCalledWith(
        `/repos/${mockOwner}/${mockRepo}/branches/release%231`,
      );
    });

    test('should handle branch not found error', async () => {
      fetchAPIMock.mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 404 } }),
      );

      await expect(fetchLastCommit()).rejects.toMatchObject({
        message: 'Failed to retrieve the last commit hash.',
        cause: { message: 'branch_not_found' },
      });
    });

    test('should pass on a network error rather than reporting a missing branch', async () => {
      const error = new Error('Failed to send the request');

      fetchAPIMock.mockRejectedValue(error);

      await expect(fetchLastCommit()).rejects.toBe(error);
    });

    test.each([401, 500, 503])(
      'should pass on a %i error rather than reporting a missing branch',
      async (status) => {
        const error = new Error('Server responded with an error', { cause: { status } });

        fetchAPIMock.mockRejectedValue(error);

        await expect(fetchLastCommit()).rejects.toBe(error);
      },
    );

    test('should handle malformed response', async () => {
      const malformedResponse = {
        commit: {}, // Missing id and message
      };

      fetchAPIMock.mockResolvedValue(malformedResponse);

      const result = await fetchLastCommit();

      expect(result).toEqual({
        hash: undefined,
        message: undefined,
      });
    });
  });

  describe('fetchDefaultBranchName', () => {
    test('should fetch and return default branch name', async () => {
      const mockRepoInfo = {
        default_branch: 'main',
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      const result = await fetchDefaultBranchName();

      expect(result).toBe('main');
      expect(fetchAPIMock).toHaveBeenCalledWith(`/repos/${mockOwner}/${mockRepo}`);
      expect(repository.branch).toBe('main');
      expect(repository.treeBaseURL).toBe(`${mockRepoURL}/src/branch/main`);
      expect(repository.blobBaseURL).toBe(`${mockRepoURL}/src/branch/main`);
    });

    test('should handle empty repository with no default branch', async () => {
      const mockRepoInfo = {
        default_branch: null,
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      await expect(fetchDefaultBranchName()).rejects.toThrow(
        expect.objectContaining({
          message: 'Failed to retrieve the default branch name.',
          cause: expect.objectContaining({ message: 'repository_empty' }),
        }),
      );
    });

    test('should handle missing default_branch property', async () => {
      const mockRepoInfo = {};

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      await expect(fetchDefaultBranchName()).rejects.toThrow(
        expect.objectContaining({
          message: 'Failed to retrieve the default branch name.',
          cause: expect.objectContaining({ message: 'repository_empty' }),
        }),
      );
    });

    test('should handle API fetch error', async () => {
      fetchAPIMock.mockRejectedValue(new Error('Network error'));

      await expect(fetchDefaultBranchName()).rejects.toThrow(
        expect.objectContaining({
          message: 'Failed to retrieve the default branch name.',
          cause: expect.objectContaining({ message: 'repository_not_found' }),
        }),
      );
    });

    test('should update repository with URLs when repoURL is empty', async () => {
      repository.repoURL = '';

      const mockRepoInfo = {
        default_branch: 'develop',
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      const result = await fetchDefaultBranchName();

      expect(result).toBe('develop');
      expect(repository.branch).toBe('develop');
      expect(repository.treeBaseURL).toBe('/src/branch/develop');
      expect(repository.blobBaseURL).toBe('/src/branch/develop');
    });
  });

  describe('repository caching', () => {
    test('should cache repository info between calls', async () => {
      const mockRepoInfo = {
        permissions: { pull: true, push: true },
        default_branch: 'main',
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      // First call
      await checkRepositoryAccess();
      // Second call
      await checkRepositoryAccess();

      // Should only call API once due to caching
      expect(fetchAPIMock).toHaveBeenCalledTimes(1);
    });

    test('should fetch the permissions again for another user', async () => {
      fetchAPIMock.mockResolvedValueOnce({ permissions: { pull: true, push: false } });

      // A read-only user is refused
      await expect(checkRepositoryAccess()).rejects.toThrow('Not a collaborator of the repository');

      // Then a user with write access signs in on the same page
      mockUser.account = { id: 2 };
      fetchAPIMock.mockResolvedValueOnce({ permissions: { pull: true, push: true } });

      await expect(checkRepositoryAccess()).resolves.toBeUndefined();
      expect(fetchAPIMock).toHaveBeenCalledTimes(2);
    });

    test('should fetch the repository information while no user is signed in', async () => {
      mockUser.account = undefined;
      fetchAPIMock.mockResolvedValue({ default_branch: 'main' });

      await expect(getRepositoryInfo()).resolves.toEqual({ default_branch: 'main' });
      await expect(getRepositoryInfo()).resolves.toEqual({ default_branch: 'main' });
      expect(fetchAPIMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('repository object', () => {
    test('should initialize with placeholder values', () => {
      const freshRepo = { ...REPOSITORY_INFO_PLACEHOLDER };

      expect(freshRepo).toHaveProperty('service');
      expect(freshRepo).toHaveProperty('owner');
      expect(freshRepo).toHaveProperty('repo');
      expect(freshRepo).toHaveProperty('branch');
    });

    test('should be mutable for configuration', () => {
      repository.owner = 'new-owner';
      repository.repo = 'new-repo';

      expect(repository.owner).toBe('new-owner');
      expect(repository.repo).toBe('new-repo');
    });
  });

  describe('getRepositoryInfo', () => {
    test('should fetch and return repository information', async () => {
      const mockRepoInfo = {
        id: 123,
        name: 'test-repo',
        full_name: 'test-owner/test-repo',
        description: 'Test repository',
        default_branch: 'main',
        permissions: {
          admin: false,
          pull: true,
          push: true,
        },
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      const result = await getRepositoryInfo();

      expect(result).toEqual(mockRepoInfo);
      expect(fetchAPIMock).toHaveBeenCalledWith(`/repos/${mockOwner}/${mockRepo}`);
    });

    test('should cache repository information between calls', async () => {
      const mockRepoInfo = {
        id: 123,
        name: 'test-repo',
        permissions: { pull: true },
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      // First call
      const result1 = await getRepositoryInfo();
      // Second call
      const result2 = await getRepositoryInfo();

      expect(result1).toBe(result2); // Should return the same cached object
      expect(fetchAPIMock).toHaveBeenCalledTimes(1); // API should only be called once
    });

    test('should handle API fetch error', async () => {
      const error = new Error('Repository not found');

      fetchAPIMock.mockRejectedValue(error);

      await expect(getRepositoryInfo()).rejects.toThrow('Repository not found');
      expect(fetchAPIMock).toHaveBeenCalledWith(`/repos/${mockOwner}/${mockRepo}`);
    });

    test('should share one request between callers asking at the same time', async () => {
      fetchAPIMock.mockResolvedValue({ default_branch: 'main' });

      const [a, b] = await Promise.all([getRepositoryInfo(), getRepositoryInfo()]);

      expect(a).toBe(b);
      expect(fetchAPIMock).toHaveBeenCalledTimes(1);
    });

    test('should try again after a failure', async () => {
      fetchAPIMock.mockRejectedValueOnce(new Error('Offline'));
      await expect(getRepositoryInfo()).rejects.toThrow('Offline');

      fetchAPIMock.mockResolvedValue({ default_branch: 'main' });

      expect(await getRepositoryInfo()).toEqual({ default_branch: 'main' });
      expect(fetchAPIMock).toHaveBeenCalledTimes(2);
    });

    test('should keep a newer request when an older one fails', async () => {
      const { promise, reject } = Promise.withResolvers();

      fetchAPIMock.mockReturnValueOnce(promise);

      const older = getRepositoryInfo();

      // Another user signs in meanwhile
      mockUser.account = { id: 2 };
      fetchAPIMock.mockResolvedValue({ default_branch: 'main' });

      const newer = getRepositoryInfo();

      reject(new Error('Offline'));
      await expect(older).rejects.toThrow('Offline');
      await newer;

      expect(await getRepositoryInfo()).toEqual({ default_branch: 'main' });
      expect(fetchAPIMock).toHaveBeenCalledTimes(2);
    });

    test('should use cached data after successful fetch', async () => {
      // Reset cache first
      _resetRepositoryInfoCache();

      const mockRepoInfo = {
        id: 456,
        name: 'cached-repo',
        permissions: { pull: true, push: false },
      };

      fetchAPIMock.mockResolvedValue(mockRepoInfo);

      // First call should fetch from API
      const result1 = await getRepositoryInfo();

      // Clear the mock to ensure no more API calls
      fetchAPIMock.mockClear();

      // Second call should use cached data
      const result2 = await getRepositoryInfo();

      expect(result1).toEqual(mockRepoInfo);
      expect(result2).toEqual(mockRepoInfo);
      expect(result1).toBe(result2); // Same object reference (cached)
      expect(fetchAPIMock).not.toHaveBeenCalled(); // No additional API calls
    });
  });
});
