import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';

import { callEventHooks } from '$lib/services/api/events';
import { assetMetadataFiles, getAssetMetadata } from '$lib/services/assets/metadata';
import { allAssets, focusedAsset, selectedAssets } from '$lib/services/assets/state';
import { backend } from '$lib/services/backends';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { refreshProductionSHA } from '$lib/services/deployments/resolve';
import { allUnpublishedEntries, publishingBranches } from '$lib/services/workflow';
import { trackDeployingEntry } from '$lib/services/workflow/deploy';
import { checkReviewedHead, verifyMergeState } from '$lib/services/workflow/merge-checks';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { publishReviewedEntry, publishWorkflowEntry } from '$lib/services/workflow/publish';
import { upsertUnpublishedEntry } from '$lib/services/workflow/unpublished-store';
import { createCompanion, createEntry, workflowService } from '$lib/test/workflow';

const { additions } = vi.hoisted(() => ({
  additions: { cancelEntrySchedule: vi.fn(), renewEntrySchedule: vi.fn() },
}));

vi.mock('$lib/services/app/additions', () => ({ getAdditions: vi.fn(() => additions) }));
vi.mock('$lib/services/api/events');
vi.mock('$lib/services/assets/info', () => ({ getAssetBlob: vi.fn() }));
vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/backends/process', () => ({
  createFileList: vi.fn(() => ({ entryFiles: [], assetFiles: [] })),
}));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(() => ({ name: 'posts', _type: 'entry' })),
}));
vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFile: vi.fn() }));
vi.mock('$lib/services/contents/entry/relations/cascade/delete', () => {
  /** @type {import('vitest').Mock<(args: any) => any>} */
  const planMock = vi.fn(() => ({ targets: [], blockers: [] }));

  /**
   * Mirror the real wrapper so that the tests can drive it through `planCascadeDelete()`.
   * @param {any} args Arguments.
   * @param {string} message Error message.
   * @returns {any[]} Targets.
   * @throws {Error} When the plan has blockers.
   */
  const planCascadeDeleteOrThrow = (args, message) => {
    const { targets, blockers } = planMock(args);

    if (blockers.length) {
      throw new Error(message, { cause: blockers });
    }

    return targets;
  };

  return {
    planCascadeDelete: planMock,
    planCascadeDeleteOrThrow,
  };
});
vi.mock('$lib/services/backends/commit-prompt', () => ({
  promptCommitMessage: vi.fn(async (_changes, options) => options),
}));
vi.mock('$lib/services/backends/git/shared/commits');
vi.mock('$lib/services/backends/save');
vi.mock('$lib/services/contents/draft/save/file-changes', () => ({ resolveCacheDB: vi.fn() }));
vi.mock('$lib/services/deployments/resolve');
vi.mock('$lib/services/workflow/deploy');
vi.mock('$lib/services/workflow/merge-checks', () => ({
  checkReviewedHead: vi.fn(),
  verifyMergeState: vi.fn(),
}));
vi.mock('$lib/services/workflow/assets', async (importOriginal) => ({
  ...(await importOriginal()),
  getUsedAssetPaths: vi.fn(() => new Set()),
}));

describe('workflow/publish', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => options);
    allUnpublishedEntries.current = [];
    publishingBranches.current = [];
    allEntries.current = [];
    forkedRepository.current = undefined;

    /** @type {any} */ (backend).current = { workflow: workflowService };
  });

  afterEach(() => {
    cmsConfig.current = undefined;
  });

  describe('publishReviewedEntry', () => {
    test('publishes the entry once it’s checked to be the reviewed version', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');
      const reviewed = createEntry('cms/posts/hello', 'pending_publish');

      entry.workflow.pullRequest.headSHA = 'abc';
      reviewed.workflow.pullRequest.headSHA = 'abc';
      upsertUnpublishedEntry(entry);

      await publishReviewedEntry(entry, reviewed);

      expect(checkReviewedHead).toHaveBeenCalledWith(entry, 'abc');
      expect(workflowService.publish).toHaveBeenCalledWith(
        expect.objectContaining({ branch: 'cms/posts/hello', headSHA: 'abc' }),
      );
    });

    test('publishes nothing when the entry isn’t the reviewed version', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');
      const reviewed = createEntry('cms/posts/hello', 'pending_publish');
      const error = new Error('publish_refused');

      entry.workflow.pullRequest.headSHA = 'new';
      reviewed.workflow.pullRequest.headSHA = 'reviewed';
      upsertUnpublishedEntry(entry);
      vi.mocked(checkReviewedHead).mockImplementationOnce(() => {
        throw error;
      });

      await expect(publishReviewedEntry(entry, reviewed)).rejects.toBe(error);
      expect(checkReviewedHead).toHaveBeenCalledWith(entry, 'reviewed');
      expect(workflowService.publish).not.toHaveBeenCalled();
    });

    test('checks against no head when the reviewed version has no pull request', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');
      const { workflow: _workflow, ...published } = createEntry('cms/posts/hello');

      upsertUnpublishedEntry(entry);

      await publishReviewedEntry(entry, published);
      await publishReviewedEntry(entry, undefined);

      expect(vi.mocked(checkReviewedHead).mock.calls).toEqual([
        [entry, undefined],
        [entry, undefined],
      ]);
    });
  });

  describe('publishWorkflowEntry', () => {
    test('merges the pull request and moves the entry to the published list', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      upsertUnpublishedEntry(entry);

      allEntries.current = [
        /** @type {any} */ ({
          id: 'old',
          slug: 'hello',
          subPath: 'hello',
          locales: { _default: { slug: 'hello', path: 'content/posts/hello.md', content: {} } },
        }),
        /** @type {any} */ ({
          id: 'other',
          slug: 'other',
          subPath: 'other',
          locales: { _default: { slug: 'other', path: 'content/posts/other.md', content: {} } },
        }),
      ];

      await publishWorkflowEntry(entry);

      expect(workflowService.publish).toHaveBeenCalledWith(entry.workflow.pullRequest);
      // A publish scheduled for later has nothing left to do
      expect(additions.cancelEntrySchedule).toHaveBeenCalledExactlyOnceWith(entry);
      expect(allUnpublishedEntries.current).toEqual([]);

      // The hooks bracket the merge
      expect(vi.mocked(callEventHooks).mock.calls.map(([{ type }]) => type)).toEqual([
        'prePublish',
        'postPublish',
      ]);

      const published = allEntries.current;

      // The stale published version is replaced, and the unrelated entry is kept
      expect(published.map((/** @type {any} */ e) => e.id)).toEqual(['other', entry.id]);
      expect(/** @type {any} */ (published.at(-1)).workflow).toBeUndefined();

      // The entry is listed as on its way to the site, once the branch head has been refreshed
      expect(refreshProductionSHA).toHaveBeenCalledBefore(vi.mocked(trackDeployingEntry));
      expect(trackDeployingEntry).toHaveBeenCalledWith(entry);
    });

    test('publishes the new entries riding along in the pull request with the entry', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');
      const guides = createCompanion('guides');

      entry.workflow.companions = [guides];
      upsertUnpublishedEntry(entry);

      allEntries.current = [
        /** @type {any} */ ({
          id: 'other',
          slug: 'other',
          subPath: 'other',
          locales: { _default: { slug: 'other', path: 'content/sections/other.md', content: {} } },
        }),
      ];

      await publishWorkflowEntry(entry);

      expect(allEntries.current.map((/** @type {any} */ e) => e.id)).toEqual([
        'other',
        entry.id,
        guides.entry.id,
      ]);
      expect(allEntries.current.at(-1)).toBe(guides.entry);
    });

    test('marks a draft pull request ready before merging it', async () => {
      // An entry is published from the drafting stage with Preview Workflow or direct publishing,
      // and the Git service refuses to merge a draft pull request
      const entry = createEntry('cms/posts/hello', 'draft');

      upsertUnpublishedEntry(entry);
      vi.mocked(workflowService.updateStatus).mockImplementation(async (pullRequest, status) => ({
        ...pullRequest,
        status,
      }));

      await publishWorkflowEntry(entry);

      expect(workflowService.updateStatus).toHaveBeenCalledWith(
        entry.workflow.pullRequest,
        'pending_publish',
      );
      expect(workflowService.updateStatus).toHaveBeenCalledBefore(
        vi.mocked(workflowService.publish),
      );
      expect(workflowService.publish).toHaveBeenCalledWith(
        expect.objectContaining({ branch: 'cms/posts/hello', status: 'pending_publish' }),
      );
      expect(allUnpublishedEntries.current).toEqual([]);
    });

    test('takes the assets a renaming pull request moved away off the asset list', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      upsertUnpublishedEntry(entry);
      allAssets.current = /** @type {any} */ ([
        // Published, and moved to the entry’s new folder by the pull request
        { path: 'content/posts/old/cover.jpg', sha: '1' },
        // The moved copy, committed to the branch
        {
          path: 'content/posts/hello/cover.jpg',
          sha: '1',
          workflow: { branch: 'cms/posts/hello', replacedAsset: undefined },
        },
        // Published, and deleted by the pull request, but shadowed by another draft
        {
          path: 'content/posts/old/photo.jpg',
          sha: '2',
          workflow: { branch: 'cms/posts/other', replacedAsset: { path: 'x', sha: '2' } },
        },
        // Untouched
        { path: 'static/uploads/logo.png', sha: '3' },
      ]);
      workflowService.fetchMergeState.mockResolvedValueOnce({
        headSHA: 'abc',
        onConfiguredBranches: true,
        files: /** @type {any} */ ([
          { path: 'content/posts/hello.md', status: 'added' },
          {
            path: 'content/posts/hello/cover.jpg',
            status: 'renamed',
            previousPath: 'content/posts/old/cover.jpg',
          },
          { path: 'content/posts/old/photo.jpg', status: 'removed' },
          { path: 'content/posts/hello/new.jpg', status: 'renamed' },
        ]),
        complete: true,
      });

      await publishWorkflowEntry(entry);

      // Deleting the old copy from the Asset Library would otherwise fail, as it’s gone
      expect(allAssets.current).toEqual([
        { path: 'content/posts/hello/cover.jpg', sha: '1' },
        // The other draft’s file has no published version to restore anymore
        { path: 'content/posts/old/photo.jpg', sha: '2', workflow: { branch: 'cms/posts/other' } },
        { path: 'static/uploads/logo.png', sha: '3' },
      ]);
    });

    test('brings the asset metadata files up to date with the merge', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      entry.workflow.pullRequest.files = [
        {
          path: '.sveltia/media/content/posts/hello/cover.jpg.json',
          sha: 'm1',
          size: 0,
          deleted: false,
        },
      ];
      upsertUnpublishedEntry(entry);
      assetMetadataFiles.current = /** @type {any[]} */ ([
        {
          path: '.sveltia/media/content/posts/old/cover.jpg.json',
          sha: 'm1',
          text: '{"credit":"A"}',
        },
        { path: '.sveltia/media/content/posts/old/photo.jpg.json', sha: 'm2', text: '{}' },
      ]);
      workflowService.fetchMergeState.mockResolvedValueOnce({
        headSHA: 'abc',
        onConfiguredBranches: true,
        files: /** @type {any} */ ([
          {
            path: '.sveltia/media/content/posts/hello/cover.jpg.json',
            status: 'renamed',
            previousPath: '.sveltia/media/content/posts/old/cover.jpg.json',
          },
          { path: '.sveltia/media/content/posts/old/photo.jpg.json', status: 'removed' },
        ]),
        complete: true,
      });

      await publishWorkflowEntry(entry);

      expect(assetMetadataFiles.current.map(({ path }) => path)).toEqual([
        '.sveltia/media/content/posts/hello/cover.jpg.json',
      ]);
      expect(getAssetMetadata({ path: 'content/posts/hello/cover.jpg' })).toEqual({ credit: 'A' });

      assetMetadataFiles.current = [];
    });

    test('takes the assets a removing pull request deleted off the asset list', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_deletion');

      upsertUnpublishedEntry(entry);
      allAssets.current = /** @type {any} */ ([
        { path: 'content/posts/hello/cover.jpg', sha: '1' },
        { path: 'static/uploads/logo.png', sha: '3' },
      ]);
      workflowService.fetchMergeState.mockResolvedValueOnce({
        headSHA: 'abc',
        onConfiguredBranches: true,
        files: /** @type {any} */ ([
          { path: 'content/posts/hello.md', status: 'removed' },
          { path: 'content/posts/hello/cover.jpg', status: 'removed' },
        ]),
        complete: true,
      });

      await publishWorkflowEntry(entry);

      expect(allAssets.current).toEqual([{ path: 'static/uploads/logo.png', sha: '3' }]);
    });

    test('takes the assets a removing pull request deleted off the focus and selection', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_deletion');
      const cover = { path: 'content/posts/hello/cover.jpg', sha: '1' };
      const logo = { path: 'static/uploads/logo.png', sha: '3' };

      upsertUnpublishedEntry(entry);
      allAssets.current = /** @type {any} */ ([cover, logo]);
      focusedAsset.current = /** @type {any} */ (cover);
      selectedAssets.current = /** @type {any} */ ([cover, logo]);
      workflowService.fetchMergeState.mockResolvedValueOnce({
        headSHA: 'abc',
        onConfiguredBranches: true,
        files: /** @type {any} */ ([{ path: cover.path, status: 'removed' }]),
        complete: true,
      });

      await publishWorkflowEntry(entry);

      expect(focusedAsset.current).toBeUndefined();
      expect(selectedAssets.current).toEqual([logo]);
      selectedAssets.current = [];
    });

    test('checks the pull request against the entry before anything else happens', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      await publishWorkflowEntry(entry);

      expect(workflowService.fetchMergeState).toHaveBeenCalledWith(entry.workflow.pullRequest);
      expect(verifyMergeState).toHaveBeenCalledWith(
        entry,
        { headSHA: 'abc', onConfiguredBranches: true, files: [], complete: true },
        workflowService.fetchUnchangedPaths,
      );
      expect(verifyMergeState).toHaveBeenCalledBefore(vi.mocked(callEventHooks));
    });

    test('neither merges nor fires the hooks once the check has refused the publish', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      upsertUnpublishedEntry(entry);
      vi.mocked(verifyMergeState).mockRejectedValueOnce(new Error('publish_refused'));

      await expect(publishWorkflowEntry(entry)).rejects.toThrow('publish_refused');

      expect(callEventHooks).not.toHaveBeenCalled();
      expect(workflowService.publish).not.toHaveBeenCalled();
      // The entry stays where it was, and can be published again
      expect(allUnpublishedEntries.current).toEqual([entry]);
      expect(publishingBranches.current).toEqual([]);
    });

    test('refuses to merge a pull request from a contributor’s fork', async () => {
      const entry = createEntry('alice/repo:cms/alice/repo/posts/hello', 'pending_publish');

      entry.workflow.pullRequest.fork = { owner: 'alice', repo: 'repo', editable: true };
      upsertUnpublishedEntry(entry);

      await expect(publishWorkflowEntry(entry)).rejects.toThrow(
        'A pull request from a fork cannot be published from the CMS.',
      );

      expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
      expect(workflowService.publish).not.toHaveBeenCalled();
      expect(allUnpublishedEntries.current).toEqual([entry]);
    });

    test.each([
      ['its own collection', {}],
      ['a companion’s collection', { companions: [createCompanion('news')] }],
    ])('refuses to merge an entry reviewed externally through %s', async (_label, props) => {
      const external = { publish_mode: { type: 'editorial_workflow', external_review: true } };
      const entry = createEntry('cms/posts/hello', 'draft');
      const original = vi.mocked(getCollection).getMockImplementation();

      onTestFinished(() => {
        vi.mocked(getCollection).mockImplementation(/** @type {any} */ (original));
      });
      Object.assign(entry.workflow, props);
      vi.mocked(getCollection).mockImplementation(
        (name) =>
          /** @type {any} */ ({
            name,
            _type: 'entry',
            ...((name === 'sections' || !('companions' in props)) && external),
          }),
      );
      upsertUnpublishedEntry(entry);

      await expect(publishWorkflowEntry(entry)).rejects.toThrow(
        'A pull request reviewed externally cannot be published from the CMS.',
      );

      expect(callEventHooks).not.toHaveBeenCalled();
      expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
      expect(workflowService.updateStatus).not.toHaveBeenCalled();
      expect(workflowService.publish).not.toHaveBeenCalled();
    });

    test('records the entry as being published while the merge is in flight', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      const { promise: merging, resolve: merge } = /** @type {PromiseWithResolvers<void>} */ (
        Promise.withResolvers()
      );

      workflowService.publish.mockReturnValueOnce(merging);

      const promise = publishWorkflowEntry(entry);

      // Recorded right away, so a view opened during the wait shows the entry as busy
      expect(publishingBranches.current).toEqual(['cms/posts/hello']);

      merge();
      await promise;

      expect(publishingBranches.current).toEqual([]);
    });

    test('forgets the entry once the merge has failed', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      workflowService.publish.mockRejectedValueOnce(new Error('Boom'));

      await expect(publishWorkflowEntry(entry)).rejects.toThrow('Boom');

      expect(publishingBranches.current).toEqual([]);
    });

    test('joins a merge already in flight rather than starting another', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');
      const otherEntry = createEntry('cms/posts/other', 'pending_publish');

      const { promise: merging, resolve: merge } = /** @type {PromiseWithResolvers<void>} */ (
        Promise.withResolvers()
      );

      workflowService.publish.mockReturnValueOnce(merging);

      const first = publishWorkflowEntry(entry);
      const second = publishWorkflowEntry(entry);
      // Another entry’s merge is a separate one
      const other = publishWorkflowEntry(otherEntry);

      expect(publishingBranches.current).toEqual(['cms/posts/hello', 'cms/posts/other']);
      // The merge is requested once the pre-publish hook has run
      await vi.waitFor(() => expect(workflowService.publish).toHaveBeenCalledTimes(2));

      merge();
      await Promise.all([first, second, other]);

      // The hooks fired once for the joined merge, and once for the other one
      expect(vi.mocked(callEventHooks).mock.calls.map(([{ type }]) => type)).toEqual([
        'prePublish',
        'prePublish',
        'postPublish',
        'postPublish',
      ]);
      expect(publishingBranches.current).toEqual([]);

      // A later publish is a new one
      await publishWorkflowEntry(entry);

      expect(workflowService.publish).toHaveBeenCalledTimes(3);
    });
  });

  describe('publish event hooks', () => {
    test('are called with the entry and its collection', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      upsertUnpublishedEntry(entry);
      await publishWorkflowEntry(entry);

      expect(callEventHooks).toHaveBeenCalledWith({
        type: 'prePublish',
        entry,
        collection: { name: 'posts', _type: 'entry' },
        collectionFile: undefined,
      });
    });

    test('resolve the collection file for a file collection', async () => {
      const { getCollectionFile } = await import('$lib/services/contents/collection/files');
      const collectionFile = /** @type {any} */ ({ name: 'site' });
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      entry.workflow.fileName = 'site';
      vi.mocked(getCollectionFile).mockReturnValue(collectionFile);
      upsertUnpublishedEntry(entry);
      await publishWorkflowEntry(entry);

      expect(callEventHooks).toHaveBeenCalledWith(expect.objectContaining({ collectionFile }));
    });

    test('are called for the new entries riding along in the pull request', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');
      const guides = createCompanion('guides');
      const sections = { name: 'sections', _type: 'entry' };

      entry.workflow.companions = [guides, { ...createCompanion('gone'), collectionName: 'gone' }];
      // Looked up for the post first, then for each of the new entries
      vi.mocked(getCollection)
        .mockReturnValueOnce(/** @type {any} */ ({ name: 'posts', _type: 'entry' }))
        .mockReturnValueOnce(/** @type {any} */ (sections))
        .mockReturnValueOnce(undefined);
      upsertUnpublishedEntry(entry);
      await publishWorkflowEntry(entry);

      // An entry whose collection is no longer configured has no hook to call
      expect(
        vi.mocked(callEventHooks).mock.calls.map(([{ type, entry: e }]) => [type, e.id]),
      ).toEqual([
        ['prePublish', entry.id],
        ['prePublish', guides.entry.id],
        ['postPublish', entry.id],
        ['postPublish', guides.entry.id],
      ]);
      expect(callEventHooks).toHaveBeenCalledWith({
        type: 'postPublish',
        entry: guides.entry,
        collection: sections,
      });
    });

    test('are skipped when the collection is no longer configured', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      vi.mocked(getCollection).mockReturnValue(undefined);
      upsertUnpublishedEntry(entry);
      await publishWorkflowEntry(entry);

      // The merge still happens; only the hooks are skipped
      expect(workflowService.publish).toHaveBeenCalled();
      expect(callEventHooks).not.toHaveBeenCalled();
    });
  });
});
