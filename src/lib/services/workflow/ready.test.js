import { beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { cmsConfig } from '$lib/services/config';
import { unpublishedEntriesLoading, workflowEnabled } from '$lib/services/workflow';
import { openAuthoringInitialized } from '$lib/services/workflow/open-authoring';
import { startLoadingPullRequests } from '$lib/services/workflow/ready';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/workflow/open-authoring', () => ({
  openAuthoringInitialized: { current: false },
}));
vi.mock('$lib/services/workflow', () => ({
  unpublishedEntriesLoading: { current: false },
  workflowEnabled: { current: undefined },
}));

describe('startLoadingPullRequests()', () => {
  const fetchPullRequests = vi.fn(async () => []);

  beforeEach(() => {
    /** @type {any} */ (workflowEnabled).current = true;
    /** @type {any} */ (backend).current = { workflow: { fetchPullRequests } };
    /** @type {any} */ (cmsConfig).current = { backend: { name: 'github' } };
    /** @type {any} */ (openAuthoringInitialized).current = false;
    unpublishedEntriesLoading.current = false;
  });

  test('returns nothing when the feature is disabled', () => {
    /** @type {any} */ (workflowEnabled).current = false;

    expect(startLoadingPullRequests()).toBeUndefined();
    expect(fetchPullRequests).not.toHaveBeenCalled();
    expect(unpublishedEntriesLoading.current).toBe(false);
  });

  test('waits for the Open Authoring set-up, whichever way it turns out', async () => {
    /** @type {any} */ (cmsConfig).current = {
      backend: { name: 'github', open_authoring: true },
    };

    // Whether the pull requests live in the user’s fork or in the configured repository is only
    // found out while the files are fetched; listing them before that would look in the wrong
    // place
    expect(startLoadingPullRequests()).toBeUndefined();
    expect(fetchPullRequests).not.toHaveBeenCalled();
    expect(unpublishedEntriesLoading.current).toBe(false);

    // Completed — for a maintainer without a fork just as for a contributor with one
    /** @type {any} */ (openAuthoringInitialized).current = true;

    await expect(startLoadingPullRequests()).resolves.toEqual([]);
    expect(fetchPullRequests).toHaveBeenCalledOnce();
  });

  test('starts the request even without a configuration, e.g. in a unit test', async () => {
    /** @type {any} */ (cmsConfig).current = undefined;

    await expect(startLoadingPullRequests()).resolves.toEqual([]);
  });

  test('starts the request and marks the entries as loading', async () => {
    const promise = startLoadingPullRequests();

    expect(fetchPullRequests).toHaveBeenCalledOnce();
    expect(unpublishedEntriesLoading.current).toBe(true);
    await expect(promise).resolves.toEqual([]);
  });

  test('returns nothing when the backend doesn’t implement the feature', () => {
    /** @type {any} */ (backend).current = {};

    expect(startLoadingPullRequests()).toBeUndefined();
    expect(unpublishedEntriesLoading.current).toBe(false);
  });
});
