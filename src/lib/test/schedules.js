import { additionsSchedules, getScheduleKey } from '$lib/services/additions/schedules.svelte';

/**
 * Schedules of Sveltia CMS Additions for the tests, with the entry they’re for.
 */

/** Commit the schedule is pinned to. */
export const SHA = 'a'.repeat(40);
/** Key of the schedule of the pull request. */
export const KEY = 'pull/7@main';

/**
 * Create an unpublished entry.
 * @param {Record<string, any>} [pullRequest] Pull request properties to change.
 * @param {string} [status] Status.
 * @returns {any} Entry.
 */
export const createEntry = (pullRequest = {}, status = 'pending_publish') => ({
  id: 'e1',
  workflow: {
    status,
    collectionName: 'posts',
    pullRequest: {
      number: 7,
      branch: 'cms/posts/hello',
      title: 'Create Post “hello”',
      headSHA: SHA,
      files: [],
      ...pullRequest,
    },
  },
});

/**
 * Create a schedule as the service returns it.
 * @param {Record<string, any>} [overrides] Values to change.
 * @returns {any} Schedule.
 */
export const createSchedule = (overrides = {}) => ({
  key: KEY,
  pull_request: 7,
  branch: 'cms/posts/hello',
  head_sha: SHA,
  base_branch: 'main',
  merge_method: 'merge',
  publish_at: '2026-12-20T09:00:00.000Z',
  status: 'pending',
  error: null,
  merge_sha: null,
  user: { id: 'u1', name: 'Ada' },
  updated_at: '2026-12-17T00:00:00.000Z',
  ...overrides,
});

/**
 * Put a schedule for the pull request in the store, keyed for the current backend.
 * @param {Record<string, any>} [overrides] Values to change.
 */
export const storeSchedule = (overrides = {}) => {
  const key = getScheduleKey(7);

  additionsSchedules.items[key] = createSchedule({
    key,
    publish_at: '2099-01-01T00:00:00.000Z',
    ...overrides,
  });
};
