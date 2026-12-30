import { beforeEach, describe, expect, test, vi } from 'vitest';

import { planAssetDeletion } from '$lib/services/assets/data/cascade';
import { applyMergedAssetMetadata } from '$lib/services/assets/metadata-changes';
import { allAssets, focusedAsset, selectedAssets } from '$lib/services/assets/state';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import { forgetDeployments } from '$lib/services/deployments';
import { followMergedCommit } from '$lib/services/deployments/resolve';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import {
  mergeWorkflowAssets,
  publishWorkflowAssets,
  removeWorkflowAssets,
} from '$lib/services/workflow/asset-list';
import {
  discardAssetRequest,
  getOwnAssetRequests,
  hasGoneAssetRequest,
  moveAssetRequest,
  publishAssetRequest,
  saveAssetRequest,
  syncAssetRequests,
} from '$lib/services/workflow/asset-requests';
import { canManageAssetRequest, canPublishAssetRequest } from '$lib/services/workflow/asset-stages';
import { getWorkflowService } from '$lib/services/workflow/service';
import {
  recordApproval,
  verifyBeforeApproval,
  withdrawRecordedApproval,
} from '$lib/services/workflow/status';

const BRANCH = 'cms/=assets/aaaa1111';

const workflow = {
  savePullRequest: vi.fn(),
  updateStatus: vi.fn(),
  fetchMergeState: vi.fn(),
  publish: vi.fn(),
  discard: vi.fn(),
};

vi.mock('@sveltia/utils/crypto', () => ({ generateUUID: vi.fn(() => 'bbbb2222-0000') }));
vi.mock('$lib/services/assets/metadata-changes', () => ({
  applyMergedAssetMetadata: vi.fn(),
  getAssetMetadataChanges: vi.fn(() => []),
}));
vi.mock('$lib/services/assets/data/cascade', () => ({
  planAssetDeletion: vi.fn(async () => ({ targets: [], blockers: [] })),
}));
vi.mock('$lib/services/assets/metadata', () => ({
  getAssetMetadataPath: vi.fn((path) => `.sveltia/media/${path}.json`),
  isAssetMetadataPath: vi.fn((path) => path.startsWith('.sveltia/media/')),
  getAssetPathFromMetadataPath: vi.fn((path) =>
    path.slice('.sveltia/media/'.length, -'.json'.length),
  ),
}));
vi.mock('$lib/services/assets/reserved', () => ({
  isInCmsFolder: vi.fn((path) => String(path).startsWith('admin/')),
}));
vi.mock('$lib/services/backends/commit-prompt', () => ({
  promptCommitMessage: vi.fn(async (_changes, options) => options),
}));
vi.mock('$lib/services/backends/git/shared/commits', () => ({
  createCommitMessage: vi.fn(() => 'Upload “static/a.png”'),
}));
vi.mock('$lib/services/backends/root-dir', () => ({
  getRootDir: vi.fn(() => ''),
  toRepoChanges: vi.fn((changes) => changes),
}));
vi.mock('$lib/services/backends/save', () => ({ getCommitAuthor: vi.fn(() => ({ name: 'Me' })) }));
vi.mock('$lib/services/deployments', () => ({
  forgetDeployments: vi.fn(),
  productionSHA: { current: 'before-merge' },
}));
vi.mock('$lib/services/deployments/resolve', () => ({ followMergedCommit: vi.fn() }));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/workflow', () => ({ isWorkflowEnabled: vi.fn() }));
vi.mock('$lib/services/workflow/asset-stages', () => ({
  canManageAssetRequest: vi.fn(() => true),
  canPublishAssetRequest: vi.fn(() => true),
}));
vi.mock('$lib/services/workflow/asset-list', async (importOriginal) => ({
  removeMergedAwayAssets: /** @type {any} */ (await importOriginal()).removeMergedAwayAssets,
  mergeWorkflowAssets: vi.fn(),
  publishWorkflowAssets: vi.fn(),
  removeWorkflowAssets: vi.fn(),
}));
vi.mock('$lib/services/workflow/merge-rules', async (importOriginal) => ({
  ...(await importOriginal()),
  isAssetUpload: vi.fn(
    ({ path, mode }) => ['100644', '100755'].includes(mode) && !path.startsWith('admin/'),
  ),
}));
vi.mock('$lib/services/workflow/verify', async (importOriginal) => ({
  ...(await importOriginal()),
  classifyPath: vi.fn((path) => {
    if (path.startsWith('.sveltia/media/')) {
      return { type: 'assetMetadata' };
    }

    return path.startsWith('.github/') ? { type: 'entry' } : { type: 'asset' };
  }),
}));
vi.mock('$lib/services/workflow/service', () => ({ getWorkflowService: vi.fn() }));
vi.mock('$lib/services/workflow/status', () => ({
  recordApproval: vi.fn(),
  withdrawRecordedApproval: vi.fn(),
  verifyBeforeApproval: vi.fn(),
}));
vi.mock('$lib/services/workflow/unpublished-store', () => ({
  applyCommitToFiles: vi.fn((files, changes) => [
    ...files,
    ...changes.map((/** @type {any} */ { path }) => ({ path })),
  ]),
}));

/**
 * Create a pull request.
 * @param {object} [extra] Extra properties.
 * @returns {any} Pull request.
 */
const createRequest = (extra = {}) => ({
  branch: BRANCH,
  headSHA: 'head1',
  status: 'draft',
  files: [{ path: 'static/a.png' }],
  ...extra,
});

/**
 * Create a merge state.
 * @param {object} [extra] Extra properties.
 * @returns {any} Merge state.
 */
const createMergeState = (extra = {}) => ({
  headSHA: 'head1',
  onConfiguredBranches: true,
  complete: true,
  files: [{ path: 'static/a.png', status: 'added', mode: '100644' }],
  ...extra,
});

describe('workflow/asset-requests', () => {
  beforeEach(() => {
    assetRequests.current = [];
    allAssets.current = [];
    focusedAsset.current = undefined;
    vi.mocked(getWorkflowService).mockReturnValue(/** @type {any} */ (workflow));
  });

  describe('saveAssetRequest', () => {
    beforeEach(() => {
      workflow.savePullRequest.mockImplementation(async ({ branch }) => ({
        commit: { sha: 'head2', date: new Date(0), files: { 'static/a.png': { sha: 'blob1' } } },
        pullRequest: createRequest({ branch, headSHA: 'head0', files: [] }),
      }));
    });

    const changes = /** @type {any[]} */ ([{ action: 'create', path: 'static/a.png' }]);
    const savingAssets = /** @type {any[]} */ ([{ path: 'static/a.png', name: 'a.png' }]);
    const options = /** @type {any} */ ({ commitType: 'uploadMedia' });

    test('opens a pull request of its own and lists the assets as awaiting review', async () => {
      const results = await saveAssetRequest({ changes, savingAssets, options });
      const branch = 'cms/=assets/bbbb2222';

      expect(promptCommitMessage).toHaveBeenCalledWith(changes, options);

      expect(workflow.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ branch, status: 'draft', pullRequest: undefined }),
      );

      expect(assetRequests.current).toHaveLength(1);
      expect(assetRequests.current[0]).toMatchObject({ branch, headSHA: 'head2' });
      expect(assetRequests.current[0].files).toEqual([{ path: 'static/a.png' }]);

      expect(results.savedAssets).toEqual([
        expect.objectContaining({ path: 'static/a.png', sha: 'blob1', workflow: { branch } }),
      ]);

      expect(mergeWorkflowAssets).toHaveBeenCalledWith(results.savedAssets);
      expect(results.savedEntries).toEqual([]);
    });

    test('refuses files that wait for review in more than one pull request', async () => {
      assetRequests.current = [
        createRequest({ branch: 'cms/=assets/aaaa1111' }),
        createRequest({ branch: 'cms/=assets/cccc3333', files: [{ path: 'static/b.png' }] }),
      ];

      await expect(
        saveAssetRequest({
          changes: [...changes, { action: 'create', path: 'static/b.png' }],
          savingAssets: /** @type {any[]} */ ([{ path: 'static/a.png' }, { path: 'static/b.png' }]),
          options,
        }),
      ).rejects.toThrow('The files are waiting for review in more than one pull request.');

      expect(workflow.savePullRequest).not.toHaveBeenCalled();
    });

    test('keeps the SHA of a file the commit does not report', async () => {
      workflow.savePullRequest.mockResolvedValue({
        commit: { sha: 'head2', date: new Date(0), files: {} },
        pullRequest: createRequest({ files: [] }),
      });

      const results = await saveAssetRequest({
        changes,
        savingAssets: [/** @type {any} */ ({ path: 'static/a.png', name: 'a.png', sha: 'old' })],
        options,
      });

      expect(results.savedAssets[0].sha).toBe('old');
    });

    test('adds a metadata change to the pull request that holds the asset', async () => {
      assetRequests.current = [createRequest()];

      await saveAssetRequest({
        changes: /** @type {any[]} */ ([
          { action: 'create', path: '.sveltia/media/static/a.png.json' },
        ]),
        savingAssets: [],
        options,
      });

      expect(workflow.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ branch: BRANCH }),
      );
    });

    test('adds to the pull request of an asset that is still awaiting review', async () => {
      const existing = createRequest();

      assetRequests.current = [existing];

      await saveAssetRequest({ changes, savingAssets, options });

      expect(workflow.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ branch: BRANCH, pullRequest: existing }),
      );

      expect(assetRequests.current).toHaveLength(1);
      expect(assetRequests.current[0].headSHA).toBe('head2');
    });

    test('adds to the pull request that holds only the metadata of the asset', async () => {
      assetRequests.current = [
        createRequest({ files: [{ path: '.sveltia/media/static/a.png.json' }] }),
      ];

      await saveAssetRequest({ changes, savingAssets, options });

      expect(workflow.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ branch: BRANCH }),
      );
    });

    test('starts a new pull request for an asset that no pull request holds', async () => {
      await saveAssetRequest({ changes, savingAssets, options });

      expect(workflow.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ branch: 'cms/=assets/bbbb2222' }),
      );
    });
  });

  describe('publishAssetRequest', () => {
    beforeEach(() => {
      assetRequests.current = [createRequest()];
      workflow.fetchMergeState.mockResolvedValue(createMergeState());
      workflow.updateStatus.mockResolvedValue(createRequest({ status: 'pending_publish' }));
    });

    test('merges the pull request and makes its assets regular ones', async () => {
      const [request] = assetRequests.current;

      await publishAssetRequest(request);

      expect(workflow.updateStatus).toHaveBeenCalledWith(request, 'pending_publish');
      expect(workflow.publish).toHaveBeenCalledWith(expect.objectContaining({ headSHA: 'head1' }));
      expect(assetRequests.current).toEqual([]);
      expect(publishWorkflowAssets).toHaveBeenCalledWith(BRANCH);
      expect(applyMergedAssetMetadata).toHaveBeenCalledWith(
        createMergeState().files,
        request.files,
      );
      expect(forgetDeployments).toHaveBeenCalledWith(['head1']);
      expect(followMergedCommit).toHaveBeenCalledWith('before-merge');
    });

    test('accepts the metadata of an asset the pull request adds, and the removal of its old one', async () => {
      const metadata = '.sveltia/media/static/a.png.json';

      assetRequests.current = [
        createRequest({ files: [{ path: 'static/a.png' }, { path: metadata }] }),
      ];
      workflow.fetchMergeState.mockResolvedValue(
        createMergeState({
          files: [
            { path: 'static/a.png', status: 'modified', mode: '100644' },
            { path: metadata, status: 'added', mode: '100644' },
          ],
        }),
      );

      await publishAssetRequest(assetRequests.current[0]);
      expect(workflow.publish).toHaveBeenCalledTimes(1);

      assetRequests.current = [
        createRequest({ files: [{ path: 'static/a.png' }, { path: metadata }] }),
      ];
      workflow.fetchMergeState.mockResolvedValue(
        createMergeState({
          files: [
            { path: 'static/a.png', status: 'added', mode: '100644' },
            { path: metadata, status: 'removed' },
          ],
        }),
      );

      await publishAssetRequest(assetRequests.current[0]);
      expect(workflow.publish).toHaveBeenCalledTimes(2);
    });

    test('accepts the removal of a listed asset and the changes to the metadata of another', async () => {
      const metadata = '.sveltia/media/static/b.png.json';

      assetRequests.current = [
        createRequest({
          files: [{ path: 'static/b.png', deleted: true }, { path: metadata }],
        }),
      ];
      allAssets.current = /** @type {any[]} */ ([
        { path: 'static/b.png' },
        { path: 'static/c.png' },
      ]);
      focusedAsset.current = /** @type {any} */ ({ path: 'static/b.png' });
      workflow.fetchMergeState.mockResolvedValue(
        createMergeState({
          files: [
            { path: 'static/b.png', status: 'removed' },
            { path: metadata, status: 'modified', mode: '100644' },
          ],
        }),
      );

      await publishAssetRequest(assetRequests.current[0]);

      expect(workflow.publish).toHaveBeenCalledTimes(1);
      expect(allAssets.current).toEqual([{ path: 'static/c.png' }]);
      expect(focusedAsset.current).toBeUndefined();
    });

    test('takes a published deletion off the selection', async () => {
      assetRequests.current = [createRequest({ files: [{ path: 'static/b.png', deleted: true }] })];
      allAssets.current = /** @type {any[]} */ ([{ path: 'static/b.png' }]);
      selectedAssets.current = /** @type {any[]} */ ([
        { path: 'static/b.png' },
        { path: 'static/c.png' },
      ]);
      workflow.fetchMergeState.mockResolvedValue(
        createMergeState({ files: [{ path: 'static/b.png', status: 'removed' }] }),
      );

      await publishAssetRequest(assetRequests.current[0]);

      expect(selectedAssets.current).toEqual([{ path: 'static/c.png' }]);
      selectedAssets.current = [];
    });

    test('keeps the focus on another asset when a deletion is published', async () => {
      assetRequests.current = [createRequest({ files: [{ path: 'static/b.png', deleted: true }] })];
      allAssets.current = /** @type {any[]} */ ([
        { path: 'static/b.png' },
        { path: 'static/c.png' },
      ]);
      focusedAsset.current = /** @type {any} */ ({ path: 'static/c.png' });
      workflow.fetchMergeState.mockResolvedValue(
        createMergeState({ files: [{ path: 'static/b.png', status: 'removed' }] }),
      );

      await publishAssetRequest(assetRequests.current[0]);

      expect(focusedAsset.current).toEqual({ path: 'static/c.png' });
    });

    test('keeps another pull request’s asset when a deletion is published', async () => {
      const other = { branch: 'cms/posts/other', replacedAsset: { path: 'static/b.png' } };

      assetRequests.current = [createRequest({ files: [{ path: 'static/b.png', deleted: true }] })];
      allAssets.current = /** @type {any[]} */ ([{ path: 'static/b.png', workflow: other }]);
      workflow.fetchMergeState.mockResolvedValue(
        createMergeState({ files: [{ path: 'static/b.png', status: 'removed' }] }),
      );

      await publishAssetRequest(assetRequests.current[0]);

      // The published version is gone, so there’s nothing to restore anymore
      expect(allAssets.current).toStrictEqual([
        { path: 'static/b.png', workflow: { branch: 'cms/posts/other' } },
      ]);
    });

    test('refuses to publish a deletion of files that entries use by now', async () => {
      assetRequests.current = [createRequest({ files: [{ path: 'static/b.png', deleted: true }] })];
      allAssets.current = /** @type {any[]} */ ([{ path: 'static/b.png' }]);
      vi.mocked(planAssetDeletion).mockResolvedValueOnce(
        /** @type {any} */ ({ targets: [{ entry: {} }], blockers: [] }),
      );
      workflow.fetchMergeState.mockResolvedValue(
        createMergeState({ files: [{ path: 'static/b.png', status: 'removed' }] }),
      );

      await expect(publishAssetRequest(assetRequests.current[0])).rejects.toThrow(
        'Entries use the files to be deleted.',
      );
      expect(workflow.publish).not.toHaveBeenCalled();

      vi.mocked(planAssetDeletion).mockResolvedValueOnce(
        /** @type {any} */ ({ targets: [], blockers: [{ entry: {} }] }),
      );

      await expect(publishAssetRequest(assetRequests.current[0])).rejects.toThrow(
        'Entries use the files to be deleted.',
      );
    });

    test.each([
      [
        'the removal of a file outside the media folders',
        { path: '.github/workflows/x.yml', status: 'removed' },
      ],
      [
        'the removal of an asset the CMS has not shown',
        { path: 'static/b.png', status: 'removed' },
      ],
      [
        'the metadata of an asset the CMS has not shown',
        { path: '.sveltia/media/static/b.png.json', status: 'added', mode: '100644' },
      ],
    ])('refuses %s', async (_name, file) => {
      assetRequests.current = [
        createRequest({ files: [{ path: 'static/a.png' }, { path: '.github/workflows/x.yml' }] }),
      ];
      workflow.fetchMergeState.mockResolvedValue(
        createMergeState({
          files: [{ path: 'static/a.png', status: 'added', mode: '100644' }, file],
        }),
      );

      await expect(publishAssetRequest(assetRequests.current[0])).rejects.toMatchObject({
        cause: { reason: 'other_changes', paths: [file.path] },
      });
      expect(workflow.publish).not.toHaveBeenCalled();
    });

    test.each([
      [
        'a pull request that is no longer there',
        () => {
          assetRequests.current = [];
        },
      ],
      [
        'a version the user has not reviewed',
        () => {
          assetRequests.current[0].headSHA = 'other';
        },
      ],
    ])('refuses %s', async (_name, change) => {
      const request = assetRequests.current[0];

      change();

      await expect(publishAssetRequest(request)).rejects.toMatchObject({
        message: PUBLISH_REFUSED,
        cause: { reason: 'entry_changed' },
      });
      expect(workflow.publish).not.toHaveBeenCalled();
    });

    test('refuses a branch that has moved on since', async () => {
      workflow.fetchMergeState.mockResolvedValue(createMergeState({ headSHA: 'head9' }));

      await expect(publishAssetRequest(assetRequests.current[0])).rejects.toMatchObject({
        cause: { reason: 'entry_changed' },
      });
    });

    test('refuses a pull request it cannot account for', async () => {
      const request = assetRequests.current[0];

      workflow.fetchMergeState.mockResolvedValue(createMergeState({ complete: false }));
      await expect(publishAssetRequest(request)).rejects.toMatchObject({
        cause: { reason: 'other_changes', paths: [] },
      });

      workflow.fetchMergeState.mockResolvedValue(createMergeState({ onConfiguredBranches: false }));
      await expect(publishAssetRequest(request)).rejects.toMatchObject({
        cause: { reason: 'other_changes' },
      });
    });

    test.each([
      ['a file the CMS has not shown', { path: 'static/b.png', status: 'added', mode: '100644' }],
      ['a renamed file', { path: 'static/a.png', status: 'renamed', mode: '100644' }],
      ['a file in the CMS folder', { path: 'admin/a.png', status: 'added', mode: '100644' }],
      [
        'a file outside the media folders',
        { path: '.github/workflows/x.yml', status: 'added', mode: '100644' },
      ],
      ['a symbolic link', { path: 'static/a.png', status: 'added', mode: '120000' }],
    ])('refuses %s', async (_name, file) => {
      assetRequests.current = [
        createRequest({
          files: [
            { path: 'static/a.png' },
            { path: 'admin/a.png' },
            { path: '.github/workflows/x.yml' },
          ],
        }),
      ];
      workflow.fetchMergeState.mockResolvedValue(createMergeState({ files: [file] }));

      await expect(publishAssetRequest(assetRequests.current[0])).rejects.toMatchObject({
        cause: { reason: 'other_changes', paths: [file.path] },
      });
      expect(workflow.publish).not.toHaveBeenCalled();
    });
  });

  describe('moveAssetRequest', () => {
    test('updates the status of the pull request, keeping what was saved meanwhile', async () => {
      const request = createRequest();

      assetRequests.current = [request];
      workflow.updateStatus.mockImplementation(async () => {
        assetRequests.current = [
          { ...request, headSHA: 'head2', files: [{ path: 'static/z.png' }] },
        ];

        return { ...request, status: 'pending_review' };
      });

      await moveAssetRequest(request, 'pending_review');

      expect(workflow.updateStatus).toHaveBeenCalledWith(request, 'pending_review');

      expect(assetRequests.current).toEqual([
        expect.objectContaining({
          status: 'pending_review',
          headSHA: 'head2',
          files: [{ path: 'static/z.png' }],
        }),
      ]);
    });

    test('doesn’t add back a request removed meanwhile', async () => {
      const request = createRequest();

      assetRequests.current = [request];
      workflow.updateStatus.mockImplementation(async () => {
        assetRequests.current = [];

        return { ...request, status: 'pending_review' };
      });

      await moveAssetRequest(request, 'pending_review');

      expect(assetRequests.current).toEqual([]);
    });

    test('withdraws the approval when taken back from the ready stage', async () => {
      const request = createRequest({ status: 'pending_publish' });

      assetRequests.current = [request];
      workflow.updateStatus.mockImplementation(async (_request, status) => ({
        ...request,
        status,
      }));

      await moveAssetRequest(request, 'pending_publish');
      expect(recordApproval).not.toHaveBeenCalled();
      expect(withdrawRecordedApproval).not.toHaveBeenCalled();

      await moveAssetRequest(request, 'draft');
      expect(withdrawRecordedApproval).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ branch: BRANCH }),
        { skipReviewReload: undefined },
      );

      await moveAssetRequest(request, 'pending_review');
      expect(withdrawRecordedApproval).toHaveBeenCalledOnce();
      expect(recordApproval).not.toHaveBeenCalled();
    });

    test('approves the files moved to the ready stage, once verified', async () => {
      const request = createRequest({ status: 'pending_review' });
      const verified = vi.fn();

      assetRequests.current = [request];
      workflow.fetchMergeState.mockResolvedValue(createMergeState());
      vi.mocked(verifyBeforeApproval).mockImplementationOnce(async (_request, verify) => {
        await verify();
        expect(workflow.updateStatus).not.toHaveBeenCalled();

        return verified;
      });
      workflow.updateStatus.mockResolvedValue({
        ...request,
        status: 'pending_publish',
        headSHA: 'newer',
      });

      await moveAssetRequest(request, 'pending_publish', { reviewBody: 'Good' });

      expect(workflow.fetchMergeState).toHaveBeenCalledWith(request);
      expect(recordApproval).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ branch: BRANCH, headSHA: 'head1', status: 'pending_publish' }),
        { verify: verified, body: 'Good', skipReviewReload: undefined },
      );
    });

    test('leaves the files where they are when the approval would be refused', async () => {
      const request = createRequest({ status: 'pending_review' });

      assetRequests.current = [request];
      workflow.fetchMergeState.mockResolvedValue(createMergeState({ headSHA: 'pushed' }));
      vi.mocked(verifyBeforeApproval).mockImplementationOnce(async (_request, verify) => {
        await verify();

        return async () => undefined;
      });

      await expect(moveAssetRequest(request, 'pending_publish')).rejects.toThrow(PUBLISH_REFUSED);
      // Another version than the one shown isn’t even looked at
      await expect(
        moveAssetRequest({ ...request, headSHA: 'old' }, 'pending_publish'),
      ).rejects.toThrow(PUBLISH_REFUSED);

      expect(verifyBeforeApproval).toHaveBeenCalledOnce();
      expect(workflow.updateStatus).not.toHaveBeenCalled();
      expect(assetRequests.current).toEqual([request]);
      expect(recordApproval).not.toHaveBeenCalled();
    });

    test('refuses a pull request that is no longer there', async () => {
      await expect(moveAssetRequest(createRequest(), 'pending_review')).rejects.toMatchObject({
        cause: { reason: 'entry_changed' },
      });
    });
  });

  describe('getOwnAssetRequests', () => {
    test('leaves out entries and pull requests from forks', () => {
      const own = createRequest();

      expect(
        getOwnAssetRequests([
          own,
          createRequest({ branch: 'cms/posts/hello' }),
          createRequest({ branch: 'cms/=assets/forked', fork: { owner: 'x', repo: 'y' } }),
        ]),
      ).toEqual([own]);
    });

    test('leaves out the pull requests of another base branch', async () => {
      const { branchSelection } = await import('$lib/services/backends/branch-selection');
      const own = createRequest({ branch: 'cms/=assets/aaaa1111' });

      expect(
        getOwnAssetRequests([own, createRequest({ branch: 'cms/=staging/=assets/bbbb2222' })]),
      ).toEqual([own]);

      branchSelection.current = { branch: 'staging', overridden: true };

      const staging = createRequest({ branch: 'cms/=staging/=assets/bbbb2222' });

      expect(getOwnAssetRequests([own, staging])).toEqual([staging]);
      branchSelection.current = { branch: undefined, overridden: false };
    });
  });

  describe('permission and stage', () => {
    beforeEach(() => {
      assetRequests.current = [createRequest()];
      workflow.fetchMergeState.mockResolvedValue(createMergeState());
    });

    test('refuses to publish a pull request that is not in the last stage any more', async () => {
      vi.mocked(canPublishAssetRequest).mockReturnValueOnce(false);

      await expect(publishAssetRequest(assetRequests.current[0])).rejects.toThrow(
        'The action is not allowed now.',
      );
      expect(workflow.publish).not.toHaveBeenCalled();
    });

    test('refuses to publish, move or discard without permission', async () => {
      const [request] = assetRequests.current;

      vi.mocked(canManageAssetRequest).mockReturnValue(false);

      await expect(publishAssetRequest(request)).rejects.toThrow('not allowed');
      await expect(moveAssetRequest(request, 'pending_review')).rejects.toThrow('not allowed');
      await expect(discardAssetRequest(request)).rejects.toThrow('not allowed');
      expect(workflow.updateStatus).not.toHaveBeenCalled();
      expect(workflow.discard).not.toHaveBeenCalled();
      vi.mocked(canManageAssetRequest).mockReturnValue(true);
    });
  });

  describe('discardAssetRequest', () => {
    test('closes the pull request and takes its assets off the list', async () => {
      const request = createRequest();

      assetRequests.current = [request];

      await discardAssetRequest(request);

      expect(workflow.discard).toHaveBeenCalledWith(request);
      expect(assetRequests.current).toEqual([]);
      expect(removeWorkflowAssets).toHaveBeenCalledWith(BRANCH);
      expect(forgetDeployments).toHaveBeenCalledWith(['head1']);
    });
  });

  describe('syncAssetRequests', () => {
    test('keeps the asset pull requests and drops the assets of the ones that have gone', () => {
      assetRequests.current = [createRequest(), createRequest({ branch: 'cms/=assets/gone' })];

      const open = [
        createRequest({ headSHA: 'head3' }),
        createRequest({ branch: 'cms/posts/hello' }),
        createRequest({ branch: 'cms/=assets/forked', fork: { owner: 'x', repo: 'y' } }),
      ];

      syncAssetRequests(open);

      expect(assetRequests.current).toEqual([open[0]]);
      expect(removeWorkflowAssets).toHaveBeenCalledTimes(1);
      expect(removeWorkflowAssets).toHaveBeenCalledWith('cms/=assets/gone');
    });
  });

  describe('syncAssetRequests while a request is on its way', () => {
    test('keeps a pull request saved in this tab meanwhile, and its assets', () => {
      const before = [createRequest({ branch: 'cms/=assets/old1' })];
      const saved = createRequest({ branch: 'cms/=assets/new1' });

      assetRequests.current = [...before, saved];

      syncAssetRequests([], before);

      expect(assetRequests.current).toEqual([saved]);
      expect(removeWorkflowAssets).toHaveBeenCalledTimes(1);
      expect(removeWorkflowAssets).toHaveBeenCalledWith('cms/=assets/old1');
    });

    test('keeps the version of a pull request saved again in this tab meanwhile', () => {
      const before = [createRequest()];
      const saved = createRequest({ headSHA: 'head2' });

      assetRequests.current = [saved];

      syncAssetRequests([createRequest({ headSHA: 'head1' })], before);

      expect(assetRequests.current).toEqual([saved]);
    });
  });

  describe('syncAssetRequests after a local publish or discard', () => {
    test('does not bring back a pull request removed in this tab meanwhile', () => {
      const request = createRequest();

      assetRequests.current = [];

      const taken = syncAssetRequests([request], [request]);

      expect(assetRequests.current).toEqual([]);
      expect(taken.size).toBe(0);
    });

    test('reports only the pull requests that have changed', () => {
      const same = createRequest({ branch: 'cms/=assets/same1111', headSHA: 'a' });
      const changed = createRequest({ branch: 'cms/=assets/chng2222', headSHA: 'b' });
      const added = createRequest({ branch: 'cms/=assets/addd3333', headSHA: 'c' });

      assetRequests.current = [same, changed];

      const taken = syncAssetRequests(
        [same, { ...changed, headSHA: 'b2' }, added],
        [same, changed],
      );

      expect([...taken]).toEqual(['cms/=assets/chng2222', 'cms/=assets/addd3333']);
    });
  });

  describe('hasGoneAssetRequest', () => {
    test('tells whether a known asset pull request is no longer open', () => {
      assetRequests.current = [createRequest()];

      expect(hasGoneAssetRequest([createRequest()])).toBe(false);
      expect(hasGoneAssetRequest([createRequest({ branch: 'cms/posts/hello' })])).toBe(true);
      expect(hasGoneAssetRequest([], [])).toBe(false);
    });
  });
});
