import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';

import { callEventHooks } from '$lib/services/api/events';
import { assetMetadataFiles, getAssetMetadata } from '$lib/services/assets/metadata';
import { allAssets, focusedAsset, selectedAssets } from '$lib/services/assets/state';
import { backend } from '$lib/services/backends';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { createCommitMessage } from '$lib/services/backends/git/shared/commits';
import { getPullRequestDescription } from '$lib/services/backends/git/shared/pull-request-helpers';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import { followMergedCommit } from '$lib/services/deployments/resolve';
import { allUnpublishedEntries, publishingBranches } from '$lib/services/workflow';
import { trackDeployingEntry } from '$lib/services/workflow/deploy';
import {
  checkReviewedHead,
  findRefusedPaths,
  verifyMergeState,
} from '$lib/services/workflow/merge-checks';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { findOutdatedRewrites } from '$lib/services/workflow/outdated-rewrites';
import { publishReviewedEntry, publishWorkflowEntry } from '$lib/services/workflow/publish';
import { buildRenameChanges } from '$lib/services/workflow/rename-changes';
import { refreshReview } from '$lib/services/workflow/reviews/load';
import { recordApproval } from '$lib/services/workflow/status';
import { upsertUnpublishedEntry } from '$lib/services/workflow/unpublished-store';
import { createCompanion, createEntry, workflowService } from '$lib/test/workflow';

const { additions } = vi.hoisted(() => ({
  additions: {
    cancelEntrySchedule: vi.fn(),
    recordScheduleCommit: vi.fn(),
    renewEntrySchedule: vi.fn(),
  },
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
vi.mock('$lib/services/contents/entry/changes', () => ({
  createSyntheticDraft: vi.fn(() => ({})),
  buildEntryUpdateChanges: vi.fn(async ({ entry }) =>
    Object.values(entry.locales).map((/** @type {any} */ { path, content }) => ({
      action: 'update',
      path,
      data: JSON.stringify(content),
    })),
  ),
}));
vi.mock('$lib/services/workflow/rename-changes', async (importOriginal) => {
  const actual = /** @type {any} */ (await importOriginal());

  return { ...actual, buildRenameChanges: vi.fn(actual.buildRenameChanges) };
});
vi.mock('$lib/services/workflow/reviews/load', () => ({ refreshReview: vi.fn() }));
vi.mock('$lib/services/workflow/status', async (importOriginal) => {
  const actual = /** @type {any} */ (await importOriginal());

  return { ...actual, recordApproval: vi.fn(actual.recordApproval) };
});
vi.mock('$lib/services/deployments/resolve');
vi.mock('$lib/services/workflow/deploy');
vi.mock('$lib/services/workflow/merge-checks', () => ({
  checkReviewedHead: vi.fn(),
  createChangesRefusal: vi.fn(),
  findRefusedPaths: vi.fn(async () => []),
  verifyMergeState: vi.fn(),
}));
vi.mock('$lib/services/workflow/outdated-rewrites', () => ({ findOutdatedRewrites: vi.fn() }));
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
      expect(followMergedCommit).toHaveBeenCalledBefore(vi.mocked(trackDeployingEntry));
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
      // The merge follows the approval, so the reviews aren’t read again
      expect(refreshReview).not.toHaveBeenCalled();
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

    test('dates the entries a removal rewrote with the merge', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_deletion');
      const commitDate = new Date('2026-01-01');
      const other = { id: 'other', commitDate, locales: { _default: { path: 'other.md' } } };

      upsertUnpublishedEntry(entry);
      allEntries.current = /** @type {any} */ ([other]);
      vi.mocked(planCascadeDelete).mockReturnValueOnce(
        /** @type {any} */ ({ targets: [{ entry: other }], blockers: [] }),
      );
      workflowService.fetchMergeState.mockResolvedValueOnce({
        headSHA: 'abc',
        onConfiguredBranches: true,
        files: /** @type {any} */ ([{ path: 'other.md', status: 'modified' }]),
        complete: true,
      });

      await publishWorkflowEntry(entry);

      expect(allEntries.current[0].commitDate?.getTime()).toBeGreaterThan(commitDate.getTime());
    });

    test('leaves an entry the pull request hasn’t changed as it is after a removal', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_deletion');

      const other = /** @type {any} */ ({
        id: 'other',
        locales: { _default: { path: 'other.md', content: { body: '::author[hello]' } } },
      });

      const rewritten = { locales: { _default: { path: 'other.md', content: { body: '' } } } };

      upsertUnpublishedEntry(entry);
      allEntries.current = [other];
      // The reference made by an editor component isn’t updated by an earlier version of the CMS
      vi.mocked(planCascadeDelete).mockReturnValueOnce(
        /** @type {any} */ ({ targets: [{ entry: { ...other, ...rewritten } }], blockers: [] }),
      );

      await publishWorkflowEntry(entry);

      expect(allEntries.current).toEqual([other]);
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
      expect(findRefusedPaths).toHaveBeenCalledWith(
        entry,
        { headSHA: 'abc', onConfiguredBranches: true, files: [], complete: true },
        workflowService.fetchUnchangedPaths,
      );
      expect(findRefusedPaths).toHaveBeenCalledBefore(vi.mocked(callEventHooks));
    });

    test('neither merges nor fires the hooks once the check has refused the publish', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      upsertUnpublishedEntry(entry);
      vi.mocked(findRefusedPaths).mockRejectedValueOnce(new Error('publish_refused'));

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

  describe('entries changed by the `prePublish` hooks', () => {
    /**
     * Change the title of the entries with the given IDs.
     * @param {string[]} ids Entry IDs.
     */
    const changeTitles = (ids) => {
      vi.mocked(callEventHooks).mockImplementation(async ({ type, entry }) => {
        if (type === 'prePublish' && ids.includes(entry.id)) {
          entry.locales._default.content = { title: 'Published' };
        }
      });
    };

    /**
     * Get the types of the hooks called with the IDs and titles of the entries.
     * @returns {any[][]} Calls.
     */
    const getHookCalls = () =>
      vi
        .mocked(callEventHooks)
        .mock.calls.map(([{ type, entry }]) => [type, entry.id, entry.locales._default.content]);

    beforeEach(() => {
      vi.mocked(getCollection).mockImplementation(
        () => /** @type {any} */ ({ name: 'posts', _type: 'entry' }),
      );
      vi.mocked(createCommitMessage).mockReturnValue('Update');
      workflowService.savePullRequest.mockImplementation(async ({ pullRequest }) => ({
        commit: { sha: 'def', files: {} },
        pullRequest,
      }));
      workflowService.fetchMergeState.mockImplementation(async () => ({
        headSHA: allUnpublishedEntries.current[0].workflow.pullRequest.headSHA ?? 'abc',
        onConfiguredBranches: true,
        files: [],
        complete: true,
      }));
      workflowService.updateStatus.mockImplementation(async (pullRequest, status) => ({
        ...pullRequest,
        status,
      }));
    });

    afterEach(() => {
      vi.mocked(callEventHooks).mockReset();
    });

    /**
     * Add an entry with a head commit to the store.
     * @param {string} status Status.
     * @returns {any} Entry.
     */
    const addEntry = (status) => {
      const entry = createEntry('cms/posts/hello', status);

      entry.workflow.pullRequest.headSHA = 'abc';
      upsertUnpublishedEntry(entry);

      return entry;
    };

    test('are committed to the branch, checked and approved before the merge', async () => {
      const entry = addEntry('pending_publish');

      changeTitles([entry.id]);

      const published = await publishWorkflowEntry(entry);

      expect(published.locales._default.content).toEqual({ title: 'Published' });
      expect(entry.locales._default.content).toEqual({});
      expect(workflowService.savePullRequest).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          branch: 'cms/posts/hello',
          options: expect.objectContaining({ commitType: 'update', entry: expect.anything() }),
          pullRequest: entry.workflow.pullRequest,
        }),
      );
      // No commit message is asked for, and a scheduled publish isn’t renewed
      expect(promptCommitMessage).not.toHaveBeenCalled();
      expect(additions.renewEntrySchedule).not.toHaveBeenCalled();
      expect(findRefusedPaths).toHaveBeenCalledOnce();
      expect(verifyMergeState).toHaveBeenCalledOnce();
      expect(recordApproval).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ headSHA: 'def' }),
        // The merge follows
        { verify: expect.any(Function), skipReviewReload: true },
      );
      expect(workflowService.approve).toHaveBeenCalledBefore(workflowService.publish);
      expect(workflowService.publish).toHaveBeenCalledWith(
        expect.objectContaining({ headSHA: 'def' }),
      );
      expect(allEntries.current).toEqual([
        expect.objectContaining({ id: entry.id, locales: published.locales }),
      ]);
      expect(getHookCalls().at(-1)).toEqual(['postPublish', entry.id, { title: 'Published' }]);
    });

    test('are committed with the changes a new URL of the entry takes along', async () => {
      const entry = addEntry('pending_publish');
      const linking = createCompanion('guides');
      const change = { action: 'update', path: 'content/pages/home.md', data: 'linked' };

      entry.workflow.companions = [linking];
      changeTitles([entry.id]);
      vi.mocked(buildRenameChanges).mockResolvedValueOnce(
        /** @type {any} */ ({
          changes: [change],
          cascadeEntries: [{ ...linking.entry, locales: {} }],
          movedEntries: [],
          revertedIds: [],
        }),
      );

      await publishWorkflowEntry(entry);

      expect(buildRenameChanges).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          originalEntry: entry,
          savingEntry: expect.objectContaining({ id: entry.id }),
          pendingEntries: [],
        }),
      );
      expect(workflowService.savePullRequest).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ changes: expect.arrayContaining([change]) }),
      );
      expect(allEntries.current.find(({ id }) => id === linking.entry.id)?.locales).toEqual({});
    });

    test('leave the other entries changed by the hooks out of the changes of a new URL', async () => {
      const entry = addEntry('pending_publish');
      const tips = createCompanion('tips');

      entry.workflow.companions = [tips];
      changeTitles([entry.id, tips.entry.id]);
      await publishWorkflowEntry(entry);

      expect(buildRenameChanges).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          pendingEntries: [expect.objectContaining({ id: tips.entry.id })],
        }),
      );
    });

    test('are reported with the error if the merge then fails', async () => {
      const entry = addEntry('pending_publish');

      changeTitles([entry.id]);
      workflowService.publish.mockRejectedValueOnce(new Error('Refused'));

      const error = await publishReviewedEntry(entry, entry).catch((ex) => ex);

      expect(error.message).toBe('Refused');
      expect(error.committedEntry).toBe(allUnpublishedEntries.current[0]);
      expect(allUnpublishedEntries.current[0].workflow.pullRequest.headSHA).toBe('def');
    });

    test('move a scheduled publish to the new commit when the merge fails', async () => {
      const entry = addEntry('pending_publish');

      workflowService.publish.mockRejectedValue(new Error('Refused'));
      onTestFinished(() => {
        workflowService.publish.mockReset();
      });

      await expect(publishWorkflowEntry(entry)).rejects.toThrow('Refused');
      expect(additions.renewEntrySchedule).not.toHaveBeenCalled();

      changeTitles([entry.id]);
      await expect(publishWorkflowEntry(entry)).rejects.toThrow('Refused');
      expect(additions.renewEntrySchedule).toHaveBeenCalledExactlyOnceWith(
        allUnpublishedEntries.current[0],
      );
    });

    test('are not published on top of a commit made elsewhere meanwhile', async () => {
      const entry = addEntry('pending_publish');

      workflowService.savePullRequest.mockImplementationOnce(async ({ pullRequest }) => ({
        commit: { sha: 'def', parentSha: 'pushed', files: {} },
        pullRequest,
      }));
      changeTitles([entry.id]);

      const error = await publishWorkflowEntry(entry).catch((ex) => ex);

      expect(error.cause).toEqual({ reason: 'entry_changed', paths: [] });
      expect(error.committedEntry).toBeUndefined();
      expect(recordApproval).not.toHaveBeenCalled();
      expect(workflowService.publish).not.toHaveBeenCalled();
      // Left at the earlier head, so a reload finds the branch has moved
      expect(allUnpublishedEntries.current).toEqual([entry]);
    });

    test('are committed without skipping the checks', async () => {
      const entry = addEntry('pending_publish');

      changeTitles([entry.id]);
      await publishWorkflowEntry(entry);

      expect(workflowService.savePullRequest.mock.calls[0][0].options.skipCI).toBe(false);
    });

    test('are not reported if there are none', async () => {
      workflowService.publish.mockRejectedValueOnce(new Error('Refused'));

      const error = await publishWorkflowEntry(addEntry('pending_publish')).catch((ex) => ex);

      expect(error.message).toBe('Refused');
      expect(error.committedEntry).toBeUndefined();
    });

    test('marks a draft ready at the new head, approving it once', async () => {
      const entry = addEntry('draft');

      changeTitles([entry.id]);
      await publishWorkflowEntry(entry);

      expect(workflowService.updateStatus).toHaveBeenCalledWith(
        expect.objectContaining({ headSHA: 'def' }),
        'pending_publish',
      );
      expect(workflowService.publish).toHaveBeenCalledWith(
        expect.objectContaining({ headSHA: 'def', status: 'pending_publish' }),
      );
    });

    test('doesn’t approve an entry in another stage', async () => {
      const entry = addEntry('pending_review');

      changeTitles([entry.id]);
      await publishWorkflowEntry(entry);

      expect(recordApproval).not.toHaveBeenCalled();
      expect(workflowService.publish).toHaveBeenCalled();
    });

    test('go in one commit with the new entries, in their places', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');
      const guides = { ...createCompanion('guides'), edited: true };
      const tips = createCompanion('tips');

      entry.workflow.companions = [guides, tips];
      upsertUnpublishedEntry(entry);
      changeTitles([guides.entry.id]);

      const published = await publishWorkflowEntry(entry);

      expect(workflowService.savePullRequest).toHaveBeenCalledOnce();
      expect(workflowService.savePullRequest.mock.calls[0][0].changes).toEqual([
        expect.objectContaining({ path: 'content/sections/guides.md' }),
      ]);
      expect(published.id).toBe(entry.id);
      expect(published.workflow.companions).toEqual([
        {
          ...guides,
          entry: expect.objectContaining({
            locales: expect.objectContaining({
              _default: expect.objectContaining({ content: { title: 'Published' } }),
            }),
          }),
        },
        tips,
      ]);
      expect(getHookCalls()).toContainEqual([
        'postPublish',
        guides.entry.id,
        { title: 'Published' },
      ]);
    });

    test('are committed for an entry whose collection is gone', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');
      const guides = createCompanion('guides');

      entry.workflow.companions = [guides];
      upsertUnpublishedEntry(entry);
      changeTitles([guides.entry.id]);
      vi.mocked(getCollection)
        .mockReturnValueOnce(undefined)
        .mockReturnValueOnce(/** @type {any} */ ({ name: 'sections' }));

      await publishWorkflowEntry(entry);

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({ collection: undefined }),
        }),
      );
    });

    test('leave everything as it was when the commit fails', async () => {
      const entry = addEntry('pending_publish');

      changeTitles([entry.id]);
      workflowService.savePullRequest.mockRejectedValueOnce(new Error('conflict'));

      await expect(publishWorkflowEntry(entry)).rejects.toThrow('conflict');
      expect(allUnpublishedEntries.current).toEqual([entry]);
      expect(entry.locales._default.content).toEqual({});
      expect(workflowService.publish).not.toHaveBeenCalled();
    });

    test('are kept with the new head when the merge fails', async () => {
      const entry = addEntry('pending_publish');

      changeTitles([entry.id]);
      workflowService.publish.mockRejectedValueOnce(new Error('refused'));

      await expect(publishWorkflowEntry(entry)).rejects.toThrow('refused');

      const [stored] = allUnpublishedEntries.current;

      expect(stored.workflow.pullRequest.headSHA).toBe('def');
      expect(stored.locales._default.content).toEqual({ title: 'Published' });
    });

    test('stop the publish when a hook throws', async () => {
      const entry = addEntry('pending_publish');

      vi.mocked(callEventHooks).mockRejectedValueOnce(new Error('stop'));

      await expect(publishWorkflowEntry(entry)).rejects.toThrow('stop');
      expect(workflowService.savePullRequest).not.toHaveBeenCalled();
      expect(workflowService.publish).not.toHaveBeenCalled();
    });

    test('are never committed for a removal', async () => {
      const entry = addEntry('pending_deletion');

      changeTitles([entry.id]);
      await publishWorkflowEntry(entry);

      expect(workflowService.savePullRequest).not.toHaveBeenCalled();
      expect(getHookCalls().map(([type]) => type)).toEqual(['preUnpublish', 'postUnpublish']);
    });

    describe('along with outdated rewrites of other entries', () => {
      const changes = /** @type {any[]} */ ([
        { action: 'update', slug: 'home', path: 'home.md', data: 'Refreshed' },
        { action: 'update', slug: 'about', path: 'about.md', data: 'Refreshed' },
      ]);

      beforeEach(() => {
        vi.mocked(findRefusedPaths).mockResolvedValueOnce(['home.md']);
        vi.mocked(findOutdatedRewrites).mockResolvedValueOnce({ changes, mergeable: true });
      });

      test('are committed without any change of the hooks, and approved', async () => {
        const entry = addEntry('pending_publish');

        await publishWorkflowEntry(entry);

        expect(workflowService.savePullRequest).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ changes }),
        );
        expect(verifyMergeState).toHaveBeenCalledOnce();
        expect(workflowService.approve).toHaveBeenCalledBefore(workflowService.publish);
        expect(workflowService.publish).toHaveBeenCalledWith(
          expect.objectContaining({ headSHA: 'def' }),
        );
      });

      test('are committed for a removal once the hooks have let it go ahead', async () => {
        const entry = addEntry('pending_deletion');

        entry.workflow.pullRequest.description = getPullRequestDescription('group-1');
        await publishWorkflowEntry(entry);

        expect(callEventHooks).toHaveBeenCalledBefore(workflowService.savePullRequest);
        expect(workflowService.savePullRequest).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ changes, deletionGroup: 'group-1' }),
        );
        expect(workflowService.publish).toHaveBeenCalledWith(
          expect.objectContaining({ headSHA: 'def' }),
        );
        expect(getHookCalls().map(([type]) => type)).toEqual(['preUnpublish', 'postUnpublish']);
      });

      test('leave a file to the changes a new URL of the entry takes along', async () => {
        const entry = addEntry('pending_publish');
        const change = { action: 'update', slug: 'home', path: 'home.md', data: 'New URL' };

        changeTitles([entry.id]);
        vi.mocked(buildRenameChanges).mockResolvedValueOnce(
          /** @type {any} */ ({
            changes: [change],
            cascadeEntries: [],
            movedEntries: [],
            revertedIds: [],
          }),
        );

        await publishWorkflowEntry(entry);

        expect(buildRenameChanges).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ branchChanges: changes }),
        );
        expect(workflowService.savePullRequest.mock.calls[0][0].changes).toEqual([
          expect.objectContaining({ path: entry.locales._default.path }),
          changes[1],
          change,
        ]);
      });
    });
  });
});
