import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * Progress of a save that takes long enough to be worth reporting: an entry with many new files.
 * @typedef {object} SaveProgress
 * @property {'preparing' | 'committing' | 'retrying'} phase What the save is doing. `preparing` is
 * reading and hashing the files to be saved; `committing` is sending them to the repository;
 * `retrying` is waiting to send a commit again after the service has failed it temporarily.
 * @property {number} done Number of files prepared, or commits made.
 * @property {number} total Number of files to prepare, or the estimated number of commits.
 * @property {string} [service] Name of the Git hosting service the commits go to, e.g. `GitHub`.
 * @property {boolean} approximate Whether `total` is an estimate: the size of each commit follows
 * the upload speed, so the number of commits is only known roughly.
 */

/**
 * A save with fewer files, or commits, than this isn’t worth reporting, as it ends in a moment.
 */
const MIN_REPORTED_TOTAL = 2;

/**
 * Progress of the save in flight. It’s `undefined` while nothing is worth reporting.
 * @type {{ current: SaveProgress | undefined }}
 */
export const saveProgress = createRawState();

/**
 * Report that the files of a save are being prepared.
 * @param {number} total Number of files to prepare.
 */
export const startPreparing = (total) => {
  saveProgress.current =
    total >= MIN_REPORTED_TOTAL
      ? { phase: 'preparing', done: 0, total, approximate: false }
      : undefined;
};

/**
 * Report that a file has been prepared. A file saved for several fields is only counted once, so
 * the count never goes past the total.
 */
export const advancePreparing = () => {
  const progress = saveProgress.current;

  if (progress?.phase === 'preparing') {
    saveProgress.current = { ...progress, done: Math.min(progress.done + 1, progress.total) };
  }
};

/**
 * Report the commits made so far, and how many there are likely to be in all.
 * @param {number} done Number of commits made.
 * @param {number} estimatedTotal Estimated number of commits in all. Raised to `done` if lower.
 * @param {string} [service] Name of the Git hosting service the commits go to, e.g. `GitHub`.
 */
export const reportCommits = (done, estimatedTotal, service) => {
  const total = Math.max(done, estimatedTotal);

  saveProgress.current =
    total >= MIN_REPORTED_TOTAL
      ? { phase: 'committing', done, total, service, approximate: true }
      : undefined;
};

/**
 * Report that a commit is to be sent again shortly, as the service has failed it temporarily, e.g.
 * with 429 Too Many Requests. It’s reported even for a save with a single commit, as the wait can
 * take several seconds. The commits made so far are kept.
 */
export const reportRetry = () => {
  const {
    done = 0,
    total = 1,
    service,
  } = saveProgress.current?.phase === 'preparing' ? {} : (saveProgress.current ?? {});

  saveProgress.current = { phase: 'retrying', done, total, service, approximate: true };
};

/**
 * Clear the progress, once the save has ended.
 */
export const clearSaveProgress = () => {
  saveProgress.current = undefined;
};
