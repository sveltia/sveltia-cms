import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { apiConfig, graphqlVars } from '$lib/services/backends/git/shared/api';
import { initGitBackend } from '$lib/services/backends/git/shared/init';
import { cmsConfig } from '$lib/services/config';

vi.mock('$lib/services/backends/git/shared/api', () => ({
  apiConfig: {},
  graphqlVars: {},
}));

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/user/prefs.svelte', () => ({
  prefs: { devModeEnabled: false },
}));

describe('initGitBackend', () => {
  beforeEach(() => {
    Object.keys(apiConfig).forEach((key) => delete (/** @type {any} */ (apiConfig)[key]));
    Object.keys(graphqlVars).forEach((key) => delete (/** @type {any} */ (graphqlVars)[key]));
  });

  it('should set the variables every GraphQL query of the service takes', () => {
    initGitBackend(/** @type {any} */ ({}), {
      service: 'github',
      label: 'GitHub',
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      restApiRoot: 'https://api.github.com',
      defaultApiRoot: 'https://api.github.com',
      getTokenPageURL: vi.fn(),
      getBaseURLs: vi.fn(() => ({})),
      authRoot: 'https://api.netlify.com',
      authPath: 'auth',
      tokenPath: '/access_token',
      api: { clientId: '', authScope: 'repo', restBaseURL: '', graphqlBaseURL: '' },
      queryVars: { owner: 'owner', repo: 'repo', branch: 'main' },
    });

    expect(graphqlVars).toEqual({ owner: 'owner', repo: 'repo', branch: 'main' });
  });

  it('should fill in the repository info and the API endpoint configuration', () => {
    const repository = /** @type {any} */ ({});
    const getTokenPageURL = vi.fn((instanceURL) => `${instanceURL}/tokens`);
    const getBaseURLs = vi.fn((repoURL, branch) => ({ treeBaseURL: `${repoURL}/tree/${branch}` }));

    const result = initGitBackend(repository, {
      service: 'gitea',
      label: 'Gitea',
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      restApiRoot: 'https://gitea.example.com/api/v1',
      defaultApiRoot: 'https://gitea.com/api/v1',
      getTokenPageURL,
      getBaseURLs,
      authRoot: 'https://gitea.example.com/',
      authPath: '/login/oauth/authorize/',
      tokenPath: '/access_token',
      api: {
        clientId: 'client-id',
        authScope: 'read:user',
        restBaseURL: 'https://gitea.example.com/api/v1',
        includeCredentials: true,
      },
    });

    expect(result).toBe(repository);
    expect(repository).toEqual({
      service: 'gitea',
      label: 'Gitea',
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      repoURL: 'https://gitea.example.com/owner/repo',
      tokenPageURL: 'https://gitea.example.com/tokens',
      databaseName: 'gitea:owner/repo',
      isSelfHosted: true,
      treeBaseURL: 'https://gitea.example.com/owner/repo/tree/main',
    });
    expect(apiConfig).toEqual({
      clientId: 'client-id',
      authScope: 'read:user',
      authURL: 'https://gitea.example.com/login/oauth/authorize',
      tokenURL: 'https://gitea.example.com/login/oauth/access_token',
      restBaseURL: 'https://gitea.example.com/api/v1',
      includeCredentials: true,
    });
  });

  describe('with a branch asked for in the URL', () => {
    /**
     * Initialize the backend with the given variables.
     * @param {Record<string, any>} queryVars GraphQL query variables.
     * @returns {any} Repository info.
     */
    const init = (queryVars) => {
      const repository = /** @type {any} */ ({});

      initGitBackend(repository, {
        service: 'github',
        label: 'GitHub',
        owner: 'owner',
        repo: 'repo',
        branch: 'main',
        restApiRoot: 'https://api.github.com',
        defaultApiRoot: 'https://api.github.com',
        getTokenPageURL: vi.fn(),
        getBaseURLs: vi.fn((repoURL, branch) => ({ treeBaseURL: `${repoURL}/tree/${branch}` })),
        authRoot: 'https://api.netlify.com',
        authPath: 'auth',
        tokenPath: '/access_token',
        api: { clientId: '', authScope: 'repo', restBaseURL: '', graphqlBaseURL: '' },
        queryVars,
      });

      return repository;
    };

    beforeEach(() => {
      vi.stubGlobal('location', { search: '?branch=staging' });
      cmsConfig.current = /** @type {any} */ ({
        backend: { name: 'github', other_branches: true },
      });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      cmsConfig.current = undefined;
    });

    it('should use it for the repository and the query variables', () => {
      const repository = init({ owner: 'owner', repo: 'repo', branch: 'main' });

      expect(repository.branch).toBe('staging');
      expect(repository.treeBaseURL).toContain('/tree/staging');
      expect(graphqlVars.branch).toBe('staging');
    });

    it('should leave out the branch if the service has no query variable for it', () => {
      const repository = init({ owner: 'owner' });

      expect(repository.branch).toBe('staging');
      expect(graphqlVars).toEqual({ owner: 'owner' });
    });
  });

  it.each([
    ['spring-3f2a9c', 'cms/=changes/spring-3f2a9c'],
    // Created by Sveltia CMS 5.17.0
    ['spring-3f2a', 'cms/@changes/spring-3f2a'],
  ])('should work on the branch of the change set “%s”', (id, branch) => {
    vi.stubGlobal('location', { search: `?changes=${id}` });
    // @ts-ignore Partial configuration
    cmsConfig.current = { publish_mode: { type: 'editorial_workflow', change_sets: true } };

    const repository = /** @type {any} */ ({});

    initGitBackend(repository, {
      service: 'github',
      label: 'GitHub',
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      restApiRoot: 'https://api.github.com',
      defaultApiRoot: 'https://api.github.com',
      getTokenPageURL: vi.fn(),
      getBaseURLs: vi.fn(() => ({})),
      authRoot: 'https://api.netlify.com',
      authPath: 'auth',
      tokenPath: '/access_token',
      api: { clientId: '', authScope: 'repo', restBaseURL: '', graphqlBaseURL: '' },
      queryVars: { owner: 'owner', repo: 'repo', branch: 'main' },
    });

    expect(repository.branch).toBe(branch);
    // The pull request goes to the configured branch
    expect(repository.baseBranch).toBe('main');
    expect(graphqlVars.branch).toBe(branch);
    expect(changeSet.current).toEqual({ id, branch });

    vi.unstubAllGlobals();
    cmsConfig.current = undefined;
    changeSet.current = undefined;
  });
});
