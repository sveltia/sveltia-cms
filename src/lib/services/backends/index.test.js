import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { loadAdditions } from '$lib/services/app/additions';
import {
  backend,
  backendName,
  checkLocalGitStatus,
  loadBackendService,
  preloadFileSystemBackends,
  selectBackend,
  unsupportedBackends,
  validBackendNames,
} from '$lib/services/backends';
import { branchSelection, changeSet } from '$lib/services/backends/branch-selection';
import local from '$lib/services/backends/fs/local';
import testRepo from '$lib/services/backends/fs/test';
import { gitBackendServices, loadGitBackendService } from '$lib/services/backends/git/services';
import { cmsConfig } from '$lib/services/config';

vi.mock('$lib/services/app/additions', async (importOriginal) => {
  /** @type {typeof import('$lib/services/app/additions')} */
  const original = await importOriginal();

  return { ...original, loadAdditions: vi.fn(original.loadAdditions) };
});

vi.mock('$lib/services/backends/git/services', async (importOriginal) => {
  /** @type {typeof import('$lib/services/backends/git/services')} */
  const original = await importOriginal();

  return { ...original, loadGitBackendService: vi.fn(original.loadGitBackendService) };
});

describe('Backend Services Index', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cmsConfig.current = undefined;
  });

  describe('validBackendNames', () => {
    test('should contain the Git backends and the test repository', () => {
      expect(validBackendNames).toEqual(['github', 'gitlab', 'gitea', 'forgejo', 'test-repo']);
    });

    test('should not contain local backend', () => {
      expect(validBackendNames).not.toContain('local');
    });
  });

  describe('loadBackendService', () => {
    test('returns the backend that is always bundled', async () => {
      await expect(loadBackendService('github')).resolves.toBe(gitBackendServices.github);
    });

    test('loads the test backend kept in the `fs` chunk', async () => {
      await expect(loadBackendService('test-repo')).resolves.toBe(testRepo);
    });

    test('loads a Git backend kept in a chunk', async () => {
      const service = await loadBackendService('gitlab');

      expect(service).toMatchObject({ isGit: true, name: 'gitlab', label: 'GitLab' });
      expect(gitBackendServices.gitlab).toBe(service);
    });

    test('loads the configured Git backend along with the local backend', async () => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name: 'forgejo' } });

      await expect(loadBackendService('local')).resolves.toBe(local);
      expect(gitBackendServices.forgejo).toMatchObject({ isGit: true, name: 'forgejo' });
      expect(gitBackendServices.gitea).toMatchObject({ isGit: true, name: 'gitea' });
    });

    test('returns the local backend without a configuration', async () => {
      await expect(loadBackendService('local')).resolves.toBe(local);
    });

    test('returns nothing for an unknown backend', async () => {
      await expect(loadBackendService('unknown')).resolves.toBeUndefined();
    });

    test('loads the Additions chunk and the Git backend in parallel', async () => {
      const { promise: additionsLoading, resolve: resolveAdditions } = Promise.withResolvers();

      vi.mocked(loadAdditions).mockReturnValueOnce(additionsLoading);

      const promise = loadBackendService('gitlab');

      expect(loadAdditions).toHaveBeenCalledOnce();
      expect(loadGitBackendService).toHaveBeenCalledWith('gitlab');
      resolveAdditions(undefined);
      await expect(promise).resolves.toBe(gitBackendServices.gitlab);
    });

    test('loads the Additions chunk and the local backend’s remote in parallel', async () => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitea' } });

      const { promise: additionsLoading, resolve: resolveAdditions } = Promise.withResolvers();

      vi.mocked(loadAdditions).mockReturnValueOnce(additionsLoading);

      const promise = loadBackendService('local');

      expect(loadGitBackendService).toHaveBeenCalledWith('gitea');
      resolveAdditions(undefined);
      await expect(promise).resolves.toBe(local);
    });

    test('throws the error of the first chunk that fails, in the order they were loaded', async () => {
      const additionsError = new Error('additions');
      const gitError = new Error('git');

      vi.mocked(loadAdditions).mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            setTimeout(() => reject(additionsError), 10);
          }),
      );
      vi.mocked(loadGitBackendService).mockRejectedValueOnce(gitError);

      await expect(loadBackendService('gitlab')).rejects.toBe(additionsError);
    });

    test('throws the error of the Git backend if the Additions chunk loads', async () => {
      const gitError = new Error('git');

      vi.mocked(loadGitBackendService).mockRejectedValueOnce(gitError);

      await expect(loadBackendService('gitlab')).rejects.toBe(gitError);
    });
  });

  describe('preloadFileSystemBackends', () => {
    test('starts loading the `fs` chunk in the background', async () => {
      preloadFileSystemBackends();

      await expect(loadBackendService('local')).resolves.toBe(local);
    });
  });

  describe('checkLocalGitStatus', () => {
    test('gets nothing before the user has signed in with the local backend', async () => {
      await expect(checkLocalGitStatus()).resolves.toBeUndefined();
    });
  });

  describe('backendName state', () => {
    test('should initialize with undefined', () => {
      expect(backendName.current).toBeUndefined();
    });

    test('should update value when set', () => {
      backendName.current = 'github';
      expect(backendName.current).toBe('github');
    });
  });

  describe('backend state', () => {
    test('should return undefined when no backend name is set', () => {
      backendName.current = undefined;

      expect(backend.current).toBeUndefined();
    });

    test('should return the backend service when a valid name is set', () => {
      backendName.current = 'github';
      expect(backend.current).toBe(gitBackendServices.github);

      backendName.current = 'test-repo';
      expect(backend.current).toBe(testRepo);
    });
  });

  describe('selectBackend', () => {
    beforeEach(async () => {
      await selectBackend(undefined);
    });

    test('should load, select and initialize the backend service', async () => {
      const service = /** @type {any} */ (await loadBackendService('gitlab'));
      const mockInit = vi.spyOn(service, 'init').mockReturnValue(undefined);

      await expect(selectBackend('gitlab')).resolves.toBe(service);
      expect(backendName.current).toBe('gitlab');
      expect(backend.current).toBe(service);
      expect(mockInit).toHaveBeenCalledTimes(1);
    });

    test('should not initialize the same backend again', async () => {
      const service = /** @type {any} */ (await loadBackendService('gitea'));
      const mockInit = vi.spyOn(service, 'init').mockReturnValue(undefined);

      await selectBackend('gitea');
      await selectBackend('gitea');

      expect(mockInit).toHaveBeenCalledTimes(1);
    });

    test('should forget the branch of the previous backend', async () => {
      branchSelection.current = { branch: 'staging', overridden: true };
      changeSet.current = { id: 'a', branch: 'cms/@changes/a' };
      await selectBackend('test-repo');

      expect(changeSet.current).toBeUndefined();

      expect(branchSelection.current).toEqual({ branch: undefined, overridden: false });
    });

    test('should deselect the backend', async () => {
      await selectBackend('test-repo');

      await expect(selectBackend(undefined)).resolves.toBeUndefined();
      expect(backendName.current).toBeUndefined();
      expect(backend.current).toBeUndefined();
    });

    test('should return undefined for an unknown backend', async () => {
      await expect(selectBackend('unknown')).resolves.toBeUndefined();
      expect(backendName.current).toBe('unknown');
      expect(backend.current).toBeUndefined();
    });
  });

  describe('unsupportedBackends', () => {
    test('should contain all unsupported backends', () => {
      expect(unsupportedBackends).toHaveProperty('azure');
      expect(unsupportedBackends).toHaveProperty('bitbucket');
      expect(unsupportedBackends).toHaveProperty('git-gateway');
    });

    test('should have label property for each backend', () => {
      Object.values(unsupportedBackends).forEach((_backend) => {
        expect(_backend).toHaveProperty('label');
        expect(typeof _backend.label).toBe('string');
      });
    });

    test('should mark git-gateway as deprecated', () => {
      expect(unsupportedBackends['git-gateway'].deprecated).toBe(true);
    });

    test('should not mark azure as deprecated', () => {
      expect(unsupportedBackends.azure.deprecated).toBeUndefined();
    });

    test('should not mark bitbucket as deprecated', () => {
      expect(unsupportedBackends.bitbucket.deprecated).toBeUndefined();
    });

    test('should have correct labels', () => {
      expect(unsupportedBackends.azure.label).toBe('Azure DevOps');
      expect(unsupportedBackends.bitbucket.label).toBe('Bitbucket');
      expect(unsupportedBackends['git-gateway'].label).toBe('Git Gateway');
    });
  });
});
