import { stripSlashes } from '@sveltia/utils/string';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getTokenPageURL, signIn, signOut } from '$lib/services/backends/git/gitlab/auth';
import { commitChanges, fetchFileCommits } from '$lib/services/backends/git/gitlab/commits';
import { BACKEND_LABEL, BACKEND_NAME } from '$lib/services/backends/git/gitlab/constants';
import {
  fetchBlob,
  fetchDirSHA,
  fetchFilePaths,
  fetchFiles,
  fetchFilesAtCommit,
  fetchFileText,
} from '$lib/services/backends/git/gitlab/files';
import gitlabBackend, { init } from '$lib/services/backends/git/gitlab/index';
import {
  fetchLastCommit,
  getBaseURLs,
  repository,
} from '$lib/services/backends/git/gitlab/repository';
import { checkStatus, STATUS_DASHBOARD_URL } from '$lib/services/backends/git/gitlab/status';
import { apiConfig, graphqlVars } from '$lib/services/backends/git/shared/api';
import { cmsConfig } from '$lib/services/config';

// Mock dependencies
vi.mock('@sveltia/utils/string');
vi.mock('$lib/services/backends/git/gitlab/auth', () => ({
  getTokenPageURL: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('$lib/services/backends/git/gitlab/commits', () => ({
  commitChanges: vi.fn(),
  fetchFileCommits: vi.fn(),
}));
vi.mock('$lib/services/backends/git/gitlab/files', () => ({
  fetchBlob: vi.fn(),
  fetchFilePaths: vi.fn(),
  fetchFileText: vi.fn(),
  fetchDirSHA: vi.fn(),
  fetchFiles: vi.fn(),
  fetchFilesAtCommit: vi.fn(),
}));
vi.mock('$lib/services/backends/git/gitlab/repository', () => ({
  repository: {},
  fetchDefaultBranchName: vi.fn(),
  fetchLastCommit: vi.fn(),
  getBaseURLs: vi.fn(),
  parseProjectPath: vi.fn((path) => {
    const [repo, ...owner] = path.split('/').reverse();

    return owner.length ? { owner: owner.reverse().join('/'), repo } : {};
  }),
}));
vi.mock('$lib/services/backends/git/gitlab/status', () => ({
  checkStatus: vi.fn(),
  STATUS_DASHBOARD_URL: 'https://status.gitlab.com',
}));
vi.mock('$lib/services/backends/git/shared/api', () => ({
  apiConfig: {},
  graphqlVars: {},
}));
vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: undefined },
}));

const mockPrefs = vi.hoisted(() => ({ devModeEnabled: false }));

vi.mock('$lib/services/user/prefs.svelte', () => ({
  prefs: mockPrefs,
}));

describe('GitLab backend service', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Mock default values
    vi.mocked(stripSlashes).mockImplementation((str) => str.replace(/^\/+|\/+$/g, ''));
    vi.mocked(getBaseURLs).mockReturnValue({
      treeBaseURL: 'https://gitlab.com/owner/repo/-/tree/main',
      blobBaseURL: 'https://gitlab.com/owner/repo/-/blob/main',
      commitBaseURL: 'https://gitlab.com/owner/repo/-/commit',
    });
    vi.mocked(getTokenPageURL).mockReturnValue(
      'https://gitlab.com/-/user_settings/personal_access_tokens?name=Sveltia+CMS&scopes=api%2Cread_user',
    );

    // Reset mocked objects
    Object.keys(repository).forEach((key) => delete (/** @type {any} */ (repository)[key]));
    Object.keys(apiConfig).forEach((key) => delete (/** @type {any} */ (apiConfig)[key]));
    Object.keys(graphqlVars).forEach((key) => delete (/** @type {any} */ (graphqlVars)[key]));

    cmsConfig.current = undefined;
    cmsConfig.current = /** @type {any} */ ({
      devModeEnabled: false,
    });
    mockPrefs.devModeEnabled = false;
  });

  describe('init', () => {
    test('works on the branch the URL asks for when allowed', () => {
      vi.stubGlobal('location', { search: '?branch=staging' });
      cmsConfig.current = /** @type {any} */ ({
        backend: { name: 'gitlab', repo: 'owner/repo', branch: 'main', other_branches: true },
      });

      init();

      expect(repository.branch).toBe('staging');
      expect(graphqlVars.branch).toBe('staging');
      vi.unstubAllGlobals();
    });

    test('ignores a branch the URL asks for when not allowed', () => {
      vi.stubGlobal('location', { search: '?branch=staging' });
      cmsConfig.current = /** @type {any} */ ({
        backend: { name: 'gitlab', repo: 'owner/repo', branch: 'main' },
      });

      init();

      expect(repository.branch).toBe('main');
      vi.unstubAllGlobals();
    });

    test('initializes GitLab backend with default configuration', () => {
      const mockConfig = {
        backend: {
          name: 'gitlab',
          repo: 'owner/repo',
          branch: 'main',
        },
      };

      cmsConfig.current = /** @type {any} */ (mockConfig);

      const result = init();

      expect(result).toBeDefined();
      expect(repository).toEqual(
        expect.objectContaining({
          service: 'gitlab',
          label: 'GitLab',
          owner: 'owner',
          repo: 'repo',
          branch: 'main',
          repoURL: 'https://gitlab.com/owner/repo',
          tokenPageURL:
            'https://gitlab.com/-/user_settings/personal_access_tokens?name=Sveltia+CMS&scopes=api%2Cread_user',
          databaseName: 'gitlab:owner/repo',
          isSelfHosted: false,
        }),
      );

      expect(apiConfig).toEqual(
        expect.objectContaining({
          clientId: '',
          // Signs in through Netlify by default, like Decap CMS
          authURL: 'https://api.netlify.com/auth',
          tokenURL: 'https://api.netlify.com/auth',
          authScheme: 'Bearer',
          restBaseURL: 'https://gitlab.com/api/v4',
          graphqlBaseURL: 'https://gitlab.com/api/graphql',
        }),
      );

      expect(graphqlVars).toEqual({
        fullPath: 'owner/repo',
        branch: 'main',
      });
    });

    test('defaults the OAuth URLs to GitLab.com with PKCE authorization', () => {
      cmsConfig.current = /** @type {any} */ ({
        backend: {
          name: 'gitlab',
          repo: 'owner/repo',
          branch: 'main',
          auth_type: 'pkce',
          app_id: 'client-id',
        },
      });

      init();

      expect(apiConfig).toEqual(
        expect.objectContaining({
          clientId: 'client-id',
          authURL: 'https://gitlab.com/oauth/authorize',
          tokenURL: 'https://gitlab.com/oauth/token',
        }),
      );
    });

    test('exchanges tokens at Sveltia CMS Additions when it’s enabled', () => {
      cmsConfig.current = /** @type {any} */ ({
        backend: {
          name: 'gitlab',
          repo: 'group/sub/repo',
          base_url: 'https://additions.example',
          auth_type: 'additions',
        },
      });

      init();

      expect(apiConfig).toEqual(
        expect.objectContaining({
          authURL: 'https://additions.example/v1/auth/authorize',
          tokenURL: 'https://additions.example/v1/auth/token',
        }),
      );
    });

    test('initializes GitLab backend with custom configuration', () => {
      const mockConfig = {
        backend: {
          name: 'gitlab',
          repo: 'group/subgroup/project',
          branch: 'develop',
          base_url: 'https://custom-gitlab.com',
          auth_endpoint: 'oauth/custom',
          app_id: 'custom-client-id',
          api_root: 'https://custom-gitlab.com/api/v4',
          graphql_api_root: 'https://custom-gitlab.com/api/graphql',
        },
      };

      cmsConfig.current = /** @type {any} */ (mockConfig);

      const result = init();

      expect(result).toBeDefined();
      expect(repository).toEqual(
        expect.objectContaining({
          service: 'gitlab',
          label: 'GitLab',
          owner: 'group/subgroup',
          repo: 'project',
          branch: 'develop',
          repoURL: 'https://custom-gitlab.com/group/subgroup/project',
          tokenPageURL:
            'https://gitlab.com/-/user_settings/personal_access_tokens?name=Sveltia+CMS&scopes=api%2Cread_user',
          databaseName: 'gitlab:group/subgroup/project',
          isSelfHosted: true,
        }),
      );

      expect(apiConfig).toEqual(
        expect.objectContaining({
          clientId: 'custom-client-id',
          authURL: 'https://custom-gitlab.com/oauth/custom',
          tokenURL: 'https://custom-gitlab.com/oauth/custom', // No '/authorize' to replace
          authScheme: 'Bearer',
          restBaseURL: 'https://custom-gitlab.com/api/v4',
          graphqlBaseURL: 'https://custom-gitlab.com/api/graphql',
        }),
      );

      expect(graphqlVars).toEqual({
        fullPath: 'group/subgroup/project',
        branch: 'develop',
      });
    });

    test('handles project path with complex namespace', () => {
      const mockConfig = {
        backend: {
          name: 'gitlab',
          repo: 'group/sub-group/another-sub/project-name',
          branch: 'main',
        },
      };

      cmsConfig.current = /** @type {any} */ (mockConfig);

      init();

      expect(repository).toEqual(
        expect.objectContaining({
          owner: 'group/sub-group/another-sub',
          repo: 'project-name',
        }),
      );

      expect(graphqlVars).toEqual({
        fullPath: 'group/sub-group/another-sub/project-name',
        branch: 'main',
      });
    });

    test('returns undefined when backend is not GitLab', () => {
      const mockConfig = {
        backend: {
          name: 'github',
          repo: 'owner/repo',
        },
      };

      cmsConfig.current = /** @type {any} */ (mockConfig);

      const result = init();

      expect(result).toBeUndefined();
    });

    test('returns undefined when no site config', () => {
      cmsConfig.current = /** @type {any} */ (null);

      const result = init();

      expect(result).toBeUndefined();
    });

    test('returns undefined when no backend config', () => {
      const mockConfig = {};

      cmsConfig.current = /** @type {any} */ (mockConfig);

      const result = init();

      expect(result).toBeUndefined();
    });

    test('logs repository info in dev mode', () => {
      const mockConfig = {
        backend: {
          name: 'gitlab',
          repo: 'owner/repo',
          branch: 'main',
        },
      };

      mockPrefs.devModeEnabled = true;
      cmsConfig.current = /** @type {any} */ (mockConfig); // for cmsConfig

      const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

      init();

      expect(consoleSpy).toHaveBeenCalledWith('repositoryInfo', repository);
    });

    test('does not log repository info when dev mode disabled', () => {
      const mockConfig = {
        backend: {
          name: 'gitlab',
          repo: 'owner/repo',
          branch: 'main',
        },
      };

      cmsConfig.current = /** @type {any} */ (mockConfig); // for cmsConfig

      const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

      init();

      expect(consoleSpy).not.toHaveBeenCalled();
    });

    test('handles invalid project path that does not match regex', () => {
      const mockConfig = {
        backend: {
          name: 'gitlab',
          repo: 'invalid-path-format', // This will not match the regex pattern
          branch: 'main',
        },
      };

      cmsConfig.current = /** @type {any} */ (mockConfig);

      const result = init();

      // Should still return something but with undefined owner/repo
      expect(result).toBeDefined();
      expect(repository.owner).toBeUndefined();
      expect(repository.repo).toBeUndefined();
    });
  });

  describe('default export', () => {
    test('exports correct backend service structure', () => {
      expect(gitlabBackend).toEqual({
        isGit: true,
        name: BACKEND_NAME,
        label: BACKEND_LABEL,
        repository,
        statusDashboardURL: STATUS_DASHBOARD_URL,
        movesFilesWithoutData: true,
        checkStatus,
        init,
        signIn,
        signOut,
        fetchFilePaths,
        fetchFiles,
        fetchLastCommit,
        fetchBlob,
        fetchFileText,
        fetchDirSHA,
        commitChanges,
        fetchFileCommits,
        fetchFilesAtCommit,
        triggerDeployment: expect.any(Function),
        fetchBranchHeadSHA: expect.any(Function),
        fetchBranches: expect.any(Function),
        fetchDefaultBranchName: expect.any(Function),
        fetchDeployments: expect.any(Function),
        workflow: expect.any(Object),
      });
    });

    test('exports all required service methods', () => {
      expect(gitlabBackend.isGit).toBe(true);
      expect(gitlabBackend.name).toBe('gitlab');
      expect(gitlabBackend.label).toBe('GitLab');
      expect(typeof gitlabBackend.checkStatus).toBe('function');
      expect(typeof gitlabBackend.init).toBe('function');
      expect(typeof gitlabBackend.signIn).toBe('function');
      expect(typeof gitlabBackend.signOut).toBe('function');
      expect(typeof gitlabBackend.fetchFiles).toBe('function');
      expect(typeof gitlabBackend.fetchBlob).toBe('function');
      expect(typeof gitlabBackend.commitChanges).toBe('function');
    });
  });
});
