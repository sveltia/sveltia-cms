import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { changeSet } from '$lib/services/backends/branch-selection';
import { dataGeneration, repositoryHead } from '$lib/services/backends/git/shared/head';
import { forgetAllReviews } from '$lib/services/backends/git/shared/workflow-reads';
import { checkForRemoteChanges } from '$lib/services/backends/refresh';
import { cmsConfig } from '$lib/services/config';
import {
  allUnpublishedEntries,
  publishingBranches,
  unpublishedEntriesLoaded,
  unpublishedEntriesLoading,
  workflowEnabled,
} from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { mergeWorkflowAssets, removeWorkflowAssets } from '$lib/services/workflow/asset-list';
import { changeSetRequests, reviewedHead } from '$lib/services/workflow/change-set-state';
import { WORKFLOW_CHECK_INTERVAL } from '$lib/services/workflow/constants';
import { convertPullRequests } from '$lib/services/workflow/entries';
import {
  _resetWorkflowLoadState,
  checkForWorkflowChanges,
  loadUnpublishedEntries,
  reloadUnpublishedEntries,
} from '$lib/services/workflow/load';
import { openAuthoringInitialized } from '$lib/services/workflow/open-authoring';
import { startLoadingPullRequests } from '$lib/services/workflow/ready';
import { loadReviewStates } from '$lib/services/workflow/reviews/load';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/backends/git/shared/head', () => {
  const generationBox = { current: 0 };

  return {
    /**
     * Like the real one, compare the generation at creation with the current one.
     * @returns {() => boolean} Check.
     */
    createStaleCheck: () => {
      const generation = generationBox.current;

      return () => generation !== generationBox.current;
    },
    dataGeneration: generationBox,
    repositoryHead: { current: '' },
  };
});
vi.mock('$lib/services/backends/refresh', () => ({ checkForRemoteChanges: vi.fn() }));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/workflow/open-authoring', () => ({
  openAuthoringInitialized: { current: false },
  forkedRepository: { current: undefined },
}));
vi.mock('$lib/services/workflow/asset-list');

const { loadingState, loadedState, finishLoading } = vi.hoisted(() => {
  const loading = { current: false };
  const loaded = { current: false };

  return {
    loadingState: loading,
    loadedState: loaded,
    /**
     * Mark the entries as loaded, like `finishLoadingUnpublishedEntries()`.
     */
    finishLoading: () => {
      loading.current = false;
      loaded.current = true;
    },
  };
});

vi.mock('$lib/services/workflow', () => ({
  publishingBranches: { current: [] },
  allUnpublishedEntries: { current: [] },
  unpublishedEntriesLoading: loadingState,
  unpublishedEntriesLoaded: loadedState,
  workflowEnabled: { current: undefined },
  finishLoadingUnpublishedEntries: finishLoading,
}));
vi.mock('$lib/services/workflow/entries');
vi.mock('$lib/services/workflow/reviews/load', () => ({ loadReviewStates: vi.fn() }));
vi.mock('$lib/services/backends/git/shared/workflow-reads', () => ({ forgetAllReviews: vi.fn() }));

describe('workflow/load', () => {
  const fetchPullRequests = vi.fn();
  const setBranchHead = vi.fn();
  /** The loading state as of each pull request fetch. */
  const loadingStates = /** @type {boolean[]} */ ([]);

  beforeEach(() => {
    vi.clearAllMocks();
    loadingStates.length = 0;
    fetchPullRequests.mockImplementation(async () => {
      loadingStates.push(unpublishedEntriesLoading.current);

      return [];
    });

    /** @type {any} */ (workflowEnabled).current = true;
    /** @type {any} */ (backend).current = {
      workflow: { fetchPullRequests, fetchBranchHead: setBranchHead },
    };
    /** @type {any} */ (cmsConfig).current = { backend: { name: 'github' } };
    /** @type {any} */ (openAuthoringInitialized).current = false;
    allUnpublishedEntries.current = [];
    unpublishedEntriesLoading.current = false;
    unpublishedEntriesLoaded.current = false;
    publishingBranches.current = [];
    repositoryHead.current = 'head-1';
    dataGeneration.current = 0;
    _resetWorkflowLoadState();
  });

  test('does nothing when the feature is disabled', async () => {
    /** @type {any} */ (workflowEnabled).current = false;
    await loadUnpublishedEntries();

    expect(fetchPullRequests).not.toHaveBeenCalled();
    expect(unpublishedEntriesLoading.current).toBe(false);
    expect(unpublishedEntriesLoaded.current).toBe(false);
  });

  test('does nothing when the backend doesn’t implement the feature', async () => {
    /** @type {any} */ (backend).current = {};
    await loadUnpublishedEntries();

    expect(fetchPullRequests).not.toHaveBeenCalled();
    expect(unpublishedEntriesLoaded.current).toBe(false);
  });

  test('leaves out the assets of an asset pull request opened from a fork', async () => {
    const own = { branch: 'cms/=assets/aaaa1111' };
    const forked = { branch: 'cms/owner/repo/=assets/bbbb2222', fork: { owner: 'o', repo: 'r' } };
    const ownAsset = { path: 'a.png', workflow: { branch: own.branch } };
    const forkedAsset = { path: 'b.png', workflow: { branch: forked.branch } };
    const plainAsset = { path: 'c.png' };

    vi.mocked(convertPullRequests).mockResolvedValue({
      entries: [],
      assets: /** @type {any[]} */ ([ownAsset, forkedAsset, plainAsset]),
    });

    await loadUnpublishedEntries(Promise.resolve(/** @type {any} */ ([own, forked])));

    expect(mergeWorkflowAssets).toHaveBeenCalledWith([ownAsset, plainAsset]);
  });

  test('stores the converted entries', async () => {
    const pullRequests = [{ branch: 'cms/posts/hello' }];
    const entries = [{ id: 'x' }];

    fetchPullRequests.mockImplementation(async () => {
      loadingStates.push(unpublishedEntriesLoading.current);

      return pullRequests;
    });
    vi.mocked(convertPullRequests).mockResolvedValue(/** @type {any} */ ({ entries, assets: [] }));

    await loadUnpublishedEntries();

    expect(convertPullRequests).toHaveBeenCalledWith(pullRequests);
    expect(allUnpublishedEntries.current).toEqual(entries);
    // The loading state is on while fetching, and off once done
    expect(loadingStates).toEqual([true]);
    expect(unpublishedEntriesLoading.current).toBe(false);
    expect(unpublishedEntriesLoaded.current).toBe(true);
    expect(mergeWorkflowAssets).toHaveBeenCalledWith([]);
  });

  test('keeps the pull requests of the assets uploaded from the Asset Library', async () => {
    const request = { branch: 'cms/=assets/aaaa1111', files: [] };

    fetchPullRequests.mockResolvedValue([request]);
    vi.mocked(convertPullRequests).mockResolvedValue(
      /** @type {any} */ ({ entries: [], assets: [] }),
    );

    await loadUnpublishedEntries();

    expect(assetRequests.current).toEqual([request]);
    assetRequests.current = [];
  });

  test('merges the draft assets into the asset state', async () => {
    const assets = [{ path: 'static/img.png', sha: 'new' }];

    vi.mocked(convertPullRequests).mockResolvedValue(/** @type {any} */ ({ entries: [], assets }));

    await loadUnpublishedEntries();

    expect(mergeWorkflowAssets).toHaveBeenCalledWith(assets);
  });

  test('swallows an error and resets the loading state', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    fetchPullRequests.mockRejectedValue(new Error('API error'));

    await expect(loadUnpublishedEntries()).resolves.toBeUndefined();

    expect(allUnpublishedEntries.current).toEqual([]);
    expect(unpublishedEntriesLoading.current).toBe(false);
    // Marked as loaded even on failure, so a deep link isn’t stuck on the loading state forever
    expect(unpublishedEntriesLoaded.current).toBe(true);
    expect(consoleError).toHaveBeenCalled();

    consoleError.mockRestore();
  });

  describe('when the site data is discarded meanwhile', () => {
    beforeEach(() => {
      vi.mocked(convertPullRequests).mockImplementation(async () => {
        // Signed out while the pull requests were being converted
        dataGeneration.current += 1;

        return /** @type {any} */ ({ entries: [{ id: 'x' }], assets: [{ path: 'a.png' }] });
      });
    });

    test('doesn’t write the previous session’s entries back', async () => {
      await loadUnpublishedEntries();

      expect(allUnpublishedEntries.current).toEqual([]);
      expect(mergeWorkflowAssets).not.toHaveBeenCalled();
      expect(unpublishedEntriesLoaded.current).toBe(false);
      // The load isn’t recorded either, so the next session’s check doesn’t take it as fresh
      unpublishedEntriesLoaded.current = true;
      await checkForWorkflowChanges();
      expect(fetchPullRequests).toHaveBeenCalledTimes(2);
    });

    test('records a load that isn’t discarded', async () => {
      vi.mocked(convertPullRequests).mockResolvedValue(
        /** @type {any} */ ({ entries: [{ id: 'x' }], assets: [] }),
      );

      await loadUnpublishedEntries();
      await checkForWorkflowChanges();
      expect(fetchPullRequests).toHaveBeenCalledOnce();
    });

    test('doesn’t mark the entries as loaded after a failure either', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      fetchPullRequests.mockImplementation(async () => {
        await Promise.resolve();
        dataGeneration.current += 1;
        throw new Error('API error');
      });

      await loadUnpublishedEntries();

      expect(unpublishedEntriesLoaded.current).toBe(false);
      expect(consoleError).toHaveBeenCalled();

      consoleError.mockRestore();
    });
  });

  describe('reloadUnpublishedEntries()', () => {
    /**
     * Build an unpublished entry.
     * @param {string} slug Entry slug, which names the branch.
     * @param {object} [options] Options.
     * @param {string} [options.id] Entry ID.
     * @param {string} [options.title] Entry title.
     * @param {string} [options.headSHA] Head of the pull request.
     * @returns {any} Entry.
     */
    const createEntry = (slug, { id = `${slug}-id`, title = slug, headSHA = 'a' } = {}) => ({
      id,
      slug,
      locales: { _default: { content: { title } } },
      workflow: { pullRequest: { branch: `cms/posts/${slug}`, headSHA }, status: 'draft' },
    });

    /**
     * Have the next listing return the given entries and assets.
     * @param {any[]} entries Entries, which stand for their pull requests too.
     * @param {any[]} [assets] Assets.
     */
    const mockListing = (entries, assets = []) => {
      fetchPullRequests.mockResolvedValue(entries.map(({ workflow }) => workflow.pullRequest));
      vi.mocked(convertPullRequests).mockResolvedValue({ entries, assets });
    };

    test('forgets the reviews read before only when asked to', async () => {
      loadedState.current = true;
      mockListing([]);

      await reloadUnpublishedEntries({ fresh: true });
      expect(forgetAllReviews).not.toHaveBeenCalled();

      await reloadUnpublishedEntries({ fresh: true, rereadReviews: true });
      expect(forgetAllReviews).toHaveBeenCalledOnce();
    });

    const fetchBranchHead = vi.fn();

    beforeEach(() => {
      unpublishedEntriesLoaded.current = true;
      vi.mocked(checkForRemoteChanges).mockResolvedValue(undefined);
      fetchBranchHead.mockResolvedValue(undefined);
      /** @type {any} */ (backend).current = { workflow: { fetchPullRequests, fetchBranchHead } };
    });

    test('does nothing until the entries have been loaded once', async () => {
      unpublishedEntriesLoaded.current = false;

      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(fetchPullRequests).not.toHaveBeenCalled();
    });

    test('does nothing when the feature is not in use, or not ready', async () => {
      /** @type {any} */ (workflowEnabled).current = false;
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);

      /** @type {any} */ (workflowEnabled).current = true;
      /** @type {any} */ (backend).current = {};
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);

      /** @type {any} */ (backend).current = { workflow: { fetchPullRequests } };
      /** @type {any} */ (cmsConfig).current = {
        backend: { name: 'github', open_authoring: true },
      };
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);

      expect(fetchPullRequests).not.toHaveBeenCalled();
    });

    test('merges the pull requests into the store', async () => {
      const unchanged = createEntry('unchanged');
      const changed = createEntry('changed');
      const closed = createEntry('closed');
      const store = [unchanged, changed, closed];

      allUnpublishedEntries.current = store;
      mockListing([
        createEntry('opened', { id: 'opened-new-id' }),
        createEntry('unchanged', { id: 'unchanged-new-id' }),
        createEntry('changed', { id: 'changed-new-id', title: 'Changed', headSHA: 'b' }),
      ]);

      await expect(reloadUnpublishedEntries()).resolves.toBe(true);

      const [first, second, third] = allUnpublishedEntries.current;

      // An unchanged entry stays the same object, a changed one keeps its ID, a closed one goes,
      // and a new one comes last
      expect(first).toBe(unchanged);
      expect(second).toMatchObject({
        id: 'changed-id',
        locales: { _default: { content: { title: 'Changed' } } },
      });
      expect(third).toMatchObject({ id: 'opened-new-id' });
      expect(allUnpublishedEntries.current).toHaveLength(3);
    });

    test('leaves the store as it is when nothing has changed', async () => {
      const store = [createEntry('hello')];

      allUnpublishedEntries.current = store;
      mockListing([createEntry('hello', { id: 'another-id' })]);

      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(allUnpublishedEntries.current).toBe(store);
      expect(removeWorkflowAssets).not.toHaveBeenCalled();
      expect(mergeWorkflowAssets).not.toHaveBeenCalled();
      // Nothing has gone, so the branch isn’t checked either
      expect(checkForRemoteChanges).not.toHaveBeenCalled();
    });

    test('keeps the IDs of the new entries riding along in a pull request', async () => {
      /**
       * Build a new section riding along in the pull request of a post.
       * @param {string} id Entry ID, which is new each time the pull request is read.
       * @param {string} [slug] Slug.
       * @returns {any} Companion entry.
       */
      const createCompanion = (id, slug = 'guides') => ({
        collectionName: 'sections',
        entry: { id, slug, locales: { _default: { path: `content/sections/${slug}.md` } } },
      });

      /**
       * Build a post with the given sections riding along.
       * @param {string} id Entry ID.
       * @param {any[]} companions Companion entries.
       * @returns {any} Entry.
       */
      const createHost = (id, companions) => {
        const entry = createEntry('hello', { id });

        entry.workflow.companions = companions;

        return entry;
      };

      const store = [createHost('hello-id', [createCompanion('guides-id')])];

      allUnpublishedEntries.current = store;
      mockListing([createHost('another-id', [createCompanion('another-guides-id')])]);

      // Nothing has changed, although the section has been read with another ID
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(allUnpublishedEntries.current).toBe(store);

      // A section added since is new, while the one already there keeps its ID
      mockListing([
        createHost('another-id', [
          createCompanion('another-guides-id'),
          createCompanion('faq-id', 'faq'),
        ]),
      ]);

      await expect(reloadUnpublishedEntries()).resolves.toBe(true);
      expect(
        allUnpublishedEntries.current[0].workflow.companions?.map(({ entry }) => entry.id),
      ).toEqual(['guides-id', 'faq-id']);
    });

    test('keeps the ID of a new entry whose locales are read in another order', async () => {
      /**
       * Build a new section in English and Japanese riding along in the pull request of a post.
       * @param {string} id Entry ID, which is new each time the pull request is read.
       * @param {string[]} locales Locales, in the order of the entry’s files.
       * @returns {any} Entry.
       */
      const createHost = (id, locales) => {
        const entry = createEntry('hello', { id: `hello-${id}` });

        entry.workflow.companions = [
          {
            collectionName: 'sections',
            entry: {
              id,
              slug: 'guides',
              locales: Object.fromEntries(
                locales.map((locale) => [locale, { path: `content/${locale}/guides.md` }]),
              ),
            },
          },
        ];

        return entry;
      };

      allUnpublishedEntries.current = [createHost('guides-id', ['en', 'ja'])];
      mockListing([createHost('another-id', ['ja', 'en'])]);

      await reloadUnpublishedEntries();
      expect(
        allUnpublishedEntries.current[0].workflow.companions?.map(({ entry }) => entry.id),
      ).toEqual(['guides-id']);
    });

    test('replaces the assets of the branches that have changed or gone', async () => {
      allUnpublishedEntries.current = [
        createEntry('kept'),
        createEntry('changed'),
        createEntry('closed'),
      ];

      const changedAsset = { path: 'a.png', workflow: { branch: 'cms/posts/changed' } };
      const keptAsset = { path: 'b.png', workflow: { branch: 'cms/posts/kept' } };

      mockListing(
        [createEntry('kept'), createEntry('changed', { headSHA: 'b' })],
        [changedAsset, keptAsset],
      );

      await reloadUnpublishedEntries();

      expect(
        vi
          .mocked(removeWorkflowAssets)
          .mock.calls.map(([branch]) => branch)
          .sort(),
      ).toEqual(['cms/posts/changed', 'cms/posts/closed']);
      expect(mergeWorkflowAssets).toHaveBeenCalledWith([changedAsset]);
    });

    test('takes the asset pull requests as they come', async () => {
      const request = { branch: 'cms/=assets/aaaa1111', files: [] };
      const asset = { path: 'a.png', workflow: { branch: request.branch } };

      assetRequests.current = [];
      fetchPullRequests.mockResolvedValue([request]);
      vi.mocked(convertPullRequests).mockResolvedValue({
        entries: [],
        assets: [/** @type {any} */ (asset)],
      });

      await reloadUnpublishedEntries();

      expect(assetRequests.current).toEqual([request]);
      expect(mergeWorkflowAssets).toHaveBeenCalledWith([asset]);
    });

    test('fetches the published asset before dropping an asset pull request that has gone', async () => {
      assetRequests.current = /** @type {any} */ ([{ branch: 'cms/=assets/aaaa1111', files: [] }]);
      fetchPullRequests.mockResolvedValue([]);
      vi.mocked(convertPullRequests).mockResolvedValue({ entries: [], assets: [] });

      await reloadUnpublishedEntries();

      expect(checkForRemoteChanges).toHaveBeenCalled();
      expect(assetRequests.current).toEqual([]);
      expect(removeWorkflowAssets).toHaveBeenCalledWith('cms/=assets/aaaa1111');
    });

    test('fetches the published version before dropping a pull request that has gone', async () => {
      /** @type {string[]} */
      const calls = [];

      allUnpublishedEntries.current = [createEntry('merged')];
      mockListing([]);
      vi.mocked(checkForRemoteChanges).mockImplementation(async () => {
        calls.push('branch');

        return undefined;
      });
      vi.mocked(convertPullRequests).mockImplementation(async () => {
        calls.push('convert');

        return { entries: [], assets: [] };
      });

      await expect(reloadUnpublishedEntries()).resolves.toBe(true);
      // The entry is matched against the published one, so that has to be in first
      expect(calls).toEqual(['branch', 'convert']);
      // There’s no branch left to compare with the head in the store
      expect(fetchBranchHead).not.toHaveBeenCalled();
      expect(allUnpublishedEntries.current).toEqual([]);
    });

    test('drops a pull request that has gone even if the branch can’t be checked', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = new Error('offline');

      allUnpublishedEntries.current = [createEntry('closed')];
      mockListing([]);
      vi.mocked(checkForRemoteChanges).mockRejectedValue(error);

      await expect(reloadUnpublishedEntries()).resolves.toBe(true);
      expect(allUnpublishedEntries.current).toEqual([]);
      expect(consoleError).toHaveBeenCalledWith(
        'Failed to check the repository for changes.',
        error,
      );

      consoleError.mockRestore();
    });

    test('keeps an entry saved in this tab over an older snapshot of its pull request', async () => {
      const saved = createEntry('saved', { title: 'Saved here', headSHA: 'b' });
      const store = [saved];

      allUnpublishedEntries.current = store;
      // The Git service still reports the pull request as of the commit before the save, while the
      // branch already points at the one the save made
      mockListing([createEntry('saved', { headSHA: 'a' })]);
      fetchBranchHead.mockResolvedValue('b');

      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(fetchBranchHead).toHaveBeenCalledExactlyOnceWith('cms/posts/saved');
      expect(allUnpublishedEntries.current).toBe(store);
      expect(removeWorkflowAssets).not.toHaveBeenCalled();
    });

    test('keeps an asset pull request saved in this tab over an older listing', async () => {
      const branch = 'cms/=assets/aaaa1111';
      const saved = /** @type {any} */ ({ branch, headSHA: 'b', files: [] });
      const oldAsset = /** @type {any} */ ({ path: 'a.png', workflow: { branch } });

      assetRequests.current = [saved];
      fetchPullRequests.mockResolvedValue([{ ...saved, headSHA: 'a' }]);
      vi.mocked(convertPullRequests).mockResolvedValue({ entries: [], assets: [oldAsset] });
      fetchBranchHead.mockResolvedValue('b');
      await reloadUnpublishedEntries();

      expect(assetRequests.current).toEqual([saved]);
      expect(mergeWorkflowAssets).not.toHaveBeenCalledWith([oldAsset]);

      // One opened just now may not be listed yet
      assetRequests.current = [{ ...saved, createdDate: new Date() }];
      fetchPullRequests.mockResolvedValue([]);
      await reloadUnpublishedEntries();

      expect(assetRequests.current).toHaveLength(1);
      expect(removeWorkflowAssets).not.toHaveBeenCalled();

      // Someone else has committed to the branch
      fetchPullRequests.mockResolvedValue([{ ...saved, headSHA: 'c' }]);
      fetchBranchHead.mockResolvedValue('c');
      await reloadUnpublishedEntries();

      expect(assetRequests.current[0].headSHA).toBe('c');
      expect(mergeWorkflowAssets).toHaveBeenCalledWith([oldAsset]);
      assetRequests.current = [];
    });

    test('keeps an entry over a snapshot that names no head', async () => {
      const store = [createEntry('saved', { title: 'Saved here', headSHA: 'b' })];
      const listed = createEntry('saved');

      delete listed.workflow.pullRequest.headSHA;
      allUnpublishedEntries.current = store;
      mockListing([listed]);
      fetchBranchHead.mockResolvedValue('b');

      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(allUnpublishedEntries.current).toBe(store);
    });

    test('keeps an entry over a snapshot that yields none', async () => {
      const store = [createEntry('saved', { headSHA: 'b' })];

      allUnpublishedEntries.current = store;
      // The pull request is listed, but none of its files are yet
      fetchPullRequests.mockResolvedValue([{ branch: 'cms/posts/saved', headSHA: 'a' }]);
      vi.mocked(convertPullRequests).mockResolvedValue({ entries: [], assets: [] });
      fetchBranchHead.mockResolvedValue('b');

      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(allUnpublishedEntries.current).toBe(store);
      // The pull request is still open, so there’s no merge to look for either
      expect(checkForRemoteChanges).not.toHaveBeenCalled();
    });

    test('takes a commit pushed to the branch outside the CMS', async () => {
      allUnpublishedEntries.current = [createEntry('pushed', { headSHA: 'b' })];
      mockListing([createEntry('pushed', { title: 'Pushed', headSHA: 'c' })]);
      fetchBranchHead.mockResolvedValue('c');

      await expect(reloadUnpublishedEntries()).resolves.toBe(true);
      expect(allUnpublishedEntries.current).toMatchObject([
        {
          id: 'pushed-id',
          locales: { _default: { content: { title: 'Pushed' } } },
          workflow: { pullRequest: { headSHA: 'c' } },
        },
      ]);
    });

    test('takes the listing when the branch can’t be checked', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = new Error('offline');

      allUnpublishedEntries.current = [createEntry('hello', { headSHA: 'b' })];
      mockListing([createEntry('hello', { title: 'Listed', headSHA: 'a' })]);
      fetchBranchHead.mockRejectedValue(error);

      await expect(reloadUnpublishedEntries()).resolves.toBe(true);
      expect(allUnpublishedEntries.current).toMatchObject([
        { workflow: { pullRequest: { headSHA: 'a' } } },
      ]);
      expect(consoleError).toHaveBeenCalledWith(
        'Failed to check the workflow branch for changes.',
        error,
      );

      consoleError.mockRestore();
    });

    test('only checks a branch whose head differs from the one in the store', async () => {
      const relabelled = createEntry('relabelled');
      const unknown = createEntry('unknown');

      relabelled.workflow.status = 'pending_review';
      delete unknown.workflow.pullRequest.headSHA;
      allUnpublishedEntries.current = [createEntry('relabelled'), unknown];
      // A relabel made on the Git service leaves the head as it is, and an entry with no head on
      // record has nothing to compare
      mockListing([relabelled, createEntry('unknown', { headSHA: 'c' })]);

      await expect(reloadUnpublishedEntries()).resolves.toBe(true);
      expect(fetchBranchHead).not.toHaveBeenCalled();
      expect(allUnpublishedEntries.current).toMatchObject([
        { workflow: { status: 'pending_review' } },
        { workflow: { pullRequest: { headSHA: 'c' } } },
      ]);
    });

    test('keeps the changes made in this tab while the request was on its way', async () => {
      const saved = createEntry('saved', { title: 'Saved here', headSHA: 'b' });
      const created = createEntry('created');

      allUnpublishedEntries.current = [createEntry('saved'), createEntry('discarded')];
      fetchPullRequests.mockImplementation(async () => {
        // A save, a new draft and a discard land while the pull requests are being listed
        allUnpublishedEntries.current = [saved, created];

        return [];
      });
      vi.mocked(convertPullRequests).mockResolvedValue({
        entries: [createEntry('saved'), createEntry('discarded')],
        assets: [],
      });

      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(allUnpublishedEntries.current).toEqual([saved, created]);
    });

    test('leaves an entry being published to the publish', async () => {
      const publishing = createEntry('publishing');

      allUnpublishedEntries.current = [publishing];
      publishingBranches.current = ['cms/posts/publishing'];
      mockListing([]);

      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(allUnpublishedEntries.current).toEqual([publishing]);
    });

    test('drops the results once the site data has been discarded', async () => {
      const store = [createEntry('hello')];

      allUnpublishedEntries.current = store;

      // Signed out while the pull requests are being listed…
      fetchPullRequests.mockImplementationOnce(async () => {
        dataGeneration.current += 1;

        return [];
      });
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);

      // …while the branch is being checked…
      mockListing([]);
      vi.mocked(checkForRemoteChanges).mockImplementationOnce(async () => {
        dataGeneration.current += 1;

        return undefined;
      });
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);

      // …while the entries are being parsed…
      vi.mocked(convertPullRequests).mockImplementationOnce(async () => {
        dataGeneration.current += 1;

        return { entries: [], assets: [] };
      });
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);

      // …or while their branches are being checked
      mockListing([createEntry('hello', { headSHA: 'b' })]);
      fetchBranchHead.mockImplementationOnce(async () => {
        dataGeneration.current += 1;

        return 'b';
      });
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);

      expect(allUnpublishedEntries.current).toBe(store);
      expect(convertPullRequests).toHaveBeenCalledTimes(2);
    });

    test('shares a reload in flight, unless a fresh one is asked for', async () => {
      const { promise, resolve } = Promise.withResolvers();

      mockListing([]);
      fetchPullRequests.mockReturnValueOnce(promise);

      const first = reloadUnpublishedEntries();
      const second = reloadUnpublishedEntries();
      const fresh = reloadUnpublishedEntries({ fresh: true });

      expect(fetchPullRequests).toHaveBeenCalledOnce();
      resolve([]);
      await Promise.all([first, second, fresh]);
      // The fresh one waited for the first, then listed the pull requests again
      expect(fetchPullRequests).toHaveBeenCalledTimes(2);
    });

    test('reports a failure to the caller', async () => {
      const error = new Error('API error');

      fetchPullRequests.mockRejectedValueOnce(error);
      await expect(reloadUnpublishedEntries()).rejects.toBe(error);

      // The next reload starts afresh, and a fresh one doesn’t mind the failure of the one before
      mockListing([]);
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);

      const { promise, reject } = Promise.withResolvers();

      fetchPullRequests.mockReturnValueOnce(promise);

      const failing = reloadUnpublishedEntries();
      const fresh = reloadUnpublishedEntries({ fresh: true });

      reject(error);
      await expect(failing).rejects.toBe(error);
      await expect(fresh).resolves.toBe(false);
    });
  });

  describe('checkForWorkflowChanges()', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      unpublishedEntriesLoaded.current = true;
      fetchPullRequests.mockResolvedValue([]);
      vi.mocked(convertPullRequests).mockResolvedValue({ entries: [], assets: [] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test('reloads the entries once they’re older than the given time', async () => {
      await loadUnpublishedEntries();
      expect(fetchPullRequests).toHaveBeenCalledOnce();

      await checkForWorkflowChanges();
      expect(fetchPullRequests).toHaveBeenCalledOnce();

      vi.advanceTimersByTime(WORKFLOW_CHECK_INTERVAL);
      await checkForWorkflowChanges();
      expect(fetchPullRequests).toHaveBeenCalledTimes(2);

      // The reload counts as a load
      await checkForWorkflowChanges();
      expect(fetchPullRequests).toHaveBeenCalledTimes(2);

      vi.advanceTimersByTime(1000);
      await checkForWorkflowChanges({ maxAge: 1000 });
      expect(fetchPullRequests).toHaveBeenCalledTimes(3);
    });

    test('reloads the entries straight away once the branch has moved', async () => {
      await loadUnpublishedEntries();

      // What a pull request merged on the Git service does
      repositoryHead.current = 'head-2';
      await checkForWorkflowChanges();
      expect(fetchPullRequests).toHaveBeenCalledTimes(2);

      await checkForWorkflowChanges();
      expect(fetchPullRequests).toHaveBeenCalledTimes(2);
    });

    test('joins a reload in flight', async () => {
      await loadUnpublishedEntries();

      const { promise, resolve } = Promise.withResolvers();

      fetchPullRequests.mockReturnValueOnce(promise);

      const reload = reloadUnpublishedEntries();
      const check = checkForWorkflowChanges();

      resolve([]);
      await Promise.all([reload, check]);
      expect(fetchPullRequests).toHaveBeenCalledTimes(2);
    });

    test('tries again on the next check after a failed load', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      fetchPullRequests.mockRejectedValueOnce(new Error('API error'));
      await loadUnpublishedEntries();

      await checkForWorkflowChanges();
      expect(fetchPullRequests).toHaveBeenCalledTimes(2);

      consoleError.mockRestore();
    });
  });

  describe('with a request started by `startLoadingPullRequests()`', () => {
    test('loads the entries after the files with Open Authoring, if not started before', async () => {
      /** @type {any} */ (cmsConfig).current = {
        backend: { name: 'github', open_authoring: true },
      };
      vi.mocked(convertPullRequests).mockResolvedValue({ entries: [], assets: [] });

      // What the sign-in flow does: nothing could be started early…
      const early = startLoadingPullRequests();

      expect(early).toBeUndefined();

      // …so once the files are fetched and the set-up has completed, the loader requests them
      /** @type {any} */ (openAuthoringInitialized).current = true;
      await loadUnpublishedEntries(early);

      expect(fetchPullRequests).toHaveBeenCalledOnce();
      expect(unpublishedEntriesLoaded.current).toBe(true);
    });

    test('hands a request started earlier over to the loader', async () => {
      vi.mocked(convertPullRequests).mockResolvedValue({
        entries: /** @type {any} */ ([{ id: 'x' }]),
        assets: [],
      });

      const promise = startLoadingPullRequests();

      await loadUnpublishedEntries(promise);

      // Not requested a second time
      expect(fetchPullRequests).toHaveBeenCalledOnce();
      expect(allUnpublishedEntries.current).toEqual([{ id: 'x' }]);
      expect(unpublishedEntriesLoading.current).toBe(false);
      expect(unpublishedEntriesLoaded.current).toBe(true);
    });

    test('leaves a failure for the loader to report rather than rejecting on its own', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const unhandled = vi.fn();

      process.on('unhandledRejection', unhandled);
      fetchPullRequests.mockRejectedValue(new Error('API error'));

      const promise = startLoadingPullRequests();

      // Give a stray rejection a chance to surface before the loader picks the promise up
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
      await loadUnpublishedEntries(promise);
      process.off('unhandledRejection', unhandled);

      expect(unhandled).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalled();
      expect(unpublishedEntriesLoading.current).toBe(false);

      consoleError.mockRestore();
    });
  });

  describe('change sets', () => {
    const set = { branch: 'cms/=changes/a', headSHA: '1', status: 'draft', title: 'A', files: [] };
    const other = { branch: 'cms/posts/hello' };

    beforeEach(() => {
      vi.mocked(convertPullRequests).mockResolvedValue({ entries: [], assets: [] });
      vi.mocked(checkForRemoteChanges).mockResolvedValue(undefined);
      fetchPullRequests.mockResolvedValue([set, other]);
    });

    afterEach(() => {
      changeSetRequests.current = [];
      changeSet.current = undefined;
      reviewedHead.current = undefined;
    });

    test('keeps what is on record while the listing is behind', async () => {
      changeSet.current = { id: 'a', branch: set.branch };
      fetchPullRequests.mockResolvedValue([{ ...set, headSHA: '2' }]);
      await loadUnpublishedEntries();
      // What’s seen is what has been loaded, whatever is listed
      expect(reviewedHead.current).toBe('head-1');

      // The listed head is older, and the branch still points at the recorded one
      fetchPullRequests.mockResolvedValue([set]);
      setBranchHead.mockResolvedValue('2');
      await reloadUnpublishedEntries();
      expect(changeSetRequests.current[0].headSHA).toBe('2');

      // A request opened just now may not be listed yet
      changeSetRequests.current = [{ ...changeSetRequests.current[0], createdDate: new Date() }];
      fetchPullRequests.mockResolvedValue([]);
      await reloadUnpublishedEntries();
      expect(changeSetRequests.current).toHaveLength(1);
    });

    test('takes the listed head as seen without a loaded one', async () => {
      changeSet.current = { id: 'a', branch: set.branch };
      repositoryHead.current = '';
      await loadUnpublishedEntries();

      expect(reviewedHead.current).toBe('1');
    });

    test('forgets the commits to a set whose request is listed', async () => {
      const removeItem = vi.fn();

      vi.stubGlobal('localStorage', { removeItem });
      await loadUnpublishedEntries();
      vi.unstubAllGlobals();

      expect(removeItem.mock.calls).toEqual([[`sveltia-cms.change-set-commit:${set.branch}`]]);
    });

    test('keeps a change made while the list was being read', async () => {
      await loadUnpublishedEntries();
      fetchPullRequests.mockImplementation(async () => {
        changeSetRequests.current = [/** @type {any} */ ({ ...set, status: 'pending_review' })];

        return [set];
      });
      await reloadUnpublishedEntries();

      expect(changeSetRequests.current[0].status).toBe('pending_review');
      expect(setBranchHead).not.toHaveBeenCalled();
    });

    test('discards the change sets when signed out while loading', async () => {
      fetchPullRequests.mockImplementation(async () => {
        // Sign out once the request is on its way
        await Promise.resolve();
        dataGeneration.current = 1;

        return [set];
      });
      await loadUnpublishedEntries();

      expect(changeSetRequests.current).toEqual([]);
    });

    test('records the pull requests of the change sets', async () => {
      await loadUnpublishedEntries();

      expect(changeSetRequests.current).toEqual([set]);
      expect(convertPullRequests).toHaveBeenCalledWith([set, other]);
    });

    test('lists no entries of other pull requests while working on one', async () => {
      changeSet.current = { id: 'a', branch: set.branch };
      await loadUnpublishedEntries();

      expect(convertPullRequests).toHaveBeenCalledWith([]);
    });

    test('reports a change set that has changed on reload', async () => {
      await loadUnpublishedEntries();
      expect(await reloadUnpublishedEntries()).toBe(false);

      fetchPullRequests.mockResolvedValue([{ ...set, headSHA: '2' }, other]);
      setBranchHead.mockResolvedValue('2');
      expect(await reloadUnpublishedEntries()).toBe(true);
    });

    test('checks the repository when a change set has gone', async () => {
      await loadUnpublishedEntries();
      fetchPullRequests.mockResolvedValue([other]);

      expect(await reloadUnpublishedEntries()).toBe(true);
      expect(changeSetRequests.current).toEqual([]);
      expect(checkForRemoteChanges).toHaveBeenCalled();
    });
  });

  test('reads the reviews after loading and after every reload', async () => {
    await loadUnpublishedEntries();
    expect(loadReviewStates).toHaveBeenCalledTimes(1);

    expect(await reloadUnpublishedEntries()).toBe(false);
    expect(loadReviewStates).toHaveBeenCalledTimes(2);
  });

  test('doesn’t wait for the reviews', async () => {
    vi.mocked(loadReviewStates).mockReturnValue(new Promise(() => {}));

    await loadUnpublishedEntries();
    await expect(reloadUnpublishedEntries()).resolves.toBe(false);
  });

  test('doesn’t read the reviews when a reload fails', async () => {
    await loadUnpublishedEntries();
    vi.mocked(loadReviewStates).mockClear();
    fetchPullRequests.mockRejectedValueOnce(new Error('down'));

    await expect(reloadUnpublishedEntries()).rejects.toThrow('down');
    expect(loadReviewStates).not.toHaveBeenCalled();
  });
});
