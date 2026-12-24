// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { renewEntrySchedule } from '$lib/services/additions/schedule-renewal';
import { additionsSchedules, getScheduleState } from '$lib/services/additions/schedules.svelte';
import { fetchWithSession } from '$lib/services/additions/session-api';
import { backend } from '$lib/services/backends';
import { prepareScheduledPublish } from '$lib/services/workflow/operations';
import { createEntry, createSchedule, KEY, SHA } from '$lib/test/schedules';

vi.mock('$lib/services/additions/session-api', () => ({ fetchWithSession: vi.fn() }));
vi.mock('$lib/services/additions/socket.svelte', () => ({ onSocketMessage: vi.fn() }));
vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));
vi.mock('$lib/services/workflow/operations', () => ({
  checkForWorkflowChanges: vi.fn(),
  prepareScheduledPublish: vi.fn(),
  updateWorkflowStatus: vi.fn(),
}));

beforeEach(() => {
  // Before the time of the schedule, as a time in the past is moved to now
  vi.setSystemTime(new Date('2026-12-18T00:00:00.000Z'));
  /** @type {any} */ (backend).current = { repository: { branch: 'main' } };
  Object.assign(additionsSchedules, { supported: true, items: {}, renewing: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('renewEntrySchedule', () => {
  test('moves the schedule to the last commit of an entry saved twice in a row', async () => {
    const [first, second] = ['b', 'c'].map((char) => createEntry({ headSHA: char.repeat(40) }));

    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(prepareScheduledPublish).mockImplementation(async ({ workflow }) => ({
      pullRequest: workflow.pullRequest,
      mergeMethod: 'merge',
      action: 'publish',
    }));

    /** @type {(() => void) | undefined} */
    let answerFirst;

    vi.mocked(fetchWithSession).mockImplementation(async (_path, options) => {
      if (!answerFirst) {
        await new Promise((resolve) => {
          /**
           *
           */
          answerFirst = /** @type {() => void} */ (resolve);
        });
      }

      return { schedule: createSchedule({ head_sha: options?.body?.head_sha }) };
    });

    // The second save comes while the service is still handling the renewal of the first
    const firstRenewal = renewEntrySchedule(first);

    await vi.waitFor(() => expect(answerFirst).toBeDefined());

    const secondRenewal = renewEntrySchedule(second);

    answerFirst?.();
    await Promise.all([firstRenewal, secondRenewal]);

    expect(vi.mocked(fetchWithSession).mock.calls.map(([, options]) => options?.body)).toEqual([
      expect.objectContaining({ head_sha: 'b'.repeat(40), replaces: SHA }),
      expect.objectContaining({ head_sha: 'c'.repeat(40), replaces: 'b'.repeat(40) }),
    ]);
    expect(additionsSchedules.items[KEY].head_sha).toBe('c'.repeat(40));
    expect(additionsSchedules.renewing).toEqual([]);

    vi.mocked(prepareScheduledPublish).mockReset();
    vi.mocked(fetchWithSession).mockReset();
  });

  test('pins a pending schedule to the entry’s new commit, at the same time', async () => {
    const entry = createEntry({ headSHA: 'b'.repeat(40) });

    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(prepareScheduledPublish).mockResolvedValueOnce({
      pullRequest: entry.workflow.pullRequest,
      mergeMethod: 'merge',
    });
    vi.mocked(fetchWithSession).mockResolvedValueOnce({
      schedule: createSchedule({ head_sha: 'b'.repeat(40) }),
    });

    await renewEntrySchedule(entry);

    expect(prepareScheduledPublish).toHaveBeenCalledWith(entry, entry, { draft: undefined });
    expect(vi.mocked(fetchWithSession).mock.calls[0][1]?.body).toMatchObject({
      head_sha: 'b'.repeat(40),
      publish_at: '2026-12-20T09:00:00.000Z',
    });
  });

  test('keeps a schedule whose time has passed for now, and shows it as scheduled meanwhile', async () => {
    const entry = createEntry({ headSHA: 'b'.repeat(40) });
    /** @type {string[]} */
    const states = [];

    vi.useFakeTimers({ now: new Date('2026-12-20T09:05:00.000Z') });
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(prepareScheduledPublish).mockImplementationOnce(async () => {
      states.push(getScheduleState(entry, createSchedule()));

      return { pullRequest: entry.workflow.pullRequest, mergeMethod: 'merge' };
    });
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ schedule: createSchedule() });

    try {
      await renewEntrySchedule(entry);
    } finally {
      vi.useRealTimers();
    }

    expect(vi.mocked(fetchWithSession).mock.calls[0][1]?.body?.publish_at).toBe(
      '2026-12-20T09:05:00.000Z',
    );
    expect(states).toEqual(['scheduled']);
    expect(additionsSchedules.renewing).toEqual([]);
  });

  test.each([
    ['canceled', undefined],
    ['moved to another time', { publish_at: '2026-12-21T09:00:00.000Z' }],
    ['scheduled anew', { head_sha: 'b'.repeat(40) }],
    ['published', { status: 'published' }],
  ])('leaves a schedule %s while the entry is checked', async (_label, changes) => {
    const entry = createEntry({ headSHA: 'b'.repeat(40) });

    vi.useFakeTimers();
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(prepareScheduledPublish).mockImplementationOnce(async () => {
      if (changes) {
        additionsSchedules.items[KEY] = createSchedule(changes);
      } else {
        delete additionsSchedules.items[KEY];
      }

      return { pullRequest: entry.workflow.pullRequest, mergeMethod: 'merge', action: 'publish' };
    });

    try {
      const renewing = renewEntrySchedule(entry);

      await vi.runAllTimersAsync();
      await renewing;
    } finally {
      vi.useRealTimers();
    }

    expect(prepareScheduledPublish).toHaveBeenCalledOnce();
    expect(fetchWithSession).not.toHaveBeenCalled();
  });

  test('keeps a schedule shown as scheduled while another renewal of it runs', async () => {
    const entry = createEntry({ headSHA: 'b'.repeat(40) });

    additionsSchedules.items[KEY] = createSchedule();
    additionsSchedules.renewing = [KEY];
    vi.mocked(prepareScheduledPublish).mockResolvedValueOnce({
      pullRequest: entry.workflow.pullRequest,
      mergeMethod: 'merge',
    });
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ schedule: createSchedule() });

    await renewEntrySchedule(entry);

    expect(additionsSchedules.renewing).toEqual([KEY]);
  });

  test('asks before the tab is closed until the schedule has been moved', async () => {
    /**
     * Check whether closing the tab is asked about first.
     * @returns {boolean} Result.
     */
    const isAsked = () => {
      const event = new Event('beforeunload', { cancelable: true });

      window.dispatchEvent(event);

      return event.defaultPrevented;
    };

    const entry = createEntry({ headSHA: 'b'.repeat(40) });

    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(prepareScheduledPublish).mockResolvedValueOnce({
      pullRequest: entry.workflow.pullRequest,
      mergeMethod: 'merge',
      action: 'publish',
    });
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ schedule: createSchedule() });
    expect(isAsked()).toBe(false);

    const renewing = renewEntrySchedule(entry);

    expect(isAsked()).toBe(true);
    await renewing;
    expect(isAsked()).toBe(false);
  });

  test('drops the renewal of a later save when the schedule is canceled meanwhile', async () => {
    const [first, second] = ['b', 'c'].map((char) => createEntry({ headSHA: char.repeat(40) }));

    additionsSchedules.items[KEY] = createSchedule();

    const renewals = [renewEntrySchedule(first), renewEntrySchedule(second)];

    delete additionsSchedules.items[KEY];
    await Promise.all(renewals);

    expect(prepareScheduledPublish).not.toHaveBeenCalled();
    expect(additionsSchedules.renewing).toEqual([]);
  });

  test('tries again while the Git service catches up with the push', async () => {
    const entry = createEntry({ headSHA: 'b'.repeat(40) });

    vi.useFakeTimers();
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(prepareScheduledPublish)
      .mockRejectedValueOnce(new Error('Refused'))
      .mockResolvedValueOnce({ pullRequest: entry.workflow.pullRequest, mergeMethod: 'merge' });
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ schedule: createSchedule() });

    try {
      const renewing = renewEntrySchedule(entry);

      await vi.runAllTimersAsync();
      await renewing;
    } finally {
      vi.useRealTimers();
    }

    expect(prepareScheduledPublish).toHaveBeenCalledTimes(2);
    expect(fetchWithSession).toHaveBeenCalledOnce();
  });

  test('leaves the schedule as it was when the entry can’t be checked', async () => {
    vi.useFakeTimers();
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(prepareScheduledPublish).mockRejectedValue(new Error('Refused'));

    try {
      const renewing = renewEntrySchedule(createEntry({ headSHA: 'b'.repeat(40) }));

      await vi.runAllTimersAsync();
      await renewing;
    } finally {
      vi.useRealTimers();
    }

    expect(prepareScheduledPublish).toHaveBeenCalledTimes(3);
    vi.mocked(prepareScheduledPublish).mockReset();
    expect(additionsSchedules.items[KEY]).toEqual(createSchedule());
  });

  test.each([
    ['no schedule', undefined, {}],
    ['a schedule that isn’t pending', { status: 'failed' }, { headSHA: 'b'.repeat(40) }],
    ['the same commit', {}, { headSHA: SHA.toUpperCase() }],
  ])('does nothing with %s', async (_label, schedule, pullRequest) => {
    if (schedule) {
      additionsSchedules.items[KEY] = createSchedule(schedule);
    }

    await renewEntrySchedule(createEntry(pullRequest));

    expect(prepareScheduledPublish).not.toHaveBeenCalled();
  });

  test('leaves the schedule of an entry turned back into a draft', async () => {
    const entry = createEntry({ headSHA: 'b'.repeat(40) });

    entry.workflow.status = 'draft';
    additionsSchedules.items[KEY] = createSchedule();

    await renewEntrySchedule(entry);

    expect(prepareScheduledPublish).not.toHaveBeenCalled();
    expect(getScheduleState(entry, additionsSchedules.items[KEY])).toBe('outdated');
  });

  test('handles a pull request without a head', async () => {
    const entry = createEntry({ headSHA: undefined });

    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(prepareScheduledPublish).mockResolvedValueOnce({
      pullRequest: entry.workflow.pullRequest,
      mergeMethod: 'merge',
    });
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ schedule: createSchedule() });

    await renewEntrySchedule(entry);

    expect(prepareScheduledPublish).toHaveBeenCalledOnce();
  });
});
