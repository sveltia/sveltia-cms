import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  deployments,
  deployPollTimedOut,
  dismissSiteBuild,
  forgetDeployments,
  isDeploySettled,
  lastCommitPublishHint,
  productionSHA,
  requestedRebuild,
  resetDeployments,
  setLastCommitPublishHint,
  siteBuildTracked,
  trackSiteBuild,
} from '$lib/services/deployments';

describe('Deployment stores', () => {
  beforeEach(() => {
    resetDeployments();
  });

  describe('forgetDeployments', () => {
    test('drops only the given commits', () => {
      deployments.current = {
        a: { state: 'ready', checkedTime: 0 },
        b: { state: 'ready', checkedTime: 0 },
      };

      forgetDeployments(['a']);

      expect(deployments.current).toEqual({ b: { state: 'ready', checkedTime: 0 } });
    });

    test('does nothing without a commit', () => {
      deployments.current = { a: { state: 'ready', checkedTime: 0 } };

      const before = deployments.current;

      forgetDeployments([]);
      // A pull request opened in an older session has no head commit recorded
      forgetDeployments([undefined]);

      expect(deployments.current).toBe(before);
    });
  });

  describe('resetDeployments', () => {
    test('clears every store', () => {
      deployments.current = { a: { state: 'ready', checkedTime: 0 } };
      productionSHA.current = 'abc';
      deployPollTimedOut.current = true;
      lastCommitPublishHint.current = { published: false, time: 1000 };

      resetDeployments();

      expect(deployments.current).toEqual({});
      expect(productionSHA.current).toBe('');
      expect(deployPollTimedOut.current).toBe(false);
      expect(lastCommitPublishHint.current).toEqual({ published: true, time: 0 });
    });
  });

  describe('setLastCommitPublishHint', () => {
    test('records the expectation with the current time', () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_700_000_000_000);

      setLastCommitPublishHint(false);

      expect(lastCommitPublishHint.current).toEqual({ published: false, time: 1_700_000_000_000 });

      vi.useRealTimers();
    });
  });

  test.each([
    [undefined, false],
    [{ state: 'checking' }, false],
    [{ state: 'pending' }, false],
    [{ state: 'unknown' }, true],
    [{ state: 'ready' }, true],
    [{ state: 'error' }, true],
    [{ state: 'ready', othersPending: true }, false],
    [{ state: 'error', provisionalUntil: 1 }, false],
  ])('tells whether %j is settled', (status, settled) => {
    expect(isDeploySettled(/** @type {any} */ (status))).toBe(settled);
  });

  describe('site build tracking', () => {
    test('follows a deploying commit and stops for one that skips the build', () => {
      trackSiteBuild(true);
      expect(siteBuildTracked.current).toBe(true);

      trackSiteBuild(false);
      expect(siteBuildTracked.current).toBe(false);
    });

    test('forgets that the re-checks gave up only for a deploying commit', () => {
      deployPollTimedOut.current = true;

      trackSiteBuild(false);
      expect(deployPollTimedOut.current).toBe(true);

      trackSiteBuild(true);
      expect(deployPollTimedOut.current).toBe(false);
    });

    test('can be dismissed', () => {
      trackSiteBuild(true);
      dismissSiteBuild();

      expect(siteBuildTracked.current).toBe(false);
    });

    test('is reset on sign-out', () => {
      trackSiteBuild(true);
      resetDeployments();

      expect(siteBuildTracked.current).toBe(false);
    });

    test('forgets a requested rebuild on sign-out', () => {
      requestedRebuild.current = { sha: 'abc', ignoredIds: [], time: 1 };
      resetDeployments();

      expect(requestedRebuild.current).toBeUndefined();
    });
  });
});
