import { fromJS } from 'immutable';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { eventHookRegistry } from '$lib/services/api/registries';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import {
  buildEntryUpdateChanges,
  createSyntheticDraft,
} from '$lib/services/contents/entry/changes';
import { refreshPermalinks } from '$lib/services/contents/entry/permalink';
import { recheckPullRequest, runPrePublishHook } from '$lib/services/workflow/publish-update';
import { reviewPullRequest } from '$lib/services/workflow/status';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));
vi.mock('$lib/services/contents/entry/assets', () => ({ getAssociatedAssets: vi.fn(() => []) }));
vi.mock('$lib/services/user/account.svelte', () => ({
  user: { account: { login: 'user', name: 'User' } },
}));
vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  isCollectionIndexFile: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/draft/save/file-changes', () => ({ resolveCacheDB: vi.fn() }));
vi.mock('$lib/services/contents/entry/changes', () => ({
  createSyntheticDraft: vi.fn(() => ({})),
  buildEntryUpdateChanges: vi.fn(async ({ entry }) =>
    Object.values(entry.locales).map(({ path }) => ({ action: 'update', path })),
  ),
}));
vi.mock('$lib/services/contents/entry/permalink', () => ({
  refreshPermalinks: vi.fn(({ entry }) => entry),
}));
vi.mock('$lib/services/workflow/status', () => ({ reviewPullRequest: vi.fn() }));

const collection = /** @type {any} */ ({ name: 'posts', _i18n: { defaultLocale: 'en' } });

/**
 * Create an entry with a file for each locale.
 * @returns {any} Entry.
 */
const createEntry = () => ({
  id: 'a',
  slug: 'hello',
  locales: {
    en: {
      path: 'en/hello.md',
      // A placeholder for the list the items make up, which unflattening fills in place
      content: { title: 'Hello', tags: [], 'tags.0': 'a', date: new Date(0) },
    },
    ja: { path: 'ja/hello.md', content: { title: 'こんにちは' } },
  },
});

/**
 * Register a `prePublish` hook.
 * @param {(args: any) => any} handler Handler.
 */
const registerHook = (handler) => {
  eventHookRegistry.add(/** @type {any} */ ({ name: 'prePublish', handler }));
};

beforeEach(() => {
  eventHookRegistry.clear();
});

afterEach(() => {
  eventHookRegistry.clear();
  vi.useRealTimers();
});

describe('runPrePublishHook()', () => {
  test('does nothing without a hook', async () => {
    await expect(runPrePublishHook({ entry: createEntry(), collection })).resolves.toBeUndefined();
    expect(buildEntryUpdateChanges).not.toHaveBeenCalled();
  });

  test.each([
    ['nothing', () => undefined],
    ['the same entry', (/** @type {any} */ { entry }) => entry],
    ['the same data', (/** @type {any} */ { entry }) => entry.get('data')],
  ])('finds no update when a hook returns %s', async (_name, handler) => {
    const entry = createEntry();
    const original = structuredClone(entry);

    registerHook(handler);

    await expect(runPrePublishHook({ entry, collection })).resolves.toBeUndefined();
    expect(entry).toEqual(original);
    expect(buildEntryUpdateChanges).not.toHaveBeenCalled();
  });

  test('gives the changes on a copy, only for the files changed', async () => {
    const entry = createEntry();
    const original = structuredClone(entry);
    const collectionFile = /** @type {any} */ ({ name: 'file', _i18n: { defaultLocale: 'en' } });

    registerHook(({ entry: map }) => map.setIn(['data', 'title'], 'Published'));

    const update = await runPrePublishHook({ entry, collection, collectionFile });

    expect(entry).toEqual(original);
    expect(update).toMatchObject({
      originalEntry: entry,
      collection,
      collectionFile,
      changes: [{ action: 'update', path: 'en/hello.md' }],
    });
    expect(update?.updatedEntry.locales.en.content.title).toBe('Published');
    expect(isCollectionIndexFile).toHaveBeenCalledWith(collection, entry);
    expect(createSyntheticDraft).toHaveBeenCalledWith({
      collection,
      collectionFile,
      isIndexFile: false,
    });
  });

  test('finds a change to another locale', async () => {
    registerHook(({ entry: map }) =>
      fromJS({
        data: map.get('data'),
        i18n: { ja: { data: { title: '公開' } } },
      }),
    );

    const update = await runPrePublishHook({ entry: createEntry(), collection });

    expect(update?.changes.map(({ path }) => path)).toEqual(['ja/hello.md']);
  });

  test('brings the stored permalink up to date', async () => {
    const entry = createEntry();

    // The permalinks of both locales are made from the title of the default locale
    vi.mocked(refreshPermalinks).mockImplementationOnce(({ entry: hooked }) => ({
      ...hooked,
      locales: Object.fromEntries(
        Object.entries(hooked.locales).map(([locale, { content, ...rest }]) => [
          locale,
          { ...rest, content: { ...content, url: `/${hooked.locales.en.content?.title}` } },
        ]),
      ),
    }));
    registerHook(({ entry: map }) => map.setIn(['data', 'title'], 'published'));

    const update = await runPrePublishHook({ entry, collection });

    expect(update?.updatedEntry.locales.ja.content.url).toBe('/published');
    expect(update?.changes.map(({ path }) => path)).toEqual(['en/hello.md', 'ja/hello.md']);
  });

  test('lets a hook stop the publish, leaving the entry as it was', async () => {
    const entry = createEntry();
    const original = structuredClone(entry);

    registerHook(({ entry: map }) => map.setIn(['data', 'title'], 'Published'));
    registerHook(() => {
      throw new Error('stop');
    });

    await expect(runPrePublishHook({ entry, collection })).rejects.toThrow('stop');
    expect(entry).toEqual(original);
  });
});

describe('recheckPullRequest()', () => {
  const pullRequest = /** @type {any} */ ({ number: 1, headSHA: 'new' });

  test('reads the pull request again while the earlier head is reported', async () => {
    vi.useFakeTimers();

    const verify = vi.fn();

    const fetchMergeState = vi
      .fn()
      .mockResolvedValueOnce({ headSHA: 'old' })
      .mockResolvedValue({ headSHA: 'new' });

    const promise = recheckPullRequest({
      workflow: /** @type {any} */ ({ fetchMergeState }),
      pullRequest,
      status: 'pending_publish',
      previousHeadSHA: 'old',
      verify,
    });

    await vi.runAllTimersAsync();

    await expect(promise).resolves.toEqual({ headSHA: 'new' });
    expect(fetchMergeState).toHaveBeenCalledTimes(2);
    expect(verify).toHaveBeenCalledExactlyOnceWith({ headSHA: 'new' });
    expect(reviewPullRequest).toHaveBeenCalledExactlyOnceWith(
      pullRequest,
      true,
      expect.any(Function),
      undefined,
      // The merge follows
      { skipReviewReload: true },
    );
  });

  test('doesn’t approve a pull request that fails the check', async () => {
    await expect(
      recheckPullRequest({
        workflow: /** @type {any} */ ({
          fetchMergeState: vi.fn().mockResolvedValue({ headSHA: 'other' }),
        }),
        pullRequest,
        status: 'pending_publish',
        previousHeadSHA: 'old',
        verify: vi.fn().mockRejectedValue(new Error('Refused')),
      }),
    ).rejects.toThrow('Refused');
    expect(reviewPullRequest).not.toHaveBeenCalled();
  });
});
