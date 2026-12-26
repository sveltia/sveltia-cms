// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  deployments,
  deployPollTimedOut,
  dismissSiteBuild,
  productionSHA,
  resetDeployments,
  trackSiteBuild,
} from '$lib/services/deployments';
import { siteBuildStatus, siteBuildUnsettled } from '$lib/services/deployments/site';
import { createRootEffect } from '$lib/services/utils/state.svelte';

/**
 * @import { DeployState } from '$lib/types/private';
 */

const mocks = await vi.hoisted(async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return {
    overridden: createRawState(false),
    config: createRawState(/** @type {any} */ ({})),
    canResolve: createRawState(true),
  };
});

vi.mock('$lib/services/backends/branch-selection', () => ({
  /**
   * Read the mocked branch state.
   * @returns {boolean} Result.
   */
  isBranchOverridden: () => mocks.overridden.current,
}));
vi.mock('$lib/services/config', () => ({ cmsConfig: mocks.config }));
vi.mock('$lib/services/config/state', () => ({ cmsConfig: mocks.config }));
vi.mock('$lib/services/deployments/resolve', () => ({
  /**
   * Read the mocked backend support.
   * @returns {boolean} Result.
   */
  canResolveDeployments: () => mocks.canResolve.current,
}));

/**
 * Record a status for the production commit.
 * @param {DeployState} state State.
 * @param {boolean} [recognized] Whether it’s named like a deployment.
 */
const setStatus = (state, recognized = true) => {
  deployments.current = { prod: { state, recognized, checkedTime: 0 } };
};

describe('Site build state', () => {
  beforeEach(() => {
    resetDeployments();
    mocks.overridden.current = false;
    mocks.config.current = {};
    mocks.canResolve.current = true;
    productionSHA.current = 'prod';
    trackSiteBuild(true);
  });

  test.each([
    ['pending', 'building', true],
    ['ready', 'updated', false],
    ['error', 'failed', false],
    ['checking', undefined, true],
    ['unknown', undefined, false],
  ])('reports a %s deployment', (state, status, unsettled) => {
    setStatus(/** @type {DeployState} */ (state));

    expect(siteBuildStatus.current).toBe(status);
    expect(siteBuildUnsettled.current).toBe(unsettled);
  });

  test('keeps checking a commit with no status yet', () => {
    expect(siteBuildStatus.current).toBeUndefined();
    expect(siteBuildUnsettled.current).toBe(true);
  });

  test.each([
    ['pending', true],
    ['ready', false],
    ['error', false],
  ])('ignores a %s job not named like a deployment', (state, unsettled) => {
    setStatus(/** @type {DeployState} */ (state), false);

    expect(siteBuildStatus.current).toBeUndefined();
    expect(siteBuildUnsettled.current).toBe(unsettled);
  });

  test.each([
    ['no change has been made here', () => dismissSiteBuild()],
    ['the commit was made to skip the build', () => trackSiteBuild(false)],
    [
      'there’s no production commit',
      () => {
        productionSHA.current = '';
      },
    ],
    [
      'another branch is used',
      () => {
        mocks.overridden.current = true;
      },
    ],
    [
      'preview links are off',
      () => {
        mocks.config.current = { show_preview_links: false };
      },
    ],
    [
      'deployments can’t be looked up',
      () => {
        mocks.canResolve.current = false;
      },
    ],
    [
      'the re-checks gave up',
      () => {
        deployPollTimedOut.current = true;
      },
    ],
  ])('reports nothing when %s', (_reason, apply) => {
    setStatus('pending');
    expect(siteBuildStatus.current).toBe('building');

    apply();

    expect(siteBuildStatus.current).toBeUndefined();
    expect(siteBuildUnsettled.current).toBe(false);
  });

  test('keeps saying the site is being built while another deployment is running', () => {
    deployments.current = {
      prod: { state: 'ready', recognized: true, othersPending: true, checkedTime: 0 },
    };

    expect(siteBuildStatus.current).toBe('building');
    expect(siteBuildUnsettled.current).toBe(true);
  });

  test.each([
    ['pending', false, undefined],
    ['ready', false, undefined],
    ['pending', true, 'building'],
  ])(
    'claims nothing while the production deployment waits for approval: %s, %s',
    (state, othersPending, expected) => {
      deployments.current = {
        prod: {
          state: /** @type {DeployState} */ (state),
          recognized: true,
          productionWaiting: true,
          othersPending,
          checkedTime: 0,
        },
      };

      expect(siteBuildStatus.current).toBe(expected);
    },
  );

  test('reports a failure when only another environment has been updated', () => {
    deployments.current = {
      prod: { state: 'ready', recognized: true, productionFailed: true, checkedTime: 0 },
    };

    expect(siteBuildStatus.current).toBe('failed');
    expect(siteBuildUnsettled.current).toBe(false);
  });

  test('keeps checking while the deployment may be yet to start', () => {
    deployments.current = {
      prod: { state: 'ready', recognized: false, provisionalUntil: 1, checkedTime: 0 },
    };

    expect(siteBuildStatus.current).toBeUndefined();
    expect(siteBuildUnsettled.current).toBe(true);
  });

  test('follows a later commit on the branch', () => {
    setStatus('pending');
    productionSHA.current = 'later';
    deployments.current = {
      ...deployments.current,
      later: { state: 'ready', recognized: true, checkedTime: 0 },
    };

    expect(siteBuildStatus.current).toBe('updated');
  });

  test('doesn’t re-run a holder for each answer', () => {
    const effect = vi.fn();

    const stop = createRootEffect(() => {
      effect(siteBuildUnsettled.current);
    });

    flushSync();
    setStatus('checking');
    flushSync();
    setStatus('pending');
    flushSync();

    expect(effect.mock.calls).toEqual([[true]]);

    setStatus('ready');
    flushSync();

    expect(effect.mock.calls).toEqual([[true], [false]]);
    stop();
  });
});
