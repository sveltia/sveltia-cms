import {
  BATCH_SIZE,
  getBuildChanges,
  getWantedBuilds,
  isRebuildOnFutureDatesEnabled,
  recordChanges,
  toKnownBuilds,
} from '$lib/services/additions/builds';
import { canEdit } from '$lib/services/additions/roles';
import { fetchWithSession } from '$lib/services/additions/session-api';
import { allEntries } from '$lib/services/contents';
import { splitIntoChunks } from '$lib/services/utils/array';
import { createGeneration } from '$lib/services/utils/generation';

/**
 * Keeping Sveltia CMS Additions told of the future dates of the entries, for the
 * `rebuild_on_future_dates` backend option. See `builds.js`.
 */

/**
 * How long to wait after the entries change before telling the service, so a burst of changes,
 * e.g. the entries loading, is sent at once.
 */
export const SYNC_DELAY = 2000;

/**
 * Shortest and longest waits before trying again after the service couldn’t be told.
 */
export const RETRY_DELAY = 30 * 1000;

const MAX_RETRY_DELAY = 10 * 60 * 1000;
/**
 * Generation of the sync, bumped when it stops, so a request still in flight then is ignored.
 */
const generation = createGeneration();

/**
 * Send changes to the service a batch at a time, recording each batch once it’s taken.
 * @param {{ key: string, build_at: string | null }[]} changes Changes.
 * @param {Map<string, number>} known Rebuild times the service has, by entry key, to update.
 * @returns {Promise<void>}
 * @throws {Error} When the service refuses a batch.
 */
const sendChanges = async (changes, known) => {
  // eslint-disable-next-line no-restricted-syntax
  for (const batch of splitIntoChunks(changes, BATCH_SIZE)) {
    // eslint-disable-next-line no-await-in-loop
    await fetchWithSession('/v1/builds', { method: 'PATCH', body: { builds: batch } });
    recordChanges(known, batch);
  }
};

/**
 * Keep the service told of the future dates of the entries, for as long as an editor or an admin is
 * signed in with the option turned on.
 * @returns {() => void} Function to stop, once the user signs out.
 */
export const startBuilds = () => {
  if (!isRebuildOnFutureDatesEnabled() || !canEdit()) {
    return () => {};
  }

  const isCurrent = generation.capture();
  /**
   * Rebuild times the service has, by entry key, once loaded.
   * @type {Map<string, number> | undefined}
   */
  let known;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let syncing = false;
  let pending = false;
  let warned = false;
  /** Whether the service has said it has no deploy hook to call. */
  let noDeployHook = false;
  /** Whether the service doesn’t schedule rebuilds, being older. */
  let unsupported = false;
  /** Number of failures in a row, for the backoff. */
  let failures = 0;

  /**
   * Try again in a while, waiting longer after each failure in a row.
   */
  const retryLater = () => {
    failures += 1;
    clearTimeout(timer);
    // eslint-disable-next-line no-use-before-define
    timer = setTimeout(sync, Math.min(RETRY_DELAY * 2 ** (failures - 1), MAX_RETRY_DELAY));
  };

  /**
   * Loading in progress, which a sync started meanwhile waits for rather than load again.
   * @type {Promise<void> | undefined}
   */
  let loading;

  /**
   * Load the rebuilds the service has.
   * @returns {Promise<void>}
   */
  const fetchKnown = async () => {
    try {
      /** @type {{ builds: { key: string, build_at: string }[], deploy_hook?: boolean | null }} */
      const { builds, deploy_hook: hasDeployHook } = await fetchWithSession('/v1/builds');

      if (isCurrent()) {
        known = toKnownBuilds(builds);
        noDeployHook = hasDeployHook === false;
      }
    } catch (/** @type {any} */ ex) {
      // A service released before rebuilds could be scheduled
      unsupported = ex?.cause?.status === 404;
    }
  };

  /**
   * Load the rebuilds the service has, sharing a load in progress.
   * @returns {Promise<void>}
   */
  const load = () => {
    loading ??= fetchKnown().finally(() => {
      loading = undefined;
    });

    return loading;
  };

  /**
   * Tell the service what has changed since it was last told.
   * @returns {Promise<void>}
   */
  const sync = async () => {
    if (unsupported || !isCurrent()) {
      return;
    }

    if (!known) {
      await load();

      if (!known) {
        if (!unsupported && isCurrent()) {
          retryLater();
        }

        return;
      }
    }

    if (syncing) {
      pending = true;

      return;
    }

    const now = Date.now();
    const changes = getBuildChanges(known, getWantedBuilds(now), now);

    if (!changes.length) {
      return;
    }

    if (noDeployHook && !warned) {
      warned = true;
      // eslint-disable-next-line no-console
      console.warn(
        'The `rebuild_on_future_dates` option needs a deploy hook in the shared credentials of ' +
          'Sveltia CMS Additions. The site won’t be rebuilt until one is set.',
      );
    }

    syncing = true;

    try {
      await sendChanges(changes, known);
      failures = 0;
    } catch {
      if (isCurrent()) {
        retryLater();
      }
    } finally {
      syncing = false;
    }

    if (pending) {
      pending = false;
      await sync();
    }
  };

  /**
   * Tell the service after the entries have settled.
   */
  const scheduleSync = () => {
    clearTimeout(timer);
    timer = setTimeout(sync, SYNC_DELAY);
  };

  // Loaded first thing, then synced once the entries have settled
  sync();

  const stopEffect = $effect.root(() => {
    $effect(() => {
      // Only the list itself is tracked: the entries are read when the sync runs
      void allEntries.current;
      scheduleSync();
    });
  });

  return () => {
    generation.bump();
    clearTimeout(timer);
    stopEffect();
  };
};
