// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { resolveDeployments } from '$lib/services/backends/git/shared/deployment';
import { cmsConfig } from '$lib/services/config';
import {
  deployments,
  productionSHA,
  requestedRebuild,
  resetDeployments,
} from '$lib/services/deployments';
import { POLL_INTERVAL, UNKNOWN_GRACE_DURATION } from '$lib/services/deployments/constants';
import { retainDeployPolling } from '$lib/services/deployments/poll';
import { triggerDeployment } from '$lib/services/deployments/publish';
import { siteBuildStatus, siteBuildUnsettled } from '$lib/services/deployments/site';

/** @type {any} */
let backendService;

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/user/prefs.svelte', () => ({ prefs: { devModeEnabled: false } }));
// Report an empty list, so only the production commit is tracked
vi.mock('$lib/services/workflow', () => ({ allUnpublishedEntries: { current: [] } }));

/**
 * Describe a run of the deployment job.
 * @param {number} id Run ID.
 * @param {string} state Normalized state.
 * @returns {any} Candidate.
 */
const run = (id, state) => ({ name: 'deploy', source: 'check', state, id: `check:${id}` });

// The poll unit tests stand in for the target store, so this covers the seam between them: the
// poller reacting to the real derived store as a save moves the tracked commit
describe('Deployment polling against the real target store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-17T00:00:00Z'));
    resetDeployments();

    backendService = {
      repository: { branch: 'main' },
      fetchDeployments: vi.fn(async () => ({})),
    };

    /** @type {any} */ (backend).current = backendService;
    cmsConfig.current = /** @type {any} */ ({ show_preview_links: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('queries the backend after a save moves the branch head', async () => {
    // The editor is open before the save, with the site already built
    productionSHA.current = 'old';
    deployments.current = { old: { state: 'ready', checkedTime: Date.now() } };

    const release = retainDeployPolling();

    // Nothing to wait for yet
    expect(vi.getTimerCount()).toBe(0);

    // Saving an entry moves the branch head to the new commit
    productionSHA.current = 'new';
    // Let the poller’s effect notice it
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(POLL_INTERVAL);

    expect(backendService.fetchDeployments).toHaveBeenCalledWith([
      { sha: 'new', branch: 'main', kind: 'production' },
    ]);

    release();
  });

  test('queries the backend when the editor opens on an unresolved commit', async () => {
    productionSHA.current = 'abc';

    const release = retainDeployPolling();

    await vi.advanceTimersByTimeAsync(POLL_INTERVAL);

    expect(backendService.fetchDeployments).toHaveBeenCalled();

    release();
  });

  describe('a deployment triggered by hand', () => {
    /** @type {any[]} */
    let candidates;

    beforeEach(() => {
      candidates = [run(1, 'error')];
      backendService.fetchDeployments = vi.fn(async (/** @type {any} */ targets) =>
        resolveDeployments(targets, {
          /**
           * Report the runs of the test.
           * @param {string[]} _shas Commit SHAs.
           * @param {Record<string, any[]>} candidateMap Map to populate.
           */
          collect: async (_shas, candidateMap) => {
            candidateMap.abc.push(...candidates);
          },
        }),
      );
      backendService.triggerDeployment = vi.fn(async () => ({ ok: true, status: 204 }));
      productionSHA.current = 'abc';
    });

    test('is followed through, without the old failure speaking for it', async () => {
      // Nothing holds the loop: the toolbar takes a hold once the build is unsettled
      await triggerDeployment();

      expect(siteBuildUnsettled.current).toBe(true);
      expect(siteBuildStatus.current).toBeUndefined();

      const release = retainDeployPolling();

      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(deployments.current.abc.state).toBe('checking');
      expect(siteBuildStatus.current).toBeUndefined();

      candidates = [run(1, 'error'), run(2, 'pending')];
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(siteBuildStatus.current).toBe('building');

      candidates = [run(1, 'error'), run(2, 'ready')];
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(siteBuildStatus.current).toBe('updated');
      expect(siteBuildUnsettled.current).toBe(false);

      // Again on the same commit, while the loop is still held but has stopped
      expect(vi.getTimerCount()).toBe(0);
      await triggerDeployment();
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);

      // The old success isn’t taken for the new run, which then fails to show up at all
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(siteBuildStatus.current).toBeUndefined();
      await vi.advanceTimersByTimeAsync(UNKNOWN_GRACE_DURATION);
      expect(deployments.current.abc.state).toBe('unknown');
      expect(siteBuildStatus.current).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);

      release();
    });

    test('follows a run started again under its old ID', async () => {
      await triggerDeployment();

      const release = retainDeployPolling();

      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      candidates = [run(1, 'pending')];
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(siteBuildStatus.current).toBe('building');
      expect(requestedRebuild.current?.ignoredIds).toEqual([]);

      candidates = [run(1, 'ready')];
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(siteBuildStatus.current).toBe('updated');

      release();
    });

    test('keeps ignoring a run missing from one answer, without starting over', async () => {
      await triggerDeployment();

      const release = retainDeployPolling();
      const { time } = /** @type {any} */ (requestedRebuild.current);

      candidates = [];
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(requestedRebuild.current?.ignoredIds).toEqual(['check:1']);
      candidates = [run(1, 'error')];
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(siteBuildStatus.current).toBeUndefined();
      expect(requestedRebuild.current).toEqual({ sha: 'abc', ignoredIds: ['check:1'], time });

      release();
    });

    test('doesn’t restart the grace period when a run is taken off the list', async () => {
      await triggerDeployment();

      const release = retainDeployPolling();

      // Seen running again late in the grace period, then gone from the answers
      await vi.advanceTimersByTimeAsync(UNKNOWN_GRACE_DURATION - POLL_INTERVAL * 2);
      candidates = [run(1, 'pending')];
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      candidates = [];
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL * 2);
      expect(deployments.current.abc.state).toBe('unknown');
      expect(vi.getTimerCount()).toBe(0);

      release();
    });

    test('doesn’t ignore a run still pending at the time of the request', async () => {
      candidates = [run(1, 'pending')];
      await triggerDeployment();
      candidates = [run(1, 'ready')];

      const release = retainDeployPolling();

      await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
      expect(siteBuildStatus.current).toBe('updated');

      release();
    });
  });
});
