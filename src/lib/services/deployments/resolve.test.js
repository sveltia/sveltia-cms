import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { branchSelection } from '$lib/services/backends/branch-selection';
import { skipCIConfigured } from '$lib/services/backends/git/shared/integration';
import { cmsConfig } from '$lib/services/config';
import {
  deployments,
  productionSHA,
  requestedRebuild,
  resetDeployments,
  siteBuildTracked,
} from '$lib/services/deployments';
import {
  DEPLOY_TTL,
  POLL_INTERVAL,
  REBUILD_LOOKUP_TIMEOUT,
  UNKNOWN_GRACE_DURATION,
} from '$lib/services/deployments/constants';
import {
  cancelDeployResolution,
  deployTargets,
  fetchFinishedDeploymentIds,
  followMergedCommit,
  getDeployTargets,
  initDeployments,
  markLookupPending,
  refreshProductionSHA,
  resolveDeployments,
} from '$lib/services/deployments/resolve';
import { allUnpublishedEntries } from '$lib/services/workflow';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/backends/git/shared/integration', () => ({
  skipCIConfigured: { current: undefined },
}));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/user/prefs.svelte', () => ({ prefs: { devModeEnabled: false } }));

vi.mock('$lib/services/workflow', () => ({ allUnpublishedEntries: { current: [] } }));

/** @type {any} */
let backendService;

/**
 * Create an unpublished entry with the given pull request properties.
 * @param {object} [pullRequest] Pull request properties.
 * @returns {any} Entry.
 */
const createEntry = (pullRequest = {}) => ({
  workflow: { pullRequest: { number: 1, branch: 'cms/posts/hello', ...pullRequest } },
});

describe('Deployment resolution', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-17T00:00:00Z'));
    resetDeployments();
    allUnpublishedEntries.current = [];
    cmsConfig.current = /** @type {any} */ ({ show_preview_links: true });
    /** @type {any} */ (skipCIConfigured).current = false;

    backendService = {
      repository: { branch: 'main' },
      fetchBranchHeadSHA: vi.fn(),
      fetchDeployments: vi.fn(async () => ({})),
    };

    /** @type {any} */ (backend).current = backendService;
  });

  afterEach(() => {
    branchSelection.current = { branch: undefined, overridden: false };
    vi.useRealTimers();
  });

  describe('getDeployTargets', () => {
    test('returns nothing without a production commit or a pull request', () => {
      expect(getDeployTargets()).toEqual([]);
    });

    test('includes the production commit', () => {
      productionSHA.current = 'prod';

      expect(getDeployTargets()).toEqual([{ sha: 'prod', branch: 'main', kind: 'production' }]);
    });

    test('takes the head of another branch for a preview', () => {
      productionSHA.current = 'prod';
      branchSelection.current = { branch: 'main', overridden: true };

      expect(getDeployTargets()).toEqual([{ sha: 'prod', branch: 'main', kind: 'preview' }]);
    });

    test('includes each pull request head commit', () => {
      productionSHA.current = 'prod';
      allUnpublishedEntries.current = [
        createEntry({ headSHA: 'a', branch: 'cms/posts/a' }),
        createEntry({ headSHA: 'b', branch: 'cms/posts/b' }),
      ];

      expect(getDeployTargets()).toEqual([
        { sha: 'prod', branch: 'main', kind: 'production' },
        { sha: 'a', branch: 'cms/posts/a', kind: 'preview' },
        { sha: 'b', branch: 'cms/posts/b', kind: 'preview' },
      ]);
    });

    test('skips a duplicate and a pull request with no head commit', () => {
      allUnpublishedEntries.current = [
        createEntry({ headSHA: 'a' }),
        createEntry({ headSHA: 'a' }),
        createEntry(),
      ];

      expect(getDeployTargets()).toEqual([
        { sha: 'a', branch: 'cms/posts/hello', kind: 'preview' },
      ]);
    });

    test('skips an Open Authoring draft, which has no pull request to have built a preview', () => {
      // Its head is on record so a save can tell whether the branch has moved, but asking for a
      // deployment would be asking about a pull request that doesn’t exist yet
      allUnpublishedEntries.current = [
        createEntry({ number: undefined, headSHA: 'a' }),
        createEntry({ number: 2, headSHA: 'b', branch: 'cms/posts/b' }),
      ];

      expect(getDeployTargets()).toEqual([{ sha: 'b', branch: 'cms/posts/b', kind: 'preview' }]);
    });

    test('falls back to an empty branch without repository info', () => {
      backendService = {};
      /** @type {any} */ (backend).current = backendService;
      productionSHA.current = 'prod';

      expect(getDeployTargets()).toEqual([{ sha: 'prod', branch: '', kind: 'production' }]);
    });
  });

  describe('deployTargets', () => {
    test('recomputes when the branch head moves', () => {
      expect(deployTargets.current).toEqual([]);

      // A save moves the head, and whatever is watching the deploy state has to notice
      productionSHA.current = 'prod';

      expect(deployTargets.current).toEqual([{ sha: 'prod', branch: 'main', kind: 'production' }]);
    });
  });

  describe('markLookupPending', () => {
    test('marks a commit nothing is known about, so no stale answer is shown meanwhile', () => {
      productionSHA.current = 'prod';

      markLookupPending();

      expect(deployments.current.prod).toEqual({ state: 'checking', checkedTime: 0 });
    });

    test('leaves a commit that already has a result alone', () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'ready', checkedTime: 5 } };

      const before = deployments.current;

      markLookupPending();

      // The same object, so subscribers aren’t woken for nothing
      expect(deployments.current).toBe(before);
    });
  });

  describe('resolveDeployments', () => {
    test('does nothing when the backend has no support', async () => {
      backendService = { repository: { branch: 'main' } };
      /** @type {any} */ (backend).current = backendService;
      productionSHA.current = 'prod';

      await resolveDeployments();

      expect(deployments.current).toEqual({});
    });

    test('does nothing without a target', async () => {
      await resolveDeployments();

      expect(backendService.fetchDeployments).not.toHaveBeenCalled();
    });

    test('does nothing when preview links are turned off', async () => {
      cmsConfig.current = /** @type {any} */ ({ show_preview_links: false });
      productionSHA.current = 'prod';

      await resolveDeployments();

      expect(backendService.fetchDeployments).not.toHaveBeenCalled();
    });

    test('looks a commit up when a collection turns preview links on again', async () => {
      cmsConfig.current = /** @type {any} */ ({
        show_preview_links: false,
        collections: [{ name: 'posts', show_preview_links: true }],
      });
      productionSHA.current = 'prod';

      await resolveDeployments();

      expect(backendService.fetchDeployments).toHaveBeenCalled();
    });

    test('looks a commit up with preview links off when skip CI is configured', async () => {
      // The Publish Changes button needs the answer even where no link is shown for it
      cmsConfig.current = /** @type {any} */ ({ show_preview_links: false });
      /** @type {any} */ (skipCIConfigured).current = true;
      productionSHA.current = 'prod';

      await resolveDeployments();

      expect(backendService.fetchDeployments).toHaveBeenCalled();
    });

    test('treats a missing config as preview links being on', async () => {
      cmsConfig.current = /** @type {any} */ (undefined);
      productionSHA.current = 'prod';

      await resolveDeployments();

      expect(backendService.fetchDeployments).toHaveBeenCalled();
    });

    test('skips a finished build when only pending ones are wanted', async () => {
      // One entry still building shouldn’t drag every settled commit on the board along with it
      productionSHA.current = 'prod';
      allUnpublishedEntries.current = [
        createEntry({ headSHA: 'a' }),
        createEntry({ headSHA: 'b' }),
      ];

      deployments.current = {
        prod: { state: 'ready', checkedTime: 0 },
        a: { state: 'error', checkedTime: 0 },
        b: { state: 'pending', checkedTime: 0 },
      };

      await resolveDeployments({ pendingOnly: true });

      expect(backendService.fetchDeployments).toHaveBeenCalledWith([
        { sha: 'b', branch: 'cms/posts/hello', kind: 'preview' },
      ]);
    });

    test('re-reads a running build however recently it was seen', async () => {
      // The freshness window is for reopening a view, not for the loop — deferring to it would
      // throttle the checks to one per window and make the interval meaningless
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'pending', checkedTime: Date.now() } };

      await resolveDeployments({ pendingOnly: true });

      expect(backendService.fetchDeployments).toHaveBeenCalledWith([
        { sha: 'prod', branch: 'main', kind: 'production' },
      ]);
    });

    test('still defers to the freshness window outside the loop', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'pending', checkedTime: Date.now() } };

      await resolveDeployments();

      expect(backendService.fetchDeployments).not.toHaveBeenCalled();
    });

    test('asks about a commit with nothing reported once per freshness window', async () => {
      productionSHA.current = 'prod';
      allUnpublishedEntries.current = [createEntry({ headSHA: 'a' })];
      deployments.current = {
        prod: { state: 'pending', checkedTime: Date.now() },
        a: { state: 'unknown', checkedTime: Date.now() },
      };
      backendService.fetchDeployments.mockImplementation(async (/** @type {any[]} */ targets) =>
        Object.fromEntries(
          targets.map(({ sha }) => [
            sha,
            { state: sha === 'a' ? 'unknown' : 'pending', checkedTime: Date.now() },
          ]),
        ),
      );

      const rounds = (DEPLOY_TTL / POLL_INTERVAL) * 4;

      for (let i = 0; i < rounds; i += 1) {
        vi.advanceTimersByTime(POLL_INTERVAL);
        // eslint-disable-next-line no-await-in-loop
        await resolveDeployments({ pendingOnly: true });
      }

      /** @type {string[]} */
      const asked = backendService.fetchDeployments.mock.calls.flatMap(
        (/** @type {any[]} */ [targets]) => targets.map((/** @type {any} */ { sha }) => sha),
      );

      expect(asked.filter((sha) => sha === 'prod')).toHaveLength(rounds);
      expect(asked.filter((sha) => sha === 'a')).toHaveLength(4);
    });

    test('notices a status posted late for a commit concluded as unreported', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'unknown', checkedTime: Date.now() } };
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'pending', checkedTime: Date.now() },
      });

      await resolveDeployments({ pendingOnly: true });

      expect(backendService.fetchDeployments).not.toHaveBeenCalled();

      vi.advanceTimersByTime(DEPLOY_TTL);
      await resolveDeployments({ pendingOnly: true });

      expect(deployments.current.prod.state).toBe('pending');
    });

    test('asks about a commit just concluded as unreported when forced', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'unknown', checkedTime: Date.now() } };

      await resolveDeployments({ force: true });

      expect(backendService.fetchDeployments).toHaveBeenCalledTimes(1);
    });

    test('looks at a finished build again when forced', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'ready', checkedTime: Date.now() } };

      await resolveDeployments({ force: true, pendingOnly: true });

      expect(backendService.fetchDeployments).toHaveBeenCalled();
    });

    test('records the results returned by the backend', async () => {
      productionSHA.current = 'prod';
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'ready', url: 'https://example.com', checkedTime: 1 },
      });

      await resolveDeployments();

      expect(backendService.fetchDeployments).toHaveBeenCalledWith([
        { sha: 'prod', branch: 'main', kind: 'production' },
      ]);

      expect(deployments.current.prod).toEqual({
        state: 'ready',
        url: 'https://example.com',
        checkedTime: 1,
      });
    });

    test('marks a commit with no result yet as being checked', async () => {
      productionSHA.current = 'prod';

      // Settle the pending request by hand, so the test controls when the response lands
      /** @type {any} */
      let release;

      backendService.fetchDeployments.mockReturnValue(
        new Promise((resolve) => {
          release = resolve;
        }),
      );

      const promise = resolveDeployments();

      expect(deployments.current.prod).toEqual({ state: 'checking', checkedTime: 0 });

      release({});
      await promise;
    });

    test('leaves a known result alone while re-checking it', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'pending', checkedTime: 0 } };

      const before = deployments.current;
      // Settle the pending request by hand, so the test controls when the response lands
      /** @type {any} */
      let release;

      backendService.fetchDeployments.mockReturnValue(
        new Promise((resolve) => {
          release = resolve;
        }),
      );

      const promise = resolveDeployments();

      // The same object, so an effect that read the state isn’t re-run — and its hold on the poll
      // loop released — by the very lookup it started
      expect(deployments.current).toBe(before);

      release({});
      await promise;
    });

    test('skips a commit whose result is still fresh', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'ready', checkedTime: Date.now() } };

      await resolveDeployments();

      expect(backendService.fetchDeployments).not.toHaveBeenCalled();
    });

    test('re-queries a stale result', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'ready', checkedTime: Date.now() - 60_000 } };

      await resolveDeployments();

      expect(backendService.fetchDeployments).toHaveBeenCalled();
    });

    test('re-queries a fresh result when forced', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'ready', checkedTime: Date.now() } };

      await resolveDeployments({ force: true });

      expect(backendService.fetchDeployments).toHaveBeenCalled();
    });

    test('re-queries a commit still marked as being checked', async () => {
      productionSHA.current = 'prod';
      deployments.current = { prod: { state: 'checking', checkedTime: Date.now() } };

      await resolveDeployments();

      expect(backendService.fetchDeployments).toHaveBeenCalled();
    });

    test('records an unknown state when the backend fails', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      productionSHA.current = 'prod';
      backendService.fetchDeployments.mockRejectedValue(new Error('Rate limited'));

      await resolveDeployments();

      expect(deployments.current.prod).toEqual({
        state: 'unknown',
        checkedTime: expect.any(Number),
      });
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });

    test('keeps a running build on record when the backend fails', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const pending = { state: 'pending', checkedTime: Date.now() };

      productionSHA.current = 'prod';
      allUnpublishedEntries.current = [createEntry({ headSHA: 'a' })];
      deployments.current = /** @type {any} */ ({
        prod: pending,
        a: { state: 'checking', checkedTime: 0 },
      });
      backendService.fetchDeployments.mockRejectedValueOnce(new Error('Offline'));

      await resolveDeployments({ pendingOnly: true });

      expect(deployments.current.prod).toEqual(pending);
      expect(deployments.current.a.state).toBe('unknown');

      // The build is asked about on the very next check, but not the commit without a result
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'ready', checkedTime: Date.now() },
      });
      await resolveDeployments({ pendingOnly: true });

      expect(
        backendService.fetchDeployments.mock.calls[1][0].map((/** @type {any} */ { sha }) => sha),
      ).toEqual(['prod']);
      expect(deployments.current.prod.state).toBe('ready');
      error.mockRestore();
    });

    test('discards a response that a later lookup has superseded', async () => {
      productionSHA.current = 'prod';

      // Settle the first request by hand, so it can be made to return last
      /** @type {any} */
      let finishFirst;

      backendService.fetchDeployments
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishFirst = resolve;
            }),
        )
        .mockResolvedValueOnce({ prod: { state: 'ready', checkedTime: 2 } });

      const scheduled = resolveDeployments();
      const manual = resolveDeployments({ force: true });

      await manual;
      finishFirst({ prod: { state: 'error', checkedTime: 1 } });
      await scheduled;

      // The manual re-check started later, so the older answer doesn’t land on top of it
      expect(deployments.current.prod.state).toBe('ready');
    });

    test('discards a response that lands after the resolution was cancelled', async () => {
      productionSHA.current = 'prod';

      // Settle the pending request by hand, so the test controls when the response lands
      /** @type {any} */
      let release;

      backendService.fetchDeployments.mockReturnValue(
        new Promise((resolve) => {
          release = resolve;
        }),
      );

      const promise = resolveDeployments();

      cancelDeployResolution();
      release({ prod: { state: 'ready', url: 'https://example.com', checkedTime: 1 } });
      await promise;

      // Still the placeholder, not the late result
      expect(deployments.current.prod).toEqual({ state: 'checking', checkedTime: 0 });
    });
  });

  describe('provisional results', () => {
    /**
     * Have the backend report the given state for every commit.
     * @param {object} status Status.
     */
    const report = (status) => {
      backendService.fetchDeployments.mockImplementation(async (/** @type {any[]} */ targets) =>
        Object.fromEntries(targets.map(({ sha }) => [sha, { ...status, checkedTime: Date.now() }])),
      );
    };

    beforeEach(() => {
      productionSHA.current = 'prod';
    });

    test('looks again for a while after an unrelated job has finished', async () => {
      report({ state: 'ready', recognized: false });
      await resolveDeployments();

      const until = deployments.current.prod.provisionalUntil;

      expect(until).toBe(Date.now() + UNKNOWN_GRACE_DURATION);

      // Later results don’t extend the wait
      vi.advanceTimersByTime(5000);
      await resolveDeployments({ pendingOnly: true });
      expect(backendService.fetchDeployments).toHaveBeenCalledTimes(2);
      expect(deployments.current.prod.provisionalUntil).toBe(until);

      vi.advanceTimersByTime(UNKNOWN_GRACE_DURATION);
      await resolveDeployments({ pendingOnly: true });
      expect(deployments.current.prod.provisionalUntil).toBeUndefined();

      // The result is final now
      await resolveDeployments({ pendingOnly: true });
      expect(backendService.fetchDeployments).toHaveBeenCalledTimes(3);
    });

    test.each([
      { state: 'ready', recognized: true },
      { state: 'pending', recognized: false },
      { state: 'unknown' },
    ])('takes %j as it is', async (status) => {
      report(status);
      await resolveDeployments();

      expect(deployments.current.prod).toEqual({ ...status, checkedTime: Date.now() });
    });

    test('takes the result of a pull request as final', async () => {
      productionSHA.current = '';
      allUnpublishedEntries.current = [createEntry({ headSHA: 'head' })];
      report({ state: 'ready', recognized: false });
      await resolveDeployments();

      expect(deployments.current.head.provisionalUntil).toBeUndefined();
    });
  });

  describe('dev mode reporting', () => {
    test('narrates each step, so a missing preview can be traced', async () => {
      const { prefs } = await import('$lib/services/user/prefs.svelte');
      const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);

      prefs.devModeEnabled = true;
      productionSHA.current = 'prod';

      // A fresh timestamp, so the second lookup below is a cache hit rather than a re-query
      const resolved = { prod: { state: 'ready', checkedTime: Date.now() } };

      backendService.fetchDeployments.mockResolvedValue(resolved);

      await resolveDeployments();

      expect(info).toHaveBeenCalledWith('deployPreview: looking up', [
        { sha: 'prod', branch: 'main', kind: 'production' },
      ]);

      expect(info).toHaveBeenCalledWith('deployPreview: resolved', resolved);

      // Nothing left to ask about once it’s settled
      await resolveDeployments();

      expect(info).toHaveBeenCalledWith(
        'deployPreview: nothing to look up',
        expect.objectContaining({ tracked: expect.any(Array) }),
      );

      prefs.devModeEnabled = false;
      info.mockRestore();
    });

    test('says so when the backend can’t report deployments', async () => {
      const { prefs } = await import('$lib/services/user/prefs.svelte');
      const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);

      prefs.devModeEnabled = true;
      backendService = { repository: { branch: 'main' } };
      /** @type {any} */ (backend).current = backendService;
      productionSHA.current = 'prod';

      await resolveDeployments();

      expect(info).toHaveBeenCalledWith(
        expect.stringContaining('not looking anything up'),
        expect.anything(),
      );

      prefs.devModeEnabled = false;
      info.mockRestore();
    });
  });

  describe('refreshProductionSHA', () => {
    test('records the head commit', async () => {
      backendService.fetchBranchHeadSHA.mockResolvedValue('abc');

      await refreshProductionSHA();

      expect(productionSHA.current).toBe('abc');
    });

    test('records an empty value when the commit is unavailable', async () => {
      backendService.fetchBranchHeadSHA.mockResolvedValue(undefined);
      productionSHA.current = 'old';

      await refreshProductionSHA();

      expect(productionSHA.current).toBe('');
    });

    test('does nothing when the backend has no support', async () => {
      backendService = { repository: { branch: 'main' } };
      /** @type {any} */ (backend).current = backendService;
      productionSHA.current = 'old';

      await refreshProductionSHA();

      expect(productionSHA.current).toBe('old');
    });

    test('keeps the previous value when the request fails', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      backendService.fetchBranchHeadSHA.mockRejectedValue(new Error('Not found'));
      productionSHA.current = 'old';

      await refreshProductionSHA();

      expect(productionSHA.current).toBe('old');
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });
  });

  describe('a commit being deployed again', () => {
    beforeEach(() => {
      productionSHA.current = 'prod';
      requestedRebuild.current = { sha: 'prod', ignoredIds: ['check:1'], time: 1 };
    });

    test('has the finished runs ignored', () => {
      expect(getDeployTargets()).toEqual([
        { sha: 'prod', branch: 'main', kind: 'production', ignoredIds: ['check:1'] },
      ]);
    });

    test('has nothing ignored once the head has moved', () => {
      productionSHA.current = 'next';

      expect(getDeployTargets()).toEqual([{ sha: 'next', branch: 'main', kind: 'production' }]);
    });

    test('has nothing ignored for the preview of another branch', () => {
      branchSelection.current = { branch: 'staging', overridden: true };

      expect(getDeployTargets()).toEqual([{ sha: 'prod', branch: 'main', kind: 'preview' }]);
    });

    test('stops ignoring a run found running again', async () => {
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'pending', checkedTime: 2, restartedIds: ['check:1'] },
      });

      await resolveDeployments({ force: true });

      expect(requestedRebuild.current).toEqual({ sha: 'prod', ignoredIds: [], time: 1 });
    });

    test('leaves the list of another commit alone', async () => {
      requestedRebuild.current = { sha: 'old', ignoredIds: ['check:1'], time: 1 };
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'pending', checkedTime: 2, restartedIds: ['check:1'] },
      });

      await resolveDeployments({ force: true });

      expect(requestedRebuild.current.ignoredIds).toEqual(['check:1']);
    });

    test('doesn’t take a run found running again for a finished one', async () => {
      deployments.current = {
        prod: { state: 'error', checkedTime: 1, finishedIds: ['check:1', 'check:2'] },
      };
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'pending', checkedTime: 2, restartedIds: ['check:1'] },
      });

      await expect(fetchFinishedDeploymentIds('prod')).resolves.toEqual(['check:2']);
      expect(requestedRebuild.current?.ignoredIds).toEqual([]);
    });

    test('keeps the site address while the new run reports nothing', async () => {
      deployments.current = {
        prod: { state: 'checking', checkedTime: 0, url: 'https://example.com' },
      };
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'unknown', checkedTime: 2 },
      });

      await resolveDeployments({ force: true });

      expect(deployments.current.prod).toEqual({
        state: 'unknown',
        checkedTime: 2,
        url: 'https://example.com',
      });
    });

    test('takes the address the new run reports', async () => {
      deployments.current = {
        prod: { state: 'checking', checkedTime: 0, url: 'https://old.example.com' },
      };
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'ready', checkedTime: 2, url: 'https://new.example.com' },
      });

      await resolveDeployments({ force: true });

      expect(deployments.current.prod.url).toBe('https://new.example.com');
    });

    test('doesn’t carry an address over for an ordinary commit', async () => {
      requestedRebuild.current = undefined;
      deployments.current = {
        prod: { state: 'ready', checkedTime: 0, url: 'https://example.com' },
      };
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'unknown', checkedTime: 2 },
      });

      await resolveDeployments({ force: true });

      expect(deployments.current.prod.url).toBeUndefined();
    });
  });

  describe('fetchFinishedDeploymentIds', () => {
    beforeEach(() => {
      productionSHA.current = 'prod';
      allUnpublishedEntries.current = [createEntry({ headSHA: 'a' })];
    });

    test('doesn’t wait for a slow answer', async () => {
      deployments.current = { prod: { state: 'error', checkedTime: 1, finishedIds: ['check:1'] } };
      backendService.fetchDeployments.mockReturnValue(new Promise(() => {}));

      const promise = fetchFinishedDeploymentIds('prod');

      await vi.advanceTimersByTimeAsync(REBUILD_LOOKUP_TIMEOUT);

      await expect(promise).resolves.toEqual(['check:1']);
    });

    test('looks that commit up alone, without recording the result', async () => {
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'error', checkedTime: 1, finishedIds: ['check:1'] },
      });

      await expect(fetchFinishedDeploymentIds('prod')).resolves.toEqual(['check:1']);
      expect(backendService.fetchDeployments).toHaveBeenCalledWith([
        { sha: 'prod', branch: 'main', kind: 'production' },
      ]);
      expect(deployments.current).toEqual({});
    });

    test('adds the IDs already on record, as a source may be missing', async () => {
      deployments.current = {
        prod: { state: 'error', checkedTime: 1, finishedIds: ['status:1', 'check:1'] },
      };
      backendService.fetchDeployments.mockResolvedValue({
        prod: { state: 'error', checkedTime: 1, finishedIds: ['check:1', 'check:2'] },
      });

      await expect(fetchFinishedDeploymentIds('prod')).resolves.toEqual([
        'status:1',
        'check:1',
        'check:2',
      ]);
    });

    test('falls back to the IDs on record when the lookup fails', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      deployments.current = {
        prod: { state: 'error', checkedTime: 1, finishedIds: ['check:1'] },
      };
      backendService.fetchDeployments.mockRejectedValue(new Error('Nope'));

      await expect(fetchFinishedDeploymentIds('prod')).resolves.toEqual(['check:1']);
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });

    test('returns nothing when nothing is reported', async () => {
      await expect(fetchFinishedDeploymentIds('prod')).resolves.toEqual([]);

      backendService.fetchDeployments = undefined;

      await expect(fetchFinishedDeploymentIds('prod')).resolves.toEqual([]);
    });
  });

  describe('followMergedCommit', () => {
    beforeEach(() => {
      siteBuildTracked.current = false;
      productionSHA.current = 'old';
    });

    test('follows the build of the merge commit', async () => {
      backendService.fetchBranchHeadSHA.mockResolvedValue('new');

      await followMergedCommit('old');

      expect(productionSHA.current).toBe('new');
      expect(siteBuildTracked.current).toBe(true);
    });

    test('follows a merge commit the check for remote changes has already found', async () => {
      productionSHA.current = 'new';
      backendService.fetchBranchHeadSHA.mockResolvedValue('new');

      await followMergedCommit('old');

      expect(siteBuildTracked.current).toBe(true);
    });

    test('follows nothing when the head couldn’t be read', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      backendService.fetchBranchHeadSHA.mockRejectedValue(new Error('Nope'));

      await followMergedCommit('old');

      expect(siteBuildTracked.current).toBe(false);
      error.mockRestore();
    });
  });

  describe('initDeployments', () => {
    test('keeps an unexpected failure from escaping as an unhandled rejection', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      // Nothing awaits this call, so anything thrown here would otherwise go unreported
      Object.defineProperty(backend, 'current', {
        configurable: true,
        /**
         * Fail on read.
         * @throws {Error} Always.
         */
        get: () => {
          throw new Error('State unavailable');
        },
      });

      await expect(initDeployments()).resolves.toBeUndefined();
      expect(error).toHaveBeenCalledWith(
        'Failed to look up the deployment info.',
        expect.any(Error),
      );

      error.mockRestore();
      Object.defineProperty(backend, 'current', {
        configurable: true,
        writable: true,
        value: undefined,
      });
    });

    test('resolves the production commit and then its deployment', async () => {
      backendService.fetchBranchHeadSHA.mockResolvedValue('abc');
      backendService.fetchDeployments.mockResolvedValue({
        abc: { state: 'ready', checkedTime: 1 },
      });

      await initDeployments();

      expect(productionSHA.current).toBe('abc');
      expect(deployments.current.abc).toEqual({ state: 'ready', checkedTime: 1 });
    });

    test('takes the head the content has just been loaded from, without fetching it', async () => {
      backendService.fetchDeployments.mockResolvedValue({
        def: { state: 'building', checkedTime: 1 },
      });

      await initDeployments({ head: 'def' });

      expect(backendService.fetchBranchHeadSHA).not.toHaveBeenCalled();
      expect(productionSHA.current).toBe('def');
      expect(deployments.current.def).toEqual({ state: 'building', checkedTime: 1 });
    });

    test('follows nothing when deployments can’t be looked up', async () => {
      siteBuildTracked.current = false;
      backendService.fetchDeployments = undefined;

      await initDeployments({ head: 'def' });

      expect(siteBuildTracked.current).toBe(false);
    });

    test.each([
      [{ state: 'pending' }, true],
      [{ state: 'ready', othersPending: true }, true],
      [{ state: 'ready' }, false],
    ])('follows the build found at sign-in if it’s running: %j', async (status, tracked) => {
      siteBuildTracked.current = false;
      backendService.fetchDeployments.mockResolvedValue({ def: { ...status, checkedTime: 1 } });

      await initDeployments({ head: 'def' });

      expect(siteBuildTracked.current).toBe(tracked);
    });
  });
});
