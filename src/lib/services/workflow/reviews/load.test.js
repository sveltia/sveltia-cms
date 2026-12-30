import { beforeEach, describe, expect, test, vi } from 'vitest';

import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { forgetReviews } from '$lib/services/backends/git/shared/workflow-reads';
import { cmsConfig } from '$lib/services/config';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import {
  _resetReviewLoadState,
  loadReviewActivity,
  loadReviewStates,
  refreshReview,
} from '$lib/services/workflow/reviews/load';
import { resetReviews, reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';
import { getWorkflowService } from '$lib/services/workflow/service';

vi.mock('$lib/services/backends/git/shared/head', () => {
  const generation = { current: 0 };

  return {
    /**
     * Compare the generation at creation with the current one.
     * @returns {() => boolean} Check.
     */
    createStaleCheck: () => {
      const created = generation.current;

      return () => created !== generation.current;
    },
    dataGeneration: generation,
  };
});
vi.mock('$lib/services/backends/git/shared/workflow-reads', () => ({ forgetReviews: vi.fn() }));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/workflow', () => ({ allUnpublishedEntries: { current: [] } }));
vi.mock('$lib/services/workflow/asset-branch', () => ({ assetRequests: { current: [] } }));
vi.mock('$lib/services/workflow/change-set-state', () => ({ changeSetRequests: { current: [] } }));
vi.mock('$lib/services/workflow/open-authoring', () => ({ openAuthoring: { current: false } }));
vi.mock('$lib/services/workflow/service', () => ({ getWorkflowService: vi.fn() }));

const fetchReviewStates = vi.fn();
const fetchReviewActivity = vi.fn();
const contributorState = /** @type {{ current: boolean }} */ (openAuthoring);
/**
 * Create a review state.
 * @param {string} id Review ID.
 * @returns {any} State.
 */
const state = (id) => ({ reviews: [{ id }], requestedReviewers: [] });
/**
 * Create an activity.
 * @param {string} id Review ID.
 * @returns {any} Activity.
 */
const activity = (id) => ({ ...state(id), comments: [], threads: [] });

describe('workflow/reviews/load', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetReviewLoadState();
    resetReviews();
    dataGeneration.current = 0;
    contributorState.current = false;
    /** @type {any} */ (cmsConfig).current = { publish_mode: 'editorial_workflow' };
    /** @type {any} */ (allUnpublishedEntries).current = [
      { workflow: { pullRequest: { number: 1 } } },
      { workflow: { pullRequest: {} } },
    ];
    /** @type {any} */ (assetRequests).current = [{ number: 2 }, { number: 1 }];
    /** @type {any} */ (changeSetRequests).current = [{ number: 3 }];
    vi.mocked(getWorkflowService).mockReturnValue(
      /** @type {any} */ ({ fetchReviewStates, fetchReviewActivity }),
    );
    fetchReviewStates.mockResolvedValue(new Map([[1, state('a')]]));
    fetchReviewActivity.mockResolvedValue(activity('x'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  describe('loadReviewStates()', () => {
    test('reads each pull request once and replaces what is known', async () => {
      reviewStates.current = { 2: state('kept'), 9: state('closed') };

      await loadReviewStates();

      expect(fetchReviewStates.mock.calls[0][0].map((/** @type {any} */ p) => p.number)).toEqual([
        1, 2, 3,
      ]);
      expect(reviewStates.current).toEqual({ 1: state('a'), 2: state('kept') });
    });

    test('doesn’t fetch without pull requests', async () => {
      /** @type {any} */ (allUnpublishedEntries).current = [];
      /** @type {any} */ (assetRequests).current = [];
      /** @type {any} */ (changeSetRequests).current = [];

      await loadReviewStates();

      expect(fetchReviewStates).not.toHaveBeenCalled();
      expect(reviewStates.current).toEqual({});
    });

    test('is skipped without a review stage, unless with Open Authoring', async () => {
      /** @type {any} */ (cmsConfig).current = { publish_mode: 'preview' };
      await loadReviewStates();
      expect(fetchReviewStates).not.toHaveBeenCalled();

      contributorState.current = true;
      await loadReviewStates();
      expect(fetchReviewStates).toHaveBeenCalledTimes(1);
    });

    test('is skipped without a backend that reads reviews', async () => {
      vi.mocked(getWorkflowService).mockReturnValue(/** @type {any} */ ({}));
      await loadReviewStates();
      vi.mocked(getWorkflowService).mockReturnValue(/** @type {any} */ (undefined));
      await loadReviewStates();

      expect(fetchReviewStates).not.toHaveBeenCalled();
    });

    test('reads again after a call made in flight', async () => {
      const first = loadReviewStates();
      const second = loadReviewStates();

      await Promise.all([first, second]);

      expect(fetchReviewStates).toHaveBeenCalledTimes(2);
    });

    test('only logs a failure', async () => {
      fetchReviewStates.mockRejectedValue(new Error('down'));

      await expect(loadReviewStates()).resolves.toBeUndefined();
      // eslint-disable-next-line no-console
      expect(console.error).toHaveBeenCalled();
    });

    test('discards the result of an ended session', async () => {
      const promise = loadReviewStates();

      dataGeneration.current = 1;
      await promise;

      expect(reviewStates.current).toEqual({});
      await loadReviewStates();
      expect(fetchReviewStates).toHaveBeenCalledTimes(2);
    });

    test('doesn’t join a read of an ended session', async () => {
      const older = loadReviewStates();

      dataGeneration.current = 1;

      const newer = loadReviewStates();

      await Promise.all([older, newer]);

      expect(fetchReviewStates).toHaveBeenCalledTimes(2);
      expect(reviewStates.current).toEqual({ 1: state('a') });
    });

    test('reads again the activity of a pull request whose state has changed', async () => {
      await loadReviewActivity(/** @type {any} */ ({ number: 1 }));
      fetchReviewStates.mockResolvedValue(
        new Map([
          [1, state('new')],
          [2, state('b')],
        ]),
      );
      reviewStates.current = { 1: state('x'), 2: state('a') };
      fetchReviewActivity.mockClear();

      await loadReviewStates();

      expect(fetchReviewActivity).toHaveBeenCalledTimes(1);
      expect(fetchReviewActivity).toHaveBeenCalledWith({ number: 1 });
    });

    test('keeps a newer state read with the activity', async () => {
      /** @type {PromiseWithResolvers<any>} */
      const states = Promise.withResolvers();

      fetchReviewStates.mockReturnValue(states.promise);

      const promise = loadReviewStates();

      await loadReviewActivity(/** @type {any} */ ({ number: 1 }));
      states.resolve(new Map([[1, state('old')]]));
      await promise;

      expect(reviewStates.current[1]).toEqual(state('x'));
    });
  });

  describe('loadReviewActivity()', () => {
    const pullRequest = /** @type {any} */ ({ number: 1 });

    test('does nothing without a number', async () => {
      await expect(loadReviewActivity(/** @type {any} */ ({}))).resolves.toBeUndefined();
      expect(fetchReviewActivity).not.toHaveBeenCalled();
    });

    test('joins a read in flight, and otherwise reads again', async () => {
      const first = loadReviewActivity(pullRequest);
      const second = loadReviewActivity(pullRequest);

      expect(reviewActivities.current[1]).toEqual({ status: 'loading', activity: undefined });
      await expect(first).resolves.toEqual(activity('x'));
      await expect(second).resolves.toEqual(activity('x'));
      expect(fetchReviewActivity).toHaveBeenCalledTimes(1);
      expect(reviewStates.current[1]).toEqual(state('x'));

      // Nothing tells of a reply someone else has posted since
      fetchReviewActivity.mockResolvedValue(activity('y'));

      const reopened = loadReviewActivity(pullRequest, { force: true });

      expect(reviewActivities.current[1]).toEqual({ status: 'loading', activity: activity('x') });
      await expect(reopened).resolves.toEqual(activity('y'));
    });

    test('reuses activity read less than 30 seconds ago', async () => {
      vi.useFakeTimers({ now: 0 });

      const request = /** @type {any} */ ({ number: 1, headSHA: 'a', status: 'draft' });

      await loadReviewActivity(request);
      vi.setSystemTime(29_999);
      await expect(loadReviewActivity(request)).resolves.toEqual(activity('x'));
      expect(fetchReviewActivity).toHaveBeenCalledTimes(1);

      // A new head, stage or update date reads it again
      await loadReviewActivity({ ...request, headSHA: 'b' });
      await loadReviewActivity({ ...request, headSHA: 'b', status: 'pending_review' });
      await loadReviewActivity({
        ...request,
        headSHA: 'b',
        status: 'pending_review',
        updatedDate: new Date(5),
      });
      expect(fetchReviewActivity).toHaveBeenCalledTimes(4);

      await loadReviewActivity(request, { force: true });
      expect(fetchReviewActivity).toHaveBeenCalledTimes(5);

      // It’s stale after a while
      vi.setSystemTime(60_000);
      await loadReviewActivity(request);
      expect(fetchReviewActivity).toHaveBeenCalledTimes(6);

      // And nothing is reused once the store has been cleared, e.g. on signing out
      resetReviews();
      await loadReviewActivity(request);
      expect(fetchReviewActivity).toHaveBeenCalledTimes(7);
      vi.useRealTimers();
    });

    test('keeps the activity read before on failure', async () => {
      await loadReviewActivity(pullRequest);
      fetchReviewActivity.mockRejectedValue(new Error('down'));

      await expect(loadReviewActivity(pullRequest, { force: true })).resolves.toEqual(
        activity('x'),
      );
      expect(reviewActivities.current[1]).toEqual({ status: 'error', activity: activity('x') });
    });

    test('ignores a result older than a newer read', async () => {
      /** @type {PromiseWithResolvers<any>} */
      const slow = Promise.withResolvers();

      fetchReviewActivity.mockReturnValueOnce(slow.promise);

      const older = loadReviewActivity(pullRequest);
      const newer = loadReviewActivity(pullRequest, { force: true });

      await newer;
      slow.resolve(activity('old'));
      await older;

      expect(reviewActivities.current[1]).toEqual({ status: 'loaded', activity: activity('x') });
    });

    test('ignores a failure older than a newer read', async () => {
      /** @type {PromiseWithResolvers<any>} */
      const slow = Promise.withResolvers();

      fetchReviewActivity.mockReturnValueOnce(slow.promise);

      const older = loadReviewActivity(pullRequest);

      await loadReviewActivity(pullRequest, { force: true });
      slow.reject(new Error('down'));
      await older;

      expect(reviewActivities.current[1]?.status).toBe('loaded');
    });

    test('ignores the result of an ended session', async () => {
      const promise = loadReviewActivity(pullRequest);

      dataGeneration.current = 1;
      resetReviews();

      await expect(promise).resolves.toBeUndefined();
      expect(reviewActivities.current).toEqual({});

      await loadReviewActivity(pullRequest);
      expect(fetchReviewActivity).toHaveBeenCalledTimes(2);
    });
  });

  describe('refreshReview()', () => {
    const request = /** @type {any} */ ({ number: 1 });

    test('reads the verdicts alone when the conversation hasn’t been read', async () => {
      await refreshReview(request);

      expect(fetchReviewStates).toHaveBeenCalledExactlyOnceWith([request]);
      expect(forgetReviews).toHaveBeenCalledExactlyOnceWith(1);
      expect(forgetReviews).toHaveBeenCalledBefore(fetchReviewStates);
      expect(fetchReviewActivity).not.toHaveBeenCalled();
      expect(reviewStates.current[1]).toEqual(state('a'));
    });

    test('reads the conversation again once it has been read', async () => {
      await loadReviewActivity(request);
      fetchReviewActivity.mockResolvedValue(activity('y'));
      await refreshReview(request);

      expect(fetchReviewStates).not.toHaveBeenCalled();
      expect(fetchReviewActivity).toHaveBeenCalledTimes(2);
      expect(reviewStates.current[1]).toEqual(state('y'));
    });

    test('reads nothing without a review stage or a backend that reads reviews', async () => {
      /** @type {any} */ (cmsConfig).current = { publish_mode: 'preview' };
      await refreshReview(request);
      vi.mocked(getWorkflowService).mockReturnValue(/** @type {any} */ ({}));
      await refreshReview(request);

      expect(fetchReviewStates).not.toHaveBeenCalled();
    });

    test('keeps what it has when nothing is read', async () => {
      reviewStates.current = { 1: state('kept') };
      fetchReviewStates.mockResolvedValueOnce(new Map());
      await refreshReview(request);
      fetchReviewStates.mockRejectedValueOnce(new Error('down'));
      await refreshReview(request);

      expect(reviewStates.current[1]).toEqual(state('kept'));
      // eslint-disable-next-line no-console
      expect(console.error).toHaveBeenCalledOnce();
    });

    test('doesn’t overwrite a newer read, or write after the session has ended', async () => {
      /** @type {PromiseWithResolvers<any>} */
      const slow = Promise.withResolvers();

      fetchReviewStates.mockReturnValueOnce(slow.promise);

      const first = refreshReview(request);

      await loadReviewActivity(request);
      slow.resolve(new Map([[1, state('old')]]));
      await first;
      expect(reviewStates.current[1]).toEqual(state('x'));

      resetReviews();
      fetchReviewStates.mockImplementationOnce(async () => {
        dataGeneration.current += 1;

        return new Map([[1, state('gone')]]);
      });
      await refreshReview(request);
      expect(reviewStates.current).toEqual({});
    });
  });
});
