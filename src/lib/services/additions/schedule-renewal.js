import { sleep } from '@sveltia/utils/misc';

import { parsePublishTime } from '$lib/services/additions/schedule-time';
import {
  additionsSchedules,
  getEntrySchedule,
  scheduleEntry,
} from '$lib/services/additions/schedules.svelte';

/**
 * Moving the schedule of an entry to its new commit once the entry has been saved again, as Sveltia
 * CMS Additions only publishes the commit the schedule is pinned to. See `schedules.svelte.js`.
 * @import { CommitResults, UnpublishedEntry } from '$lib/types/private';
 */

/**
 * How long to wait before each attempt to renew a schedule after a save.
 */
const RENEWAL_DELAYS = [0, 2000, 5000];
/**
 * Last save of each scheduled entry being renewed, by schedule key, with its renewal, which the one
 * of a later save waits for.
 * @type {Map<string, { entry: UnpublishedEntry, renewal: Promise<void> }>}
 */
const renewals = new Map();
/**
 * Latest commits this browser has made on each workflow branch in a row, each on top of the one
 * before it, starting with the commit the first one was made on. Commit SHAs are lower-cased. It’s
 * only kept in memory, so a schedule isn’t moved past commits made before the page was loaded.
 * @type {Map<string, string[]>}
 */
const ownCommits = new Map();

/**
 * Remember a commit this browser has made on a workflow branch. A commit made on top of anything
 * but the last one remembered, e.g. someone else’s, starts over.
 * @param {string} branch Workflow branch name.
 * @param {Pick<CommitResults, 'sha' | 'parentSha'>} commit Commit. One whose parent the backend
 * doesn’t tell is ignored, so no schedule moves past it.
 */
export const recordScheduleCommit = (branch, { sha, parentSha }) => {
  if (!parentSha) {
    return;
  }

  const parent = parentSha.toLowerCase();
  const commits = ownCommits.get(branch);

  ownCommits.set(branch, [...(commits?.at(-1) === parent ? commits : [parent]), sha.toLowerCase()]);
};

/**
 * Check whether every commit made on an entry’s branch after the given one, up to the entry’s head,
 * was made by this browser. Nobody has seen what someone else has committed, so a schedule mustn’t
 * be moved to include it.
 * @param {UnpublishedEntry} entry Entry as saved.
 * @param {string} scheduledSHA Commit the schedule is pinned to.
 * @returns {boolean} Result.
 */
const hasOnlyOwnCommitsSince = (entry, scheduledSHA) => {
  const { branch, headSHA = '' } = entry.workflow.pullRequest;
  const commits = ownCommits.get(branch) ?? [];
  const index = commits.indexOf(scheduledSHA.toLowerCase());

  return index !== -1 && commits.indexOf(headSHA.toLowerCase()) > index;
};

/**
 * Try to move a schedule to an entry’s new commit. See {@link renewEntrySchedule}.
 * @param {UnpublishedEntry} entry Entry as saved.
 * @param {string} key Schedule key.
 * @returns {Promise<void>}
 */
const renewSchedule = async (entry, key) => {
  // Read now, as an earlier renewal may have moved it
  const { publish_at: publishAt, head_sha: headSHA } = getEntrySchedule(entry) ?? {};

  /**
   * Check whether the schedule is still the one to renew, rather than canceled or changed since,
   * which a renewal would undo, and the entry hasn’t been saved again.
   * @returns {boolean} Result.
   */
  const isWanted = () => {
    const current = getEntrySchedule(entry);

    return (
      current?.status === 'pending' &&
      current.publish_at === publishAt &&
      current.head_sha === headSHA &&
      hasOnlyOwnCommitsSince(entry, current.head_sha) &&
      renewals.get(key)?.entry === entry
    );
  };

  // The Git service may take a moment to catch up with the push, so the checks are tried again
  // eslint-disable-next-line no-restricted-syntax
  for (const delay of RENEWAL_DELAYS) {
    if (delay) {
      // eslint-disable-next-line no-await-in-loop
      await sleep(delay);
    }

    if (!isWanted()) {
      return;
    }

    const time = parsePublishTime({ publish_at: /** @type {string} */ (publishAt) }).getTime();

    try {
      // Kept at its time, unless that has passed while the service is still trying, which it
      // refuses to schedule for
      // eslint-disable-next-line no-await-in-loop
      await scheduleEntry(entry, entry, new Date(Math.max(time, Date.now())), {
        isWanted,
        replaces: headSHA,
      });

      // Nothing before the commit now scheduled is needed anymore
      const { branch, headSHA: newHeadSHA = '' } = entry.workflow.pullRequest;
      const commits = /** @type {string[]} */ (ownCommits.get(branch));

      ownCommits.set(branch, commits.slice(commits.indexOf(newHeadSHA.toLowerCase())));

      return;
    } catch {
      //
    }
  }
};

/**
 * Ask before the tab is closed while a schedule is being moved to an entry’s new commit, which
 * would leave it on the old one, so the entry wouldn’t be published.
 * @param {BeforeUnloadEvent} event `beforeunload` event.
 */
const onBeforeUnload = (event) => {
  event.preventDefault();
};

/**
 * Pin an entry’s pending schedule to its new commit once the entry has been saved again, at the
 * same time. That’s only done if every commit since the scheduled one was made by this browser (see
 * {@link recordScheduleCommit}); otherwise the schedule is left as it was, for the user to schedule
 * the entry again after seeing what it holds. The entry is checked again first, a few times while
 * the Git service catches up with the push; if it still can’t be published, the schedule is left as
 * it was, which the service then refuses, and the entry shows it’s out of date. The renewals of an
 * entry saved several times in a row run one after the other. An entry in the drafting stage isn’t
 * renewed: one scheduled has been marked ready, so it has been taken back on the Git service, which
 * a renewal would undo.
 * @param {UnpublishedEntry} entry Entry as saved.
 * @returns {Promise<void>}
 */
export const renewEntrySchedule = async (entry) => {
  const schedule = getEntrySchedule(entry);

  if (!schedule) {
    ownCommits.delete(entry.workflow.pullRequest.branch);

    return;
  }

  if (
    schedule.status !== 'pending' ||
    entry.workflow.status === 'draft' ||
    !hasOnlyOwnCommitsSince(entry, schedule.head_sha)
  ) {
    return;
  }

  const { key } = schedule;
  const previous = renewals.get(key)?.renewal ?? Promise.resolve();
  const renewal = previous.then(() => renewSchedule(entry, key));

  renewals.set(key, { entry, renewal });
  additionsSchedules.renewing = [...additionsSchedules.renewing, key];
  window.addEventListener('beforeunload', onBeforeUnload);

  await renewal;

  // Only this renewal’s, as another may have started meanwhile
  const renewing = [...additionsSchedules.renewing];

  renewing.splice(renewing.indexOf(key), 1);
  additionsSchedules.renewing = renewing;

  if (renewals.get(key)?.entry === entry) {
    renewals.delete(key);
  }

  if (!renewals.size) {
    window.removeEventListener('beforeunload', onBeforeUnload);
  }
};
