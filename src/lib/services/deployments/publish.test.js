import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { branchSelection } from '$lib/services/backends/branch-selection';
import {
  deployments,
  lastCommitPublishHint,
  productionSHA,
  requestedRebuild,
  resetDeployments,
  setLastCommitPublishHint,
  siteBuildTracked,
} from '$lib/services/deployments';
import {
  canTriggerDeployment,
  isLastCommitPublished,
  triggerDeployment,
} from '$lib/services/deployments/publish';
import {
  cancelDeployResolution,
  canResolveDeployments,
  fetchFinishedDeploymentIds,
} from '$lib/services/deployments/resolve';
import { user } from '$lib/services/user/account.svelte';
import { prefs } from '$lib/services/user/prefs.svelte';

vi.mock('$lib/services/deployments/resolve', () => ({
  cancelDeployResolution: vi.fn(),
  canResolveDeployments: vi.fn(() => false),
  fetchFinishedDeploymentIds: vi.fn(async () => []),
}));

vi.mock('$lib/services/backends', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return { backend: createRawState(undefined) };
});

vi.mock('$lib/services/user/prefs.svelte', async () => {
  const { createState } = await import('$lib/services/utils/state.svelte');

  return { prefs: createState({}) };
});

/**
 * Replace the preferences with the given ones.
 * @param {Record<string, any>} newPrefs Preferences.
 */
const setPrefs = (newPrefs) => {
  Object.keys(prefs).forEach((key) => {
    delete (/** @type {any} */ (prefs)[key]);
  });
  Object.assign(prefs, newPrefs);
};

/**
 * @import { DeployState } from '$lib/types/private';
 */

/** Time the hint is recorded at in each test. */
const NOW = new Date('2026-08-17T00:00:00Z').getTime();

/**
 * Record a deployment for the production commit.
 * @param {DeployState} state Deployment state.
 * @param {number} [checkedTime] When the backend was queried. Default: just after the hint.
 */
const recordDeployment = (state, checkedTime = NOW + 1000) => {
  productionSHA.current = 'prod';
  deployments.current = { prod: { state, checkedTime } };
};

describe('Publish state', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    resetDeployments();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('isLastCommitPublished', () => {
    test('is published before anything has been looked up', () => {
      expect(isLastCommitPublished.current).toBe(true);
    });

    test('follows the hint while the provider has said nothing', () => {
      setLastCommitPublishHint(false);
      expect(isLastCommitPublished.current).toBe(false);

      setLastCommitPublishHint(true);
      expect(isLastCommitPublished.current).toBe(true);
    });

    test('follows the hint when no commit is being tracked', () => {
      setLastCommitPublishHint(false);
      deployments.current = { prod: { state: 'ready', checkedTime: NOW + 1000 } };

      expect(isLastCommitPublished.current).toBe(false);
    });

    test('reports a finished build as published, whatever the message said', () => {
      setLastCommitPublishHint(false);
      recordDeployment('ready');

      expect(isLastCommitPublished.current).toBe(true);
    });

    test('reports a running build as published, so the user isn’t asked to trigger another', () => {
      setLastCommitPublishHint(false);
      recordDeployment('pending');

      expect(isLastCommitPublished.current).toBe(true);
    });

    test('reports a failed build as unpublished, so it can be retried', () => {
      setLastCommitPublishHint(true);
      recordDeployment('error');

      expect(isLastCommitPublished.current).toBe(false);
    });

    test('falls back to the hint when the provider reported nothing', () => {
      setLastCommitPublishHint(false);
      recordDeployment('unknown');

      expect(isLastCommitPublished.current).toBe(false);
    });

    test('falls back to the hint while a commit is being looked up', () => {
      setLastCommitPublishHint(false);
      recordDeployment('checking', 0);

      expect(isLastCommitPublished.current).toBe(false);
    });

    test('ignores a deployment read before the hint was recorded', () => {
      // The user has just asked for a failed build to be retried, and the provider hasn’t been
      // asked about the new run yet
      recordDeployment('error', NOW - 1000);
      setLastCommitPublishHint(true);

      expect(isLastCommitPublished.current).toBe(true);
    });
  });

  describe('canTriggerDeployment', () => {
    beforeEach(() => {
      /** @type {any} */ (backend).current = undefined;
      setPrefs({});
      setLastCommitPublishHint(false);
    });

    test('is false when there is no way to trigger a deployment', () => {
      expect(canTriggerDeployment.current).toBe(false);
    });

    test('is true with a deploy hook URL and an undeployed commit', () => {
      setPrefs({ deployHookURL: 'https://example.com/hook' });
      expect(canTriggerDeployment.current).toBe(true);
    });

    test('is true with a backend that can trigger a deployment', () => {
      /** @type {any} */ (backend).current = /** @type {any} */ ({ triggerDeployment: vi.fn() });
      expect(canTriggerDeployment.current).toBe(true);
    });

    test('is false with only a deploy hook while working on another branch', () => {
      branchSelection.current = { branch: 'staging', overridden: true };
      setPrefs({ deployHookURL: 'https://example.com/hook' });
      expect(canTriggerDeployment.current).toBe(false);

      /** @type {any} */ (backend).current = /** @type {any} */ ({ triggerDeployment: vi.fn() });
      expect(canTriggerDeployment.current).toBe(true);
      branchSelection.current = { branch: undefined, overridden: false };
    });

    test('is false for a Sveltia CMS Additions viewer', () => {
      setPrefs({ deployHookURL: 'https://example.com/hook' });
      user.account = { backendName: 'github', role: 'viewer' };
      expect(canTriggerDeployment.current).toBe(false);
      user.account = undefined;
    });

    test('is false once the last commit has been deployed', () => {
      setPrefs({ deployHookURL: 'https://example.com/hook' });
      setLastCommitPublishHint(true);
      expect(canTriggerDeployment.current).toBe(false);
    });
  });

  describe('triggerDeployment', () => {
    /** @type {import('vitest').Mock} */
    let fetchMock;

    beforeEach(() => {
      fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      /** @type {any} */ (backend).current = undefined;
      setPrefs({});
      setLastCommitPublishHint(false);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    test('rejects an insecure deploy hook URL without calling it', async () => {
      setPrefs({ deployHookURL: 'http://example.com/hook' });

      await expect(triggerDeployment()).rejects.toThrow('HTTPS');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(lastCommitPublishHint.current.published).toBe(false);
    });

    test('posts to the deploy hook without credentials in `no-cors` mode', async () => {
      setPrefs({ deployHookURL: 'https://example.com/hook' });
      // An opaque response reports status `0`
      fetchMock.mockResolvedValue({ ok: false, status: 0 });

      await triggerDeployment();

      expect(fetchMock).toHaveBeenCalledWith('https://example.com/hook', {
        method: 'POST',
        mode: 'no-cors',
        headers: {},
      });
      expect(lastCommitPublishHint.current.published).toBe(true);
    });

    test('posts to the deploy hook with the auth header in `cors` mode', async () => {
      setPrefs({ deployHookURL: 'https://example.com/hook', deployHookAuthHeader: 'Bearer x' });
      fetchMock.mockResolvedValue({ ok: true, status: 200 });

      await triggerDeployment();

      expect(fetchMock).toHaveBeenCalledWith('https://example.com/hook', {
        method: 'POST',
        mode: 'cors',
        headers: { Authorization: 'Bearer x' },
      });
      expect(lastCommitPublishHint.current.published).toBe(true);
    });

    test('rejects a failed deploy hook request', async () => {
      setPrefs({ deployHookURL: 'https://example.com/hook', deployHookAuthHeader: 'Bearer x' });
      fetchMock.mockResolvedValue({ ok: false, status: 401 });

      await expect(triggerDeployment()).rejects.toThrow('401');
      expect(lastCommitPublishHint.current.published).toBe(false);
    });

    test('rejects an opaque failure when credentials were sent', async () => {
      setPrefs({ deployHookURL: 'https://example.com/hook', deployHookAuthHeader: 'Bearer x' });
      fetchMock.mockResolvedValue({ ok: false, status: 0 });

      await expect(triggerDeployment()).rejects.toThrow('0');
    });

    test('falls back to the backend’s own trigger', async () => {
      const trigger = vi.fn().mockResolvedValue({ ok: true, status: 201 });

      /** @type {any} */ (backend).current = /** @type {any} */ ({ triggerDeployment: trigger });

      await triggerDeployment();

      expect(trigger).toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(lastCommitPublishHint.current.published).toBe(true);
    });

    test('rejects when there is nothing to trigger a deployment with', async () => {
      await expect(triggerDeployment()).rejects.toThrow('undefined');
      expect(lastCommitPublishHint.current.published).toBe(false);
    });
  });

  describe('rebuilding the production commit', () => {
    /** @type {import('vitest').Mock} */
    let trigger;

    beforeEach(() => {
      trigger = vi.fn().mockResolvedValue({ ok: true, status: 201 });
      /** @type {any} */ (backend).current = /** @type {any} */ ({ triggerDeployment: trigger });
      setPrefs({});
      vi.mocked(canResolveDeployments).mockReturnValue(true);
      vi.mocked(fetchFinishedDeploymentIds).mockResolvedValue(['check:1']);
      productionSHA.current = 'prod';
      deployments.current = {
        prod: {
          state: 'error',
          url: 'https://example.com',
          context: 'deploy',
          recognized: true,
          finishedIds: ['check:1'],
          checkedTime: NOW - 1000,
        },
      };
      setLastCommitPublishHint(false);
    });

    test('waits for the new run, keeping the site address', async () => {
      await triggerDeployment();

      expect(fetchFinishedDeploymentIds).toHaveBeenCalledWith('prod');
      expect(vi.mocked(fetchFinishedDeploymentIds).mock.invocationCallOrder[0]).toBeLessThan(
        trigger.mock.invocationCallOrder[0],
      );
      expect(cancelDeployResolution).toHaveBeenCalled();
      expect(requestedRebuild.current).toEqual({
        sha: 'prod',
        ignoredIds: ['check:1'],
        time: NOW,
      });
      expect(deployments.current.prod).toEqual({
        state: 'checking',
        checkedTime: 0,
        url: 'https://example.com',
      });
      expect(siteBuildTracked.current).toBe(true);
    });

    test('records no address when none was known', async () => {
      deployments.current = {};

      await triggerDeployment();

      expect(deployments.current.prod).toEqual({ state: 'checking', checkedTime: 0 });
    });

    test('keeps ignoring the runs of an earlier rebuild', async () => {
      await triggerDeployment();
      vi.advanceTimersByTime(1000);
      vi.mocked(fetchFinishedDeploymentIds).mockResolvedValue(['check:2', 'check:1']);
      await triggerDeployment();

      expect(requestedRebuild.current).toEqual({
        sha: 'prod',
        ignoredIds: ['check:1', 'check:2'],
        time: NOW + 1000,
      });
    });

    test('drops the runs ignored for another commit', async () => {
      requestedRebuild.current = { sha: 'old', ignoredIds: ['check:0'], time: 1 };

      await triggerDeployment();

      expect(requestedRebuild.current?.ignoredIds).toEqual(['check:1']);
    });

    test('changes nothing when the request fails', async () => {
      const before = deployments.current;

      trigger.mockResolvedValue({ ok: false, status: 500 });

      await expect(triggerDeployment()).rejects.toThrow('500');
      expect(deployments.current).toBe(before);
      expect(requestedRebuild.current).toBeUndefined();
      expect(cancelDeployResolution).not.toHaveBeenCalled();
      expect(siteBuildTracked.current).toBe(false);
      expect(lastCommitPublishHint.current.published).toBe(false);
    });

    test('records nothing for the old commit if the head moved, but follows the build', async () => {
      const before = deployments.current;

      trigger.mockImplementation(async () => {
        productionSHA.current = 'next';

        return { ok: true, status: 201 };
      });

      await triggerDeployment();

      expect(deployments.current).toBe(before);
      expect(requestedRebuild.current).toBeUndefined();
      expect(siteBuildTracked.current).toBe(true);
    });

    test('looks nothing up when deployments can’t be resolved', async () => {
      vi.mocked(canResolveDeployments).mockReturnValue(false);

      await triggerDeployment();

      expect(fetchFinishedDeploymentIds).not.toHaveBeenCalled();
    });

    test('keeps the button disabled until the new run fails', async () => {
      setPrefs({});
      expect(canTriggerDeployment.current).toBe(true);

      await triggerDeployment();
      expect(canTriggerDeployment.current).toBe(false);

      deployments.current = { prod: { state: 'pending', checkedTime: NOW + 1000 } };
      expect(canTriggerDeployment.current).toBe(false);

      deployments.current = { prod: { state: 'ready', checkedTime: NOW + 2000 } };
      expect(canTriggerDeployment.current).toBe(false);

      deployments.current = { prod: { state: 'error', checkedTime: NOW + 3000 } };
      expect(canTriggerDeployment.current).toBe(true);
    });
  });
});
