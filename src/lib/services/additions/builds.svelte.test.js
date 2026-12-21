// @vitest-environment happy-dom
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getBuildChanges, getWantedBuilds } from '$lib/services/additions/builds';
import { RETRY_DELAY, startBuilds, SYNC_DELAY } from '$lib/services/additions/builds.svelte';
import { fetchWithSession } from '$lib/services/additions/session-api';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { user } from '$lib/services/user/account.svelte';

vi.mock('$lib/services/additions/builds', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getWantedBuilds: vi.fn(),
  getBuildChanges: vi.fn(() => []),
}));
vi.mock('$lib/services/additions/session-api', () => ({ fetchWithSession: vi.fn() }));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));

const KEY = 'posts/a@main';
const AT = '2026-12-25T09:00:00.000Z';
/** @type {(() => void) | undefined} */
let stop;

/**
 * Let the loads and the sync delay pass.
 * @returns {Promise<void>}
 */
const settle = async () => {
  await vi.advanceTimersByTimeAsync(SYNC_DELAY + 10);
};

beforeEach(() => {
  vi.useFakeTimers();
  cmsConfig.current = /** @type {any} */ ({ backend: { rebuild_on_future_dates: true } });
  user.account = /** @type {any} */ ({ role: 'editor' });
  vi.mocked(getWantedBuilds).mockReturnValue({ builds: new Map(), keys: new Set() });
  vi.mocked(fetchWithSession).mockImplementation(async (path, options) =>
    options?.method === 'PATCH' ? { updated: 1 } : { builds: [{ key: KEY, build_at: AT }] },
  );
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
});

describe('startBuilds', () => {
  test.each([
    [
      'the option is off',
      () => {
        cmsConfig.current = undefined;
      },
    ],
    [
      'the user is a viewer',
      () => {
        user.account = /** @type {any} */ ({ role: 'viewer' });
      },
    ],
    [
      'nobody is signed in',
      () => {
        user.account = undefined;
      },
    ],
  ])('does nothing when %s', async (_label, change) => {
    change();
    stop = startBuilds();
    await settle();

    expect(fetchWithSession).not.toHaveBeenCalled();
  });

  test('loads what the service has, then sends what has changed', async () => {
    const changes = [
      { key: 'posts/b@main', build_at: AT },
      { key: KEY, build_at: null },
    ];

    /** @type {Map<string, number>[]} */
    const seen = [];

    vi.mocked(getBuildChanges).mockImplementation((known) => {
      seen.push(new Map(known));

      return seen.length === 1 ? changes : [];
    });
    stop = startBuilds();
    await settle();

    expect(fetchWithSession).toHaveBeenCalledWith('/v1/builds');
    expect(seen[0]).toEqual(new Map([[KEY, Date.parse(AT)]]));
    expect(fetchWithSession).toHaveBeenCalledWith('/v1/builds', {
      method: 'PATCH',
      body: { builds: changes },
    });

    // What the service has taken is remembered for the next sync
    allEntries.current = [];
    flushSync();
    await settle();

    expect(seen.at(-1)).toEqual(new Map([['posts/b@main', Date.parse(AT)]]));
    vi.mocked(getBuildChanges).mockImplementation(() => []);
  });

  test('sends a large number of changes in batches', async () => {
    const changes = Array.from({ length: 501 }, (_, index) => ({
      key: `posts/${index}@main`,
      build_at: AT,
    }));

    vi.mocked(getBuildChanges).mockReturnValueOnce(changes);
    stop = startBuilds();
    await settle();

    const patches = vi
      .mocked(fetchWithSession)
      .mock.calls.filter(([, options]) => options?.method === 'PATCH');

    expect(patches.map(([, options]) => options?.body?.builds.length)).toEqual([500, 1]);
  });

  test('syncs again after the entries change, waiting for them to settle', async () => {
    stop = startBuilds();
    await settle();
    vi.mocked(getBuildChanges).mockClear();

    allEntries.current = [];
    flushSync();
    allEntries.current = [];
    flushSync();
    await settle();

    expect(getBuildChanges).toHaveBeenCalledOnce();
  });

  test('syncs once more when the entries change during a sync', async () => {
    /**
     * Function that lets the pending request finish.
     * @type {(value: any) => void}
     */
    let release = () => {};

    vi.mocked(getBuildChanges).mockReturnValueOnce([{ key: KEY, build_at: null }]);
    vi.mocked(fetchWithSession).mockImplementation(async (path, options) => {
      if (options?.method === 'PATCH') {
        await new Promise((resolve) => {
          release = resolve;
        });

        return { updated: 1 };
      }

      return { builds: [] };
    });

    stop = startBuilds();
    await settle();
    vi.mocked(getBuildChanges).mockClear();

    // A change arrives while the first sync waits for the service
    allEntries.current = [];
    flushSync();
    await settle();
    expect(getBuildChanges).not.toHaveBeenCalled();

    release(undefined);
    await vi.advanceTimersByTimeAsync(0);

    expect(getBuildChanges).toHaveBeenCalledOnce();
  });

  test('warns once without a deploy hook', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.mocked(getBuildChanges).mockReturnValue([{ key: KEY, build_at: null }]);
    vi.mocked(fetchWithSession).mockImplementation(async (path, options) => {
      if (options?.method === 'PATCH') {
        throw new Error('Offline');
      }

      return { builds: [], deploy_hook: false };
    });

    stop = startBuilds();
    await settle();
    allEntries.current = [];
    flushSync();
    await settle();

    expect(
      vi.mocked(fetchWithSession).mock.calls.filter(([, options]) => options?.method === 'PATCH'),
    ).toHaveLength(2);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    vi.mocked(getBuildChanges).mockReturnValue([]);
  });

  test('stops for good when the service doesn’t schedule rebuilds', async () => {
    vi.mocked(fetchWithSession).mockRejectedValue(
      new Error('Not found', { cause: { status: 404 } }),
    );
    stop = startBuilds();
    await settle();
    allEntries.current = [];
    flushSync();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY * 4);

    expect(fetchWithSession).toHaveBeenCalledOnce();
    expect(getBuildChanges).not.toHaveBeenCalled();
  });

  test('loads again later when the service can’t be reached, once at a time', async () => {
    vi.mocked(fetchWithSession).mockRejectedValueOnce(new Error('Offline'));
    stop = startBuilds();
    // A sync started while the first load is on its way waits for it
    allEntries.current = [];
    flushSync();
    await settle();

    expect(fetchWithSession).toHaveBeenCalledOnce();
    expect(getBuildChanges).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(RETRY_DELAY);

    expect(fetchWithSession).toHaveBeenCalledTimes(2);
    expect(getBuildChanges).toHaveBeenCalled();
  });

  test('sends the changes again later when the service refuses them, waiting longer each time', async () => {
    vi.mocked(getBuildChanges).mockReturnValue([{ key: KEY, build_at: null }]);
    vi.mocked(fetchWithSession).mockImplementation(async (path, options) => {
      if (options?.method === 'PATCH') {
        throw new Error('Unavailable');
      }

      return { builds: [] };
    });

    /**
     * Count the changes sent so far.
     * @returns {number} Count.
     */
    const countPatches = () =>
      vi.mocked(fetchWithSession).mock.calls.filter(([, options]) => options?.method === 'PATCH')
        .length;

    stop = startBuilds();
    await settle();
    expect(countPatches()).toBe(1);

    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    expect(countPatches()).toBe(2);

    // Twice as long the second time
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    expect(countPatches()).toBe(2);
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    expect(countPatches()).toBe(3);

    vi.mocked(getBuildChanges).mockReturnValue([]);
  });

  test('syncs nothing once stopped, even with a load on its way', async () => {
    /**
     * Function that answers the pending request.
     * @type {(value: any) => void}
     */
    let resolve = () => {};

    vi.mocked(fetchWithSession).mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    stop = startBuilds();
    stop();
    resolve({ builds: [] });
    await settle();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);

    expect(getBuildChanges).not.toHaveBeenCalled();
  });

  test('doesn’t try again after a failure once stopped', async () => {
    /**
     * Function that fails the pending request.
     * @type {(error: any) => void}
     */
    let reject = () => {};

    vi.mocked(fetchWithSession).mockReturnValueOnce(
      new Promise((_r, r) => {
        reject = r;
      }),
    );
    stop = startBuilds();
    stop();
    reject(new Error('Offline'));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY * 2);

    expect(fetchWithSession).toHaveBeenCalledOnce();
  });

  test('doesn’t send changes again once stopped', async () => {
    /**
     * Function that fails the pending request.
     * @type {(error: any) => void}
     */
    let reject = () => {};

    vi.mocked(getBuildChanges).mockReturnValueOnce([{ key: KEY, build_at: null }]);
    vi.mocked(fetchWithSession).mockImplementation(async (path, options) =>
      options?.method === 'PATCH'
        ? new Promise((_r, r) => {
            reject = r;
          })
        : { builds: [] },
    );
    stop = startBuilds();
    await settle();
    stop();
    reject(new Error('Offline'));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY * 2);

    expect(
      vi.mocked(fetchWithSession).mock.calls.filter(([, options]) => options?.method === 'PATCH'),
    ).toHaveLength(1);
  });
});
