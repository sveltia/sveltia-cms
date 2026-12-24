// The same environment as `schedule-renewal.test.js`: Svelte compiles the module they share
// differently for each, and the coverage of the two versions can’t be merged
// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  additionsSchedules,
  cancelEntrySchedule,
  cancelSchedule,
  canSchedule,
  getEntrySchedule,
  getMatchingSchedule,
  getScheduleBadge,
  getScheduleKey,
  getScheduleState,
  isSchedulePending,
  loadSchedules,
  scheduleEntry,
  startSchedules,
} from '$lib/services/additions/schedules.svelte';
import { fetchWithSession } from '$lib/services/additions/session-api';
import { onSocketMessage } from '$lib/services/additions/socket.svelte';
import { backend } from '$lib/services/backends';
import { user } from '$lib/services/user/account.svelte';
import {
  checkForWorkflowChanges,
  prepareScheduledPublish,
  updateWorkflowStatus,
} from '$lib/services/workflow/operations';
import { createEntry, createSchedule, KEY, SHA } from '$lib/test/schedules';

vi.mock('@sveltia/i18n', () => ({
  locale: { current: '' },
  _: vi.fn((key, options) => `${key}${options ? JSON.stringify(options.values) : ''}`),
}));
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
  /** @type {any} */ (backend).current = { repository: { branch: 'main' } };
  user.account = /** @type {any} */ ({ role: 'editor' });
  Object.assign(additionsSchedules, { supported: true, items: {}, renewing: [] });
});

describe('getScheduleKey', () => {
  test('keys a schedule by the pull request and the configured branch', () => {
    expect(getScheduleKey(7)).toBe(KEY);
  });

  test('copes without a backend', () => {
    /** @type {any} */ (backend).current = undefined;

    expect(getScheduleKey(7)).toBe('pull/7@');
  });
});

describe('getEntrySchedule', () => {
  test('finds the schedule of an entry’s pull request', () => {
    additionsSchedules.items[KEY] = createSchedule();

    expect(getEntrySchedule(createEntry())).toEqual(createSchedule());
    expect(getEntrySchedule(createEntry({ number: 8 }))).toBeUndefined();
  });

  test('has none for an entry without a pull request, or no entry', () => {
    expect(getEntrySchedule(createEntry({ number: undefined }))).toBeUndefined();
    expect(getEntrySchedule(undefined)).toBeUndefined();
  });
});

describe('getMatchingSchedule', () => {
  test('finds a schedule that does what the entry’s pull request does now', () => {
    const entry = createEntry();

    additionsSchedules.items[KEY] = createSchedule();
    expect(getMatchingSchedule(entry)).toEqual(createSchedule());

    entry.workflow.status = 'pending_deletion';
    expect(getMatchingSchedule(entry)).toBeUndefined();

    additionsSchedules.items[KEY] = createSchedule({ action: 'delete' });
    expect(getMatchingSchedule(entry)).toEqual(createSchedule({ action: 'delete' }));
  });

  test('has none for an entry without a schedule', () => {
    expect(getMatchingSchedule(createEntry())).toBeUndefined();
  });
});

describe('isSchedulePending', () => {
  test.each([
    ['pending', true],
    ['publishing', true],
    ['failed', false],
    ['held', false],
    ['published', false],
  ])('tells whether a %s schedule is waiting', (status, expected) => {
    additionsSchedules.items[KEY] = createSchedule(/** @type {any} */ ({ status }));
    expect(isSchedulePending(createEntry())).toBe(expected);
  });

  test('is false without a schedule', () => {
    expect(isSchedulePending(createEntry())).toBe(false);
  });
});

describe('getScheduleState', () => {
  test.each([
    [{}, {}, 'scheduled'],
    [{}, { headSHA: SHA.toUpperCase() }, 'scheduled'],
    [{}, { headSHA: undefined }, 'scheduled'],
    [{}, { headSHA: 'b'.repeat(40) }, 'outdated'],
    [{ status: 'published' }, {}, 'published'],
    [{ status: 'failed' }, {}, 'failed'],
    [{ status: 'held' }, {}, 'held'],
    [{ status: 'publishing' }, {}, 'scheduled'],
  ])('reads %o on a pull request %o as %s', (schedule, pullRequest, state) => {
    expect(getScheduleState(createEntry(pullRequest), createSchedule(schedule))).toBe(state);
  });
});

describe('getScheduleBadge', () => {
  test('shows the time of a pending schedule', () => {
    additionsSchedules.items[KEY] = createSchedule();

    expect(getScheduleBadge(createEntry())).toEqual({
      state: 'scheduled',
      deletion: false,
      tone: 'info',
      labelKey: 'additions.schedules.state.scheduled',
      title: expect.stringMatching(/^additions\.schedules\.scheduled_for\{"date":".+"\}$/),
    });
  });

  test.each([
    ['outdated', 'warning', { headSHA: 'b'.repeat(40) }, {}],
    ['failed', 'error', {}, { status: 'failed' }],
    ['held', 'error', {}, { status: 'held' }],
  ])('says what to do about one %s', (state, tone, pullRequest, schedule) => {
    additionsSchedules.items[KEY] = createSchedule(schedule);

    expect(getScheduleBadge(createEntry(pullRequest))).toEqual({
      state,
      deletion: false,
      tone,
      labelKey: `additions.schedules.state.${state}`,
      title: `additions.schedules.${state}_description`,
    });
  });

  test('shows a scheduled deletion on a pending deletion', () => {
    const entry = createEntry();

    entry.workflow.status = 'pending_deletion';
    additionsSchedules.items[KEY] = createSchedule({ action: 'delete' });

    expect(getScheduleBadge(entry)).toMatchObject({
      state: 'scheduled',
      deletion: true,
      labelKey: 'additions.schedules.state.deletion_scheduled',
    });

    additionsSchedules.items[KEY] = createSchedule({ action: 'delete', status: 'failed' });

    expect(getScheduleBadge(entry)).toMatchObject({
      state: 'failed',
      labelKey: 'additions.schedules.state.failed',
      title: 'additions.schedules.deletion_failed_description',
    });
  });

  test('shows nothing for a schedule that doesn’t match what the entry is now', () => {
    const entry = createEntry();

    // Left from before the entry became a pending deletion
    entry.workflow.status = 'pending_deletion';
    additionsSchedules.items[KEY] = createSchedule();

    expect(getScheduleBadge(entry)).toBeUndefined();

    // A deletion schedule on an entry that isn’t one
    additionsSchedules.items[KEY] = createSchedule({ action: 'delete' });

    expect(getScheduleBadge(createEntry())).toBeUndefined();
  });

  test('shows nothing without a schedule, or once published', () => {
    expect(getScheduleBadge(createEntry())).toBeUndefined();

    additionsSchedules.items[KEY] = createSchedule({ status: 'published' });

    expect(getScheduleBadge(createEntry())).toBeUndefined();
  });
});

describe('canSchedule', () => {
  test('needs the service to support it and a user who can publish', () => {
    expect(canSchedule()).toBe(true);

    user.account = /** @type {any} */ ({ role: 'viewer' });
    expect(canSchedule()).toBe(false);

    user.account = undefined;
    expect(canSchedule()).toBe(false);

    user.account = /** @type {any} */ ({ role: 'admin' });
    additionsSchedules.supported = false;
    expect(canSchedule()).toBe(false);
  });
});

describe('loadSchedules', () => {
  test('loads every schedule', async () => {
    additionsSchedules.supported = false;
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ schedules: [createSchedule()] });

    await loadSchedules();

    expect(fetchWithSession).toHaveBeenCalledWith('/v1/schedules');
    expect(additionsSchedules).toMatchObject({
      supported: true,
      items: { [KEY]: createSchedule() },
    });
  });

  test('takes a service without the endpoint as one that can’t schedule', async () => {
    vi.mocked(fetchWithSession).mockRejectedValueOnce(
      new Error('Not found', { cause: { status: 404 } }),
    );

    await loadSchedules();

    expect(additionsSchedules.supported).toBe(false);
  });

  test('keeps what it has when the service can’t be reached', async () => {
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(fetchWithSession).mockRejectedValueOnce(new Error('Offline'));

    await loadSchedules();

    expect(additionsSchedules.supported).toBe(true);
    expect(additionsSchedules.items[KEY]).toEqual(createSchedule());
  });

  test('drops what arrives after the user has signed out', async () => {
    const stop = startSchedules();

    vi.mocked(fetchWithSession).mockClear();

    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(fetchWithSession).mockReturnValueOnce(promise);

    const loading = loadSchedules();

    stop();
    resolve({ schedules: [createSchedule()] });
    await loading;

    expect(additionsSchedules).toEqual({ supported: false, items: {}, renewing: [] });
  });

  test('drops a refusal that arrives after the user has signed out', async () => {
    const stop = startSchedules();
    const { promise, reject } = Promise.withResolvers();

    vi.mocked(fetchWithSession).mockReturnValueOnce(promise);

    const loading = loadSchedules();

    stop();
    additionsSchedules.supported = true;
    reject(new Error('Not found', { cause: { status: 404 } }));
    await loading;

    expect(additionsSchedules.supported).toBe(true);
  });
});

describe('scheduleEntry', () => {
  test('checks the entry, then schedules its pull request', async () => {
    const entry = createEntry();
    const reviewed = createEntry();

    vi.mocked(prepareScheduledPublish).mockResolvedValueOnce({
      pullRequest: entry.workflow.pullRequest,
      mergeMethod: 'squash',
      action: 'publish',
    });
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ schedule: createSchedule() });

    const schedule = await scheduleEntry(entry, reviewed, new Date('2026-12-20T09:00:00Z'));

    expect(prepareScheduledPublish).toHaveBeenCalledWith(entry, reviewed, { draft: undefined });
    expect(fetchWithSession).toHaveBeenCalledWith('/v1/schedules', {
      method: 'PUT',
      body: {
        key: KEY,
        pull_request: 7,
        branch: 'cms/posts/hello',
        head_sha: SHA,
        base_branch: 'main',
        action: 'publish',
        merge_method: 'squash',
        title: 'Create Post “hello”',
        publish_at: '2026-12-20T09:00:00.000Z',
      },
    });
    expect(schedule).toEqual(createSchedule());
    expect(additionsSchedules.items[KEY]).toEqual(createSchedule());
  });

  test('sends nothing when the checks refuse the entry', async () => {
    vi.mocked(prepareScheduledPublish).mockRejectedValueOnce(new Error('Refused'));

    await expect(scheduleEntry(createEntry(), createEntry(), new Date())).rejects.toThrow(
      'Refused',
    );
    expect(fetchWithSession).not.toHaveBeenCalled();
  });

  test('moves a draft back when the service refuses the schedule', async () => {
    const entry = createEntry();
    const pullRequest = { ...entry.workflow.pullRequest, status: 'pending_publish' };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    entry.workflow.status = 'draft';
    vi.mocked(prepareScheduledPublish).mockResolvedValue({
      pullRequest,
      mergeMethod: 'merge',
      action: 'publish',
    });
    vi.mocked(fetchWithSession).mockRejectedValue(new Error('Refused'));

    await expect(scheduleEntry(entry, entry, new Date())).rejects.toThrow('Refused');
    expect(updateWorkflowStatus).toHaveBeenCalledExactlyOnceWith(
      { ...entry, workflow: { ...entry.workflow, status: 'pending_publish', pullRequest } },
      'draft',
    );

    // The refusal is what’s reported, even if the entry can’t be moved back
    vi.mocked(updateWorkflowStatus).mockRejectedValueOnce(new Error('Offline'));
    await expect(scheduleEntry(entry, entry, new Date())).rejects.toThrow('Refused');
    expect(consoleError).toHaveBeenCalledOnce();

    // One that was ready already stays there
    vi.mocked(updateWorkflowStatus).mockClear();
    await expect(scheduleEntry(createEntry(), entry, new Date())).rejects.toThrow('Refused');
    expect(updateWorkflowStatus).not.toHaveBeenCalled();

    consoleError.mockRestore();
    vi.mocked(prepareScheduledPublish).mockReset();
    vi.mocked(fetchWithSession).mockReset();
  });

  test('sends no base branch without a backend', async () => {
    const entry = createEntry();

    /** @type {any} */ (backend).current = undefined;
    vi.mocked(prepareScheduledPublish).mockResolvedValueOnce({
      pullRequest: entry.workflow.pullRequest,
      mergeMethod: 'merge',
    });
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ schedule: createSchedule() });

    await scheduleEntry(entry, entry, new Date());

    expect(vi.mocked(fetchWithSession).mock.calls[0][1]?.body?.base_branch).toBeUndefined();
  });
});

describe('cancelSchedule', () => {
  test('cancels the schedule', async () => {
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(fetchWithSession).mockResolvedValueOnce({ deleted: true });

    await cancelSchedule(createEntry());

    expect(fetchWithSession).toHaveBeenCalledWith('/v1/schedules?key=pull%2F7%40main', {
      method: 'DELETE',
    });
    expect(additionsSchedules.items).toEqual({});
  });

  test('takes a schedule gone already as canceled', async () => {
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(fetchWithSession).mockRejectedValueOnce(
      new Error('Not found', { cause: { status: 404 } }),
    );

    await cancelSchedule(createEntry());

    expect(additionsSchedules.items).toEqual({});
  });

  test('keeps the schedule when the service refuses', async () => {
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(fetchWithSession).mockRejectedValueOnce(
      new Error('Publishing', { cause: { status: 409 } }),
    );

    await expect(cancelSchedule(createEntry())).rejects.toThrow('Publishing');
    expect(additionsSchedules.items[KEY]).toEqual(createSchedule());
  });

  test('does nothing for an entry without a pull request', async () => {
    await cancelSchedule(createEntry({ number: undefined }));

    expect(fetchWithSession).not.toHaveBeenCalled();
  });
});

describe('cancelEntrySchedule', () => {
  test('cancels a pending schedule, ignoring a failure', async () => {
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(fetchWithSession).mockRejectedValueOnce(new Error('Offline'));

    await cancelEntrySchedule(createEntry());

    expect(fetchWithSession).toHaveBeenCalledOnce();
  });

  test('reports a failure when asked to', async () => {
    additionsSchedules.items[KEY] = createSchedule();
    vi.mocked(fetchWithSession).mockRejectedValueOnce(new Error('Offline'));

    await expect(cancelEntrySchedule(createEntry(), { required: true })).rejects.toThrow('Offline');
    expect(additionsSchedules.items[KEY]).toEqual(createSchedule());
  });

  test('reports one being published when asked to, as the service refuses', async () => {
    additionsSchedules.items[KEY] = createSchedule({ status: 'publishing' });

    await cancelEntrySchedule(createEntry());
    expect(fetchWithSession).not.toHaveBeenCalled();

    vi.mocked(fetchWithSession).mockRejectedValueOnce(
      new Error('Refused', { cause: { status: 409 } }),
    );
    await expect(cancelEntrySchedule(createEntry(), { required: true })).rejects.toThrow('Refused');
    expect(additionsSchedules.items[KEY].status).toBe('publishing');
  });

  test('leaves a schedule that isn’t pending, or none', async () => {
    await cancelEntrySchedule(createEntry());

    additionsSchedules.items[KEY] = createSchedule({ status: 'failed' });
    await cancelEntrySchedule(createEntry());

    expect(fetchWithSession).not.toHaveBeenCalled();
  });
});

describe('startSchedules', () => {
  test('loads the schedules, keeps them up to date, and forgets them on sign-out', async () => {
    vi.mocked(fetchWithSession).mockResolvedValue({ schedules: [] });

    const stop = startSchedules();

    expect(fetchWithSession).toHaveBeenCalledWith('/v1/schedules');

    const handlers = Object.fromEntries(
      vi.mocked(onSocketMessage).mock.calls.map(([type, handler]) => [type, handler]),
    );

    handlers.schedule({ key: KEY, schedule: createSchedule() });
    expect(additionsSchedules.items[KEY]).toEqual(createSchedule());
    expect(checkForWorkflowChanges).not.toHaveBeenCalled();

    // Published by the service, which the board picks up from the configured branch
    handlers.schedule({ key: KEY, schedule: createSchedule({ status: 'published' }) });
    expect(checkForWorkflowChanges).toHaveBeenCalledWith({ maxAge: 0 });

    handlers.schedule({ key: KEY, schedule: null });
    expect(additionsSchedules.items).toEqual({});

    // Catches up once the socket is back
    vi.mocked(fetchWithSession).mockClear();
    handlers.connected(undefined);
    expect(fetchWithSession).toHaveBeenCalledWith('/v1/schedules');
    expect(vi.mocked(onSocketMessage).mock.calls.find(([type]) => type === 'connected')?.[2]).toBe(
      'schedules',
    );

    await vi.waitFor(() => expect(additionsSchedules.supported).toBe(true));
    stop();
    expect(additionsSchedules).toEqual({ supported: false, items: {}, renewing: [] });
  });
});
