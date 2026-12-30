/*
 * Reading the reviews of the open pull requests from the Git service. This is in the `workflow`
 * chunk; what it reads is kept in `state.js`.
 */

import { createStaleCheck } from '$lib/services/backends/git/shared/head';
import { cmsConfig } from '$lib/services/config';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import {
  getPublishModeOptions,
  getPublishModeScopes,
  isWorkflowMode,
} from '$lib/services/workflow/config';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';
import { getWorkflowService } from '$lib/services/workflow/service';

/**
 * @import { ReviewActivity, ReviewState, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Order of the reads, so an older one doesn’t overwrite what a newer one has written.
 */
let sequence = 0;
/**
 * Position of the latest activity read that has written the state of each pull request.
 * @type {Map<number, number>}
 */
const stateStamps = new Map();
/**
 * Read of the review states in flight.
 * @type {{ promise: Promise<void>, isStale: () => boolean, again: boolean } | undefined}
 */
let pendingStates;
/**
 * How long activity read is taken for current, so e.g. opening the Review panel right after the
 * editor doesn’t read it again. A new head or stage, and `force`, read it again regardless.
 */
const ACTIVITY_FRESH_MS = 30_000;
/**
 * When the activity of each pull request was last read, and as of which version of it.
 * @type {Map<number, { time: number, version: string }>}
 */
const activityReads = new Map();
/**
 * Activity read in flight.
 * @typedef {object} PendingActivity
 * @property {Promise<ReviewActivity | undefined>} promise Read.
 * @property {() => boolean} isStale Stale-session check.
 * @property {number} sequence Position of the read.
 */
/**
 * Activity reads in flight, keyed by pull request number.
 * @type {Map<number, PendingActivity>}
 */
const pendingActivities = new Map();

/**
 * Take the next position in the order of the reads.
 * @returns {number} Position.
 */
const takePosition = () => {
  sequence += 1;

  return sequence;
};

/**
 * Start a read, which is to be dropped once the session has ended or a newer read has written.
 * @returns {{ isStale: () => boolean, position: number }} Stale-session check and position.
 */
const startRead = () => ({ isStale: createStaleCheck(), position: takePosition() });

/**
 * Check whether reviews are of any use: with Open Authoring, or with a workflow that has a review
 * stage for the site or a collection.
 * @returns {boolean} Result.
 */
const isReviewInUse = () =>
  openAuthoring.current ||
  getPublishModeScopes(cmsConfig.current).some((collection) => {
    const { type, stages } = getPublishModeOptions({ cmsConfig: cmsConfig.current, collection });

    return isWorkflowMode(type) && stages.length > 1;
  });

/**
 * Get the open pull requests of every kind, once each.
 * @returns {Map<number, WorkflowPullRequest>} Pull requests keyed by number.
 */
const getOpenPullRequests = () =>
  new Map(
    [
      ...allUnpublishedEntries.current.map(({ workflow }) => workflow.pullRequest),
      ...assetRequests.current,
      ...changeSetRequests.current,
    ].flatMap((pullRequest) =>
      pullRequest.number === undefined ? [] : [[pullRequest.number, pullRequest]],
    ),
  );

/**
 * Get what tells the versions of a pull request apart, going by what is known of it.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {string} Version.
 */
const getVersion = ({ headSHA, status, updatedDate }) =>
  `${headSHA}:${status}:${updatedDate?.getTime()}`;

/**
 * Store the verdicts read about a pull request.
 * @param {number} number Pull request number.
 * @param {ReviewState} state State.
 * @param {number} position Position of the read.
 */
const setState = (number, state, position) => {
  stateStamps.set(number, position);
  reviewStates.current = { ...reviewStates.current, [number]: state };
};

/**
 * Store what has been read about a pull request.
 * @param {number} number Pull request number.
 * @param {import('$lib/services/workflow/reviews/state').ReviewActivityState} state State.
 */
const setActivity = (number, state) => {
  reviewActivities.current = { ...reviewActivities.current, [number]: state };
};

/**
 * Read all the reviews and comments on a pull request, unless that was just done for the same
 * version of it. What was read before stays in the store meanwhile, but isn’t taken for current, as
 * nothing tells of a new reply.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {object} [options] Options.
 * @param {boolean} [options.force] Read again even if it’s being read or was just read, as
 * something has changed since.
 * @returns {Promise<ReviewActivity | undefined>} Activity, or the one read before if reading fails.
 */
export const loadReviewActivity = async (pullRequest, { force = false } = {}) => {
  const { number } = pullRequest;

  if (number === undefined) {
    return undefined;
  }

  const known = reviewActivities.current[number];
  const pending = pendingActivities.get(number);

  if (!force && pending && !pending.isStale()) {
    return pending.promise;
  }

  const version = getVersion(pullRequest);
  const read = activityReads.get(number);

  if (
    !force &&
    known?.status === 'loaded' &&
    read?.version === version &&
    Date.now() - read.time < ACTIVITY_FRESH_MS
  ) {
    return known.activity;
  }

  const { isStale, position } = startRead();
  /**
   * Check whether a newer read of this pull request has started, or the session has ended.
   * @returns {boolean} Result.
   */
  const isSuperseded = () => isStale() || pendingActivities.get(number)?.sequence !== position;

  setActivity(number, { status: 'loading', activity: known?.activity });

  const promise = (async () => {
    // Registered before anything can be superseded
    await Promise.resolve();

    try {
      const activity = await getWorkflowService().fetchReviewActivity(pullRequest);

      if (!isSuperseded()) {
        const { reviews, requestedReviewers, isPublic } = activity;

        setActivity(number, { status: 'loaded', activity });
        activityReads.set(number, { time: Date.now(), version });
        setState(number, { reviews, requestedReviewers, isPublic }, position);
      }
    } catch (/** @type {any} */ ex) {
      // eslint-disable-next-line no-console
      console.error(ex);

      if (!isSuperseded()) {
        setActivity(number, { status: 'error', activity: known?.activity });
      }
    } finally {
      if (!isSuperseded()) {
        pendingActivities.delete(number);
      }
    }

    return reviewActivities.current[number]?.activity;
  })();

  pendingActivities.set(number, { promise, isStale, sequence: position });

  return promise;
};

/**
 * Bring what is shown of the reviews of a pull request up to date after it has been approved or
 * the approval withdrawn. Everything said is only read again if it has been looked at; otherwise
 * the verdicts alone are, which is all a card on the board shows. A failure is only logged.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<void>}
 */
export const refreshReview = async (pullRequest) => {
  const { number } = /** @type {{ number: number }} */ (pullRequest);

  if (reviewActivities.current[number]) {
    await loadReviewActivity(pullRequest, { force: true });

    return;
  }

  const workflow = getWorkflowService();

  if (!workflow.fetchReviewStates || !isReviewInUse()) {
    return;
  }

  const { isStale, position } = startRead();

  try {
    const state = (await workflow.fetchReviewStates([pullRequest])).get(number);

    if (state && !isStale() && (stateStamps.get(number) ?? 0) < position) {
      setState(number, state, position);
    }
  } catch (/** @type {any} */ ex) {
    // eslint-disable-next-line no-console
    console.error(ex);
  }
};

/**
 * Read the review states once.
 * @param {() => boolean} isStale Stale-session check.
 * @returns {Promise<void>}
 */
const readReviewStates = async (isStale) => {
  const pullRequests = getOpenPullRequests();
  const startedAt = takePosition();

  /** @type {Map<number, ReviewState>} */
  const fetched = pullRequests.size
    ? await getWorkflowService().fetchReviewStates([...pullRequests.values()])
    : new Map();

  if (isStale()) {
    return;
  }

  const previous = reviewStates.current;
  const open = getOpenPullRequests();
  /** @type {WorkflowPullRequest[]} */
  const changed = [];

  reviewStates.current = Object.fromEntries(
    [...open].flatMap(([number, pullRequest]) => {
      const newer = (stateStamps.get(number) ?? 0) > startedAt;
      const state = newer ? previous[number] : (fetched.get(number) ?? previous[number]);

      if (!state) {
        return [];
      }

      // What has been said may have moved on as well
      if (previous[number] && JSON.stringify(state) !== JSON.stringify(previous[number])) {
        changed.push(pullRequest);
      }

      return [[number, state]];
    }),
  );

  changed
    .filter(({ number }) => reviewActivities.current[/** @type {number} */ (number)])
    .forEach((pullRequest) => {
      loadReviewActivity(pullRequest, { force: true });
    });
};

/**
 * Read the verdicts of all the open pull requests, replacing what is known, so those closed since
 * vanish. A pull request the backend couldn’t read keeps what it had. A call made while one is in
 * flight has it read again afterwards, as the pull requests may have changed. A failure is only
 * logged.
 * @returns {Promise<void>}
 */
export const loadReviewStates = async () => {
  if (pendingStates && !pendingStates.isStale()) {
    pendingStates.again = true;

    return pendingStates.promise;
  }

  if (!getWorkflowService()?.fetchReviewStates || !isReviewInUse()) {
    return undefined;
  }

  const isStale = createStaleCheck();
  const pending = { isStale, again: false, promise: Promise.resolve() };

  pendingStates = pending;
  pending.promise = (async () => {
    do {
      pending.again = false;

      try {
        // eslint-disable-next-line no-await-in-loop
        await readReviewStates(isStale);
      } catch (/** @type {any} */ ex) {
        // eslint-disable-next-line no-console
        console.error(ex);
      }
    } while (pending.again && !isStale());

    if (pendingStates === pending) {
      pendingStates = undefined;
    }
  })();

  return pending.promise;
};

/**
 * Forget the reads in flight. Used in tests.
 */
export const _resetReviewLoadState = () => {
  sequence = 0;
  stateStamps.clear();
  pendingStates = undefined;
  pendingActivities.clear();
  activityReads.clear();
};
