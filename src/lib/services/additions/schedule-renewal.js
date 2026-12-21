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
 * @import { UnpublishedEntry } from '$lib/types/private';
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
      current.head_sha !== entry.workflow.pullRequest.headSHA?.toLowerCase() &&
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
 * same time. The entry is checked again first, a few times while the Git service catches up with
 * the push; if it still can’t be published, the schedule is left as it was, which the service then
 * refuses, and the entry shows it’s out of date. The renewals of an entry saved several times in a
 * row run one after the other. An entry in the drafting stage isn’t renewed: one scheduled has been
 * marked ready, so it has been taken back on the Git service, which a renewal would undo.
 * @param {UnpublishedEntry} entry Entry as saved.
 * @returns {Promise<void>}
 */
export const renewEntrySchedule = async (entry) => {
  const schedule = getEntrySchedule(entry);

  if (schedule?.status !== 'pending' || entry.workflow.status === 'draft') {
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
