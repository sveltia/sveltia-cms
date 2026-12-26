import { _ } from '@sveltia/i18n';

import { canEdit } from '$lib/services/additions/roles';
import { formatPublishTime } from '$lib/services/additions/schedule-time';
import { fetchWithSession } from '$lib/services/additions/session-api';
import { onSocketMessage } from '$lib/services/additions/socket.svelte';
import { backend } from '$lib/services/backends';
import { createGeneration } from '$lib/services/utils/generation';
import {
  checkForWorkflowChanges,
  prepareScheduledPublish,
  updateWorkflowStatus,
} from '$lib/services/workflow/operations';

/**
 * Scheduled publishing with Sveltia CMS Additions: the CMS checks an unpublished entry as it would
 * right before publishing it, then the service merges its pull request at the time chosen, pinned
 * to the commit that was checked. A schedule is keyed by the pull request and the configured
 * branch, so it follows the entry through a rename, and a site whose CMS configurations use
 * different branches keeps them apart. Moving a schedule to the entry’s new commit after a save is
 * in `schedule-renewal.js`.
 * @import {
 * Entry,
 * EntryDraft,
 * StatusPillTone,
 * UnpublishedEntry,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

/**
 * A scheduled publish as Sveltia CMS Additions returns it.
 * @typedef {object} AdditionsSchedule
 * @property {string} key Schedule key.
 * @property {number} pull_request Number of the pull request.
 * @property {string} branch Its branch.
 * @property {string} head_sha Commit it’s merged at.
 * @property {string} base_branch Branch it goes to.
 * @property {'publish' | 'delete'} [action] What merging it does: publish the entry, or delete it.
 * Missing from a service that can only schedule publishing.
 * @property {'merge' | 'squash'} merge_method How it’s merged.
 * @property {string} publish_at When it’s published, as ISO 8601.
 * @property {'pending' | 'publishing' | 'published' | 'failed' | 'held'} status Status.
 * @property {string | null} error Why it failed or is held, as an error code.
 * @property {string | null} merge_sha Commit the merge made, once published.
 * @property {{ id: string, name: string } | null} user Who scheduled it.
 * @property {string} updated_at When it last changed.
 */

/**
 * What an entry’s schedule means for the user: `scheduled` while it’s waiting for its time,
 * `outdated` once the entry has changed since it was scheduled, which the service would refuse to
 * publish, `failed` or `held` if the service couldn’t publish it, and `published` once it has.
 * @typedef {'scheduled' | 'outdated' | 'failed' | 'held' | 'published'} ScheduleState
 */

/**
 * The schedules, kept up to date over the socket.
 */
export const additionsSchedules = $state({
  /**
   * Whether the service schedules publishing. One released before it could doesn’t.
   */
  supported: false,
  /**
   * Schedules by key.
   * @type {Record<string, AdditionsSchedule>}
   */
  items: {},
  /**
   * Keys of the schedules being moved to an entry’s new commit after a save, which aren’t shown as
   * out of date meanwhile.
   * @type {string[]}
   */
  renewing: [],
});

/**
 * Generation of the schedules, which is bumped once they’ve been forgotten, so a request still in
 * flight when the user signs out doesn’t bring them back.
 */
const generation = createGeneration();

/**
 * Get the key of the schedule of a pull request.
 * @param {number} number Pull request number.
 * @returns {string} Key.
 */
export const getScheduleKey = (number) =>
  `pull/${number}@${backend.current?.repository?.branch ?? ''}`;

/**
 * Get the schedule of an unpublished entry, if it has one.
 * @param {UnpublishedEntry | undefined} entry Entry.
 * @returns {AdditionsSchedule | undefined} Schedule.
 */
export const getEntrySchedule = (entry) => {
  const number = entry?.workflow.pullRequest.number;

  return number === undefined ? undefined : additionsSchedules.items[getScheduleKey(number)];
};

/**
 * Check whether a schedule deletes an entry rather than publishing it.
 * @param {AdditionsSchedule} schedule Schedule.
 * @returns {boolean} Result.
 */
export const isDeletionSchedule = (schedule) => schedule.action === 'delete';

/**
 * Get the schedule of an unpublished entry that does what merging its pull request does now:
 * publish the entry, or carry out its pending deletion. One left from before the entry became a
 * removal doesn’t count.
 * @param {UnpublishedEntry} entry Entry.
 * @returns {AdditionsSchedule | undefined} Schedule.
 */
export const getMatchingSchedule = (entry) => {
  const schedule = getEntrySchedule(entry);

  return schedule && isDeletionSchedule(schedule) === (entry.workflow.status === 'pending_deletion')
    ? schedule
    : undefined;
};

/**
 * Check whether a schedule is waiting for its time. One being published right now counts as well
 * until it’s done, though nothing can change it meanwhile.
 * @param {AdditionsSchedule | undefined} schedule Schedule.
 * @returns {boolean} Result.
 */
const isWaiting = (schedule) => schedule?.status === 'pending' || schedule?.status === 'publishing';

/**
 * Check whether an unpublished entry is waiting to be published, or deleted, on schedule, so it’s
 * rescheduled rather than scheduled anew.
 * @param {UnpublishedEntry} entry Entry.
 * @returns {boolean} Result.
 */
export const isSchedulePending = (entry) => isWaiting(getMatchingSchedule(entry));

/**
 * Get what an entry’s schedule means for the user.
 * @param {UnpublishedEntry} entry Entry.
 * @param {AdditionsSchedule} schedule Its schedule.
 * @returns {ScheduleState} State.
 */
export const getScheduleState = (entry, schedule) => {
  if (isWaiting(schedule)) {
    const { headSHA } = entry.workflow.pullRequest;

    return headSHA &&
      headSHA.toLowerCase() !== schedule.head_sha &&
      !additionsSchedules.renewing.includes(schedule.key)
      ? 'outdated'
      : 'scheduled';
  }

  // A waiting schedule has been handled above
  return schedule.status === 'published'
    ? 'published'
    : /** @type {ScheduleState} */ (schedule.status);
};

/**
 * Pill tone of each schedule state shown.
 * @type {Record<Exclude<ScheduleState, 'published'>, StatusPillTone>}
 */
const BADGE_TONES = {
  scheduled: 'info',
  outdated: 'warning',
  failed: 'error',
  held: 'error',
};

/**
 * Get the badge of an entry’s schedule, if it has one to show. A done one has none, as the entry
 * leaves the unpublished ones.
 * @param {UnpublishedEntry} entry Entry.
 * @returns {{ state: Exclude<ScheduleState, 'published'>, deletion: boolean, tone: StatusPillTone,
 * labelKey: string, title: string } | undefined} Badge, which says whether the schedule deletes the
 * entry.
 */
export const getScheduleBadge = (entry) => {
  const schedule = getMatchingSchedule(entry);
  const state = schedule ? getScheduleState(entry, schedule) : undefined;

  if (!schedule || !state || state === 'published') {
    return undefined;
  }

  const deletion = isDeletionSchedule(schedule);

  return {
    state,
    deletion,
    tone: BADGE_TONES[state],
    labelKey: `additions.schedules.state.${deletion && state === 'scheduled' ? 'deletion_' : ''}${
      state
    }`,
    title:
      state === 'scheduled'
        ? _('additions.schedules.scheduled_for', { values: { date: formatPublishTime(schedule) } })
        : _(`additions.schedules.${deletion ? 'deletion_' : ''}${state}_description`),
  };
};

/**
 * Check whether the signed-in user can schedule publishing: the service has to support it, and the
 * user has to be able to publish, which a viewer can’t.
 * @returns {boolean} Result.
 */
export const canSchedule = () => additionsSchedules.supported && canEdit();

/**
 * Save a schedule in the store.
 * @param {string} key Key.
 * @param {AdditionsSchedule | null} schedule Schedule, or `null` once it’s gone.
 */
const storeSchedule = (key, schedule) => {
  if (schedule) {
    additionsSchedules.items[key] = schedule;
  } else {
    delete additionsSchedules.items[key];
  }
};

/**
 * Load every schedule. A service that doesn’t know the endpoint can’t schedule publishing.
 * @returns {Promise<void>}
 */
export const loadSchedules = async () => {
  const isCurrent = generation.capture();

  try {
    /** @type {{ schedules: AdditionsSchedule[] }} */
    const { schedules } = await fetchWithSession('/v1/schedules');

    if (isCurrent()) {
      additionsSchedules.supported = true;
      additionsSchedules.items = Object.fromEntries(schedules.map((item) => [item.key, item]));
    }
  } catch (/** @type {any} */ ex) {
    if (isCurrent() && ex.cause?.status === 404) {
      additionsSchedules.supported = false;
    }
  }
};

/**
 * Move an entry back to the drafting stage, which the checks have marked ready for the service to
 * merge it, after it couldn’t be scheduled. It’s left ready if that fails too.
 * @param {UnpublishedEntry} entry Entry as it was in the drafting stage.
 * @param {WorkflowPullRequest} pullRequest Its pull request, marked ready.
 * @returns {Promise<void>}
 */
const restoreDraft = async (entry, pullRequest) => {
  const status = 'pending_publish';

  try {
    await updateWorkflowStatus(
      { ...entry, workflow: { ...entry.workflow, status, pullRequest } },
      'draft',
    );
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error(ex);
  }
};

/**
 * Schedule an unpublished entry to be published, or reschedule it, e.g. at another time or after
 * it has been saved again. It’s checked first as it would be right before publishing.
 * @param {UnpublishedEntry} entry Entry from the store.
 * @param {Entry | undefined} reviewed Version of the entry the user has reviewed, e.g. the original
 * entry of the draft being edited.
 * @param {Date} publishAt When to publish it.
 * @param {object} [options] Options.
 * @param {EntryDraft | null} [options.draft] Draft open in the editor, if any, to show what’s
 * missing in when the entry is incomplete.
 * @param {() => boolean} [options.isWanted] Function that tells, once the entry has been checked,
 * whether it’s still to be scheduled. Default: it always is.
 * @param {string} [options.replaces] Commit the schedule to replace is pinned to, to only move it
 * to the entry’s new commit. The service refuses if it has been canceled or changed meanwhile.
 * @returns {Promise<AdditionsSchedule>} Schedule.
 * @throws {Error} When the entry can’t be published, is no longer to be scheduled, or the service
 * refuses the schedule.
 */
export const scheduleEntry = async (
  entry,
  reviewed,
  publishAt,
  { draft = undefined, isWanted = () => true, replaces = undefined } = {},
) => {
  const { pullRequest, mergeMethod, action } = await prepareScheduledPublish(entry, reviewed, {
    draft,
  });

  if (!isWanted()) {
    throw new Error('The entry is no longer to be scheduled.');
  }

  const { number: pullRequestNumber } = pullRequest;
  const number = /** @type {number} */ (pullRequestNumber);
  const key = getScheduleKey(number);
  /** @type {AdditionsSchedule} */
  let schedule;

  try {
    ({ schedule } = await fetchWithSession('/v1/schedules', {
      method: 'PUT',
      body: {
        key,
        pull_request: number,
        branch: pullRequest.branch,
        head_sha: pullRequest.headSHA,
        base_branch: backend.current?.repository?.branch,
        action,
        merge_method: mergeMethod,
        title: pullRequest.title,
        publish_at: publishAt.toISOString(),
        ...(replaces ? { replaces } : {}),
      },
    }));
  } catch (ex) {
    if (entry.workflow.status === 'draft') {
      await restoreDraft(entry, pullRequest);
    }

    throw ex;
  }

  storeSchedule(key, schedule);

  return schedule;
};

/**
 * Cancel an entry’s schedule.
 * @param {UnpublishedEntry} entry Entry.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses.
 */
export const cancelSchedule = async (entry) => {
  const { number } = entry.workflow.pullRequest;

  if (number === undefined) {
    return;
  }

  const key = getScheduleKey(number);

  try {
    await fetchWithSession(`/v1/schedules?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
  } catch (/** @type {any} */ ex) {
    // Gone already, e.g. canceled in another tab
    if (ex.cause?.status !== 404) {
      throw ex;
    }
  }

  storeSchedule(key, null);
};

/**
 * Cancel an entry’s pending schedule once it’s no longer to be published, e.g. it has been moved
 * back to an earlier stage or discarded. A failure is ignored by default: the service won’t publish
 * an entry whose pull request has changed or been closed anyway.
 * @param {UnpublishedEntry} entry Entry.
 * @param {object} [options] Options.
 * @param {boolean} [options.required] Whether to throw when it can’t be canceled, for a change the
 * service can’t tell from the pull request, e.g. another stage. One being published right now can’t
 * be either: the service may put it off and try again later.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses, with the `required` option.
 */
export const cancelEntrySchedule = async (entry, { required = false } = {}) => {
  const status = getEntrySchedule(entry)?.status;

  if (status !== 'pending' && !(required && status === 'publishing')) {
    return;
  }

  try {
    await cancelSchedule(entry);
  } catch (ex) {
    if (required) {
      throw ex;
    }
  }
};

/**
 * Keep the schedules up to date for as long as the user is signed in. The socket itself is opened
 * with the locks.
 * @returns {() => void} Function to forget them once the user signs out.
 */
export const startSchedules = () => {
  onSocketMessage('schedule', ({ key, schedule }) => {
    storeSchedule(key, schedule);

    // The service has merged the pull request, which the board and the lists pick up from the
    // configured branch
    if (schedule?.status === 'published') {
      checkForWorkflowChanges({ maxAge: 0 });
    }
  });

  // Catch up with what happened while the socket was down
  onSocketMessage(
    'connected',
    () => {
      loadSchedules();
    },
    'schedules',
  );

  loadSchedules();

  return () => {
    generation.bump();
    Object.assign(additionsSchedules, { supported: false, items: {}, renewing: [] });
  };
};
