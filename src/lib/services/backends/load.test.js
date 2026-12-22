import { beforeEach, describe, expect, test, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { dataGeneration, repositoryHead } from '$lib/services/backends/git/shared/head';
import { startRemoteChangePolling } from '$lib/services/backends/poll';
import { checkLocalConfigFile } from '$lib/services/config/editor-availability';
import { loadPrivateConfig } from '$lib/services/config/private';
import { prepareCustomFieldDefaults } from '$lib/services/contents/fields/custom/defaults';
import { initDeployments } from '$lib/services/deployments/resolve';
import { loadUnpublishedEntries } from '$lib/services/workflow/operations';
import { startLoadingPullRequests } from '$lib/services/workflow/ready';

import { loadRepositoryData } from './load';

vi.mock('$lib/services/backends/poll', () => ({ startRemoteChangePolling: vi.fn() }));
vi.mock('$lib/services/config/editor-availability', () => ({ checkLocalConfigFile: vi.fn() }));
vi.mock('$lib/services/config/private', () => ({ loadPrivateConfig: vi.fn() }));
vi.mock('$lib/services/contents/fields/custom/defaults', () => ({
  prepareCustomFieldDefaults: vi.fn(),
}));
vi.mock('$lib/services/deployments/resolve', () => ({ initDeployments: vi.fn() }));
vi.mock('$lib/services/workflow/operations', () => ({ loadUnpublishedEntries: vi.fn() }));
vi.mock('$lib/services/workflow/ready', () => ({ startLoadingPullRequests: vi.fn() }));

const fetchFiles = vi.fn();
const backend = /** @type {any} */ ({ fetchFiles });
const pullRequests = /** @type {any} */ (Promise.resolve([]));

/**
 * Mock the user signing out, which discards the data being loaded.
 */
const signOut = async () => {
  dataGeneration.current += 1;
};

describe('loadRepositoryData()', () => {
  beforeEach(() => {
    vi.mocked(loadPrivateConfig).mockResolvedValue(true);
    vi.mocked(checkLocalConfigFile).mockResolvedValue(undefined);
    vi.mocked(loadUnpublishedEntries).mockResolvedValue(undefined);
    vi.mocked(startLoadingPullRequests).mockReturnValue(pullRequests);
    fetchFiles.mockResolvedValue(undefined);
    repositoryHead.current = 'abc123';
  });

  test('loads everything, then starts checking for remote changes', async () => {
    await loadRepositoryData(backend);

    // The private config file tells which files to fetch
    expect(loadPrivateConfig).toHaveBeenCalledExactlyOnceWith(backend, {
      isStale: expect.any(Function),
    });
    expect(loadPrivateConfig).toHaveBeenCalledBefore(fetchFiles);
    expect(prepareCustomFieldDefaults).toHaveBeenCalledBefore(fetchFiles);
    expect(fetchFiles).toHaveBeenCalledOnce();
    // Started before the files, so the two requests overlap, and handed over afterwards
    expect(startLoadingPullRequests).toHaveBeenCalledBefore(fetchFiles);
    expect(loadUnpublishedEntries).toHaveBeenCalledExactlyOnceWith(pullRequests);
    expect(initDeployments).toHaveBeenCalledExactlyOnceWith({ head: 'abc123' });
    // The checks for someone else’s commits start once the data is there
    expect(startRemoteChangePolling).toHaveBeenCalledAfter(vi.mocked(loadUnpublishedEntries));
  });

  test.each([
    { branch: 'main', early: true },
    { branch: '', early: false },
    { branch: undefined, early: false },
  ])(
    'requests the pull requests early only if the branch is known ($branch)',
    async ({ branch, early }) => {
      await loadRepositoryData({ ...backend, repository: { branch } });

      expect(fetchFiles).toHaveBeenCalled();

      if (early) {
        expect(startLoadingPullRequests).toHaveBeenCalledBefore(fetchFiles);
        expect(loadUnpublishedEntries).toHaveBeenCalledWith(pullRequests);
      } else {
        // Without a configured branch, the default branch is only known once the files are being
        // fetched, so the pull requests are left for `loadUnpublishedEntries()` to request
        expect(startLoadingPullRequests).not.toHaveBeenCalled();
        expect(loadUnpublishedEntries).toHaveBeenCalledWith(undefined);
      }
    },
  );

  test('waits for the default branch before requesting the pull requests of a change set', async () => {
    changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
    await loadRepositoryData({ ...backend, repository: { branch: 'cms/=changes/a' } });
    changeSet.current = undefined;

    expect(startLoadingPullRequests).not.toHaveBeenCalled();
  });

  test('looks for the config file before loading the content', async () => {
    /** @type {string[]} */
    const steps = [];

    vi.mocked(checkLocalConfigFile).mockImplementationOnce(async () => {
      // Longer than it takes to get to the files if this isn’t awaited
      await new Promise((resolve) => {
        setTimeout(resolve);
      });
      steps.push('config file');
    });
    fetchFiles.mockImplementationOnce(async () => {
      steps.push('files');
    });

    await loadRepositoryData(backend);

    expect(checkLocalConfigFile).toHaveBeenCalledWith(backend, {
      isStale: expect.any(Function),
    });
    expect(steps).toEqual(['config file', 'files']);
  });

  test('doesn’t fetch the files when the private config file has errors', async () => {
    vi.mocked(loadPrivateConfig).mockResolvedValueOnce(false);

    await loadRepositoryData(backend);

    expect(fetchFiles).not.toHaveBeenCalled();
    expect(startLoadingPullRequests).not.toHaveBeenCalled();
    expect(startRemoteChangePolling).not.toHaveBeenCalled();
  });

  test('leaves a failure to the caller', async () => {
    const error = new Error('Server error');

    vi.mocked(loadPrivateConfig).mockRejectedValueOnce(error);
    await expect(loadRepositoryData(backend)).rejects.toBe(error);
    expect(fetchFiles).not.toHaveBeenCalled();

    fetchFiles.mockRejectedValueOnce(error);
    await expect(loadRepositoryData(backend)).rejects.toBe(error);
    expect(startRemoteChangePolling).not.toHaveBeenCalled();
  });

  describe('when the user signs out in the meantime', () => {
    test('doesn’t fetch the files after the config files', async () => {
      vi.mocked(checkLocalConfigFile).mockImplementationOnce(signOut);

      await loadRepositoryData(backend);

      expect(checkLocalConfigFile).toHaveBeenCalledOnce();
      expect(fetchFiles).not.toHaveBeenCalled();
    });

    test('drops the pull requests after the files', async () => {
      fetchFiles.mockImplementationOnce(signOut);

      await loadRepositoryData(backend);

      expect(loadUnpublishedEntries).not.toHaveBeenCalled();
      // The polling stopped by the sign-out isn’t started again
      expect(startRemoteChangePolling).not.toHaveBeenCalled();
    });

    test('doesn’t start the polling after the unpublished entries', async () => {
      vi.mocked(loadUnpublishedEntries).mockImplementationOnce(signOut);

      await loadRepositoryData(backend);

      expect(loadUnpublishedEntries).toHaveBeenCalled();
      expect(startRemoteChangePolling).not.toHaveBeenCalled();
    });
  });
});
