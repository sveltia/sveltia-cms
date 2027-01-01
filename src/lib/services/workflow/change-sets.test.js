// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { callEventHooks } from '$lib/services/api/events';
import { getAssetFoldersByPath } from '$lib/services/assets/folders';
import { isInCmsFolder } from '$lib/services/assets/reserved';
import { backend } from '$lib/services/backends';
import { mergeLockedBranch } from '$lib/services/backends/branch-access';
import { changeSet } from '$lib/services/backends/branch-selection';
import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfig } from '$lib/services/config';
import { getPrivateConfigFile } from '$lib/services/config/private-path';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { findUnshownFilePaths } from '$lib/services/workflow/change-set-content';
import {
  changeSetRequests,
  getChangeSetName,
  resetSeenHeads,
  reviewedHead,
  saveChangeSetCommit,
  saveChangeSetName,
} from '$lib/services/workflow/change-set-state';
import {
  canDiscardChangeSet,
  canPublishChangeSet,
  canReviewChangeSetExternally,
  createChangeSet,
  createChangeSetId,
  discardChangeSet,
  getChangeSetContents,
  isChangeSetReviewedExternally,
  moveChangeSet,
  publishChangeSet,
  recoverChangeSetRequest,
  syncChangeSetRequest,
  verifyChangeSet,
} from '$lib/services/workflow/change-sets';
import { reloadUnpublishedEntries } from '$lib/services/workflow/load';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { getWorkflowService } from '$lib/services/workflow/service';
import {
  recordApproval,
  verifyBeforeApproval,
  withdrawRecordedApproval,
} from '$lib/services/workflow/status';

const BRANCH = 'cms/=changes/spring-3f2a9c';

const workflow = vi.hoisted(() => ({
  createBranch: vi.fn(),
  openRequest: vi.fn(),
  deleteBranch: vi.fn(),
  updateStatus: vi.fn(),
  fetchMergeState: vi.fn(),
  publish: vi.fn(),
  discard: vi.fn(),
  fetchBranchHead: vi.fn(),
  savePullRequest: vi.fn(),
}));

vi.mock('$lib/services/backends', () => ({
  backend: { current: { repository: { branch: 'cms/=changes/a', baseBranch: 'main' } } },
}));
vi.mock('$lib/services/contents/file/process', () => ({
  prepareEntries: vi.fn(async ([{ text, path }]) => ({
    entries: JSON.parse(text).map((/** @type {any} */ content) => ({
      locales: { _default: { path, content } },
    })),
    errors: [],
  })),
}));
vi.mock('@sveltia/utils/crypto', () => ({ generateUUID: vi.fn(() => '3f2a9c00') }));
vi.mock('$lib/services/api/events', () => ({ callEventHooks: vi.fn() }));
vi.mock('$lib/services/backends/save', () => ({ saveChanges: vi.fn() }));
vi.mock('$lib/services/contents/draft/save/file-changes', () => ({ resolveCacheDB: vi.fn() }));
vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  isCollectionIndexFile: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/entry/changes', () => ({
  createSyntheticDraft: vi.fn(() => ({})),
  buildEntryUpdateChanges: vi.fn(async ({ entry }) =>
    Object.values(entry.locales).map((/** @type {any} */ { path }) => ({
      action: 'update',
      path,
      data: 'new',
    })),
  ),
}));
vi.mock('$lib/services/assets/folders', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getAssetFoldersByPath: vi.fn(() => []),
}));
vi.mock('$lib/services/assets/reserved', () => ({
  isInCmsFolder: vi.fn((path) => String(path).startsWith('admin/')),
}));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/config/init', () => ({ getPublicRawConfig: vi.fn() }));
vi.mock('$lib/services/config/private-path', () => ({ getPrivateConfigFile: vi.fn() }));
vi.mock('$lib/services/contents', () => ({
  allEntries: { current: [] },
  allEntryFolders: { current: [] },
}));
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
  matchesCollectionFilter: vi.fn(),
}));
vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFile: vi.fn() }));
vi.mock('$lib/services/contents/editor/route', () => ({
  getEntryEditorPath: vi.fn((collectionName, name) => `/${collectionName}/${name}`),
}));
vi.mock('$lib/services/contents/entry/summary', () => ({
  getEntrySummary: vi.fn((_collection, entry) => entry.id),
}));
vi.mock('$lib/services/contents/entry/paths', () => ({
  getEntryPaths: vi.fn((entry) => entry.paths),
}));
vi.mock('$lib/services/contents/folders', () => ({ getEntryFoldersByPath: vi.fn(() => []) }));
vi.mock('$lib/services/workflow', () => ({
  canMergePullRequest: vi.fn((request) => request.canMerge !== false),
}));
vi.mock('$lib/services/workflow/change-set-content', () => ({
  findUnshownFilePaths: vi.fn(async () => []),
}));
vi.mock('$lib/services/workflow/branch', async (importOriginal) => ({
  truncateSlugBytes: /** @type {any} */ (await importOriginal()).truncateSlugBytes,
  getChangeSetBranchName: vi.fn((id) => `cms/=changes/${id}`),
}));
vi.mock('$lib/services/workflow/load', () => ({ reloadUnpublishedEntries: vi.fn() }));
vi.mock('$lib/services/workflow/service', () => ({
  getWorkflowService: vi.fn(() => workflow),
}));
vi.mock('$lib/services/workflow/status', () => ({
  recordApproval: vi.fn(),
  withdrawRecordedApproval: vi.fn(),
  verifyBeforeApproval: vi.fn(),
}));
vi.mock('$lib/services/workflow/stages', async (importOriginal) => ({
  getCollectionPublishModeOptions: /** @type {any} */ (await importOriginal())
    .getCollectionPublishModeOptions,
  getWorkflowStages: vi.fn(() => ['draft', 'pending_review', 'pending_publish']),
  resolveStage: vi.fn((status) => status),
}));
vi.mock('$lib/services/workflow/merge-rules', async (importOriginal) => ({
  ...(await importOriginal()),
  isAssetUpload: vi.fn(({ mode }) => mode === '100644'),
}));
vi.mock('$lib/services/workflow/verify', async (importOriginal) => ({
  ...(await importOriginal()),
  classifyPath: vi.fn((path) => (path.startsWith('content/') ? { type: 'entry' } : undefined)),
}));

/**
 * Build a pull request.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} Pull request.
 */
const createRequest = (props) => ({
  number: 1,
  title: 'Spring',
  branch: BRANCH,
  status: 'pending_publish',
  headSHA: 'aaa',
  files: [{ path: 'content/a.md' }],
  ...props,
});

/**
 * Build a merge state matching {@link createRequest}.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} Merge state.
 */
const createState = (props) => ({
  onConfiguredBranches: true,
  complete: true,
  headSHA: 'aaa',
  files: [{ path: 'content/a.md', status: 'modified', mode: '100644' }],
  ...props,
});

const assign = vi.fn();

beforeEach(() => {
  vi.mocked(verifyBeforeApproval).mockResolvedValue(async () => undefined);
  vi.stubGlobal('location', { href: 'https://example.com/admin/', search: '', assign });
  changeSet.current = { id: 'spring-3f2a9c', branch: BRANCH };
  changeSetRequests.current = [];
  reviewedHead.current = undefined;
  mergeLockedBranch.current = undefined;
  cmsConfig.current = undefined;
  localStorage.clear();
});

describe('createChangeSetId()', () => {
  test('makes a slug with a suffix', () => {
    expect(createChangeSetId('  Spring Launch! ')).toBe('spring-launch-3f2a9c');
    expect(createChangeSetId('春の更新')).toBe('春の更新-3f2a9c');
    expect(createChangeSetId('!!!')).toBe('changes-3f2a9c');
  });
});

describe('createChangeSet()', () => {
  test('creates the branch, remembers the name and opens the set', async () => {
    await createChangeSet(' Spring Launch ');

    expect(workflow.createBranch).toHaveBeenCalledWith('cms/=changes/spring-launch-3f2a9c');
    expect(getChangeSetName('cms/=changes/spring-launch-3f2a9c')).toBe('Spring Launch');
    expect(assign).toHaveBeenCalledWith(expect.stringContaining('changes=spring-launch-3f2a9c'));
  });

  test('keeps a name short enough for the title of a pull request', async () => {
    await createChangeSet('a'.repeat(300));

    const [[branch]] = workflow.createBranch.mock.calls;

    expect(getChangeSetName(branch)).toHaveLength(200);
  });
});

describe('getChangeSetName()', () => {
  test('prefers the pull request title, then the saved name, then the ID', () => {
    expect(getChangeSetName(BRANCH)).toBe('spring-3f2a9c');
    changeSetRequests.current = [createRequest({ title: 'Title' })];
    expect(getChangeSetName(BRANCH)).toBe('Title');
  });
});

describe('syncChangeSetRequest()', () => {
  const commit = /** @type {any} */ ({ sha: 'bbb' });

  test('does nothing outside a change set', async () => {
    changeSet.current = undefined;
    await syncChangeSetRequest(commit);
    expect(workflow.openRequest).not.toHaveBeenCalled();
    expect(reloadUnpublishedEntries).not.toHaveBeenCalled();
  });

  test('opens the pull request after the first commit', async () => {
    workflow.openRequest.mockResolvedValue(createRequest({ headSHA: undefined }));
    changeSetRequests.current = [createRequest({ branch: 'cms/=changes/other' })];
    await syncChangeSetRequest(commit);

    expect(workflow.openRequest).toHaveBeenCalledWith({ branch: BRANCH, title: 'spring-3f2a9c' });
    expect(changeSetRequests.current).toHaveLength(2);
    expect(changeSetRequests.current[1].headSHA).toBe('bbb');
    expect(reloadUnpublishedEntries).toHaveBeenCalledWith({ fresh: true });
  });

  test('only reloads when the pull request is open', async () => {
    changeSetRequests.current = [createRequest()];
    await syncChangeSetRequest(commit);

    expect(workflow.openRequest).not.toHaveBeenCalled();
    expect(reloadUnpublishedEntries).toHaveBeenCalled();
  });
});

describe('recoverChangeSetRequest()', () => {
  test('opens the pull request for a branch with commits and none open', async () => {
    workflow.fetchBranchHead.mockImplementation(async (branch) =>
      branch === 'main' ? 'base' : 'ahead',
    );
    workflow.openRequest.mockResolvedValue(createRequest());
    saveChangeSetCommit(BRANCH);
    await recoverChangeSetRequest();

    expect(workflow.openRequest).toHaveBeenCalled();
    expect(changeSetRequests.current[0].headSHA).toBe('ahead');
  });

  test('leaves a branch without commits alone', async () => {
    workflow.fetchBranchHead.mockResolvedValue('base');
    saveChangeSetCommit(BRANCH);
    await recoverChangeSetRequest();

    expect(workflow.openRequest).not.toHaveBeenCalled();
  });

  test('leaves a branch alone that hasn’t been committed to here', async () => {
    await recoverChangeSetRequest();

    expect(workflow.fetchBranchHead).not.toHaveBeenCalled();
  });

  test('does nothing with a pull request open, or outside a change set', async () => {
    saveChangeSetCommit(BRANCH);
    changeSetRequests.current = [createRequest()];
    await recoverChangeSetRequest();
    changeSet.current = undefined;
    await recoverChangeSetRequest();

    expect(workflow.fetchBranchHead).not.toHaveBeenCalled();
  });
});

describe('stages', () => {
  test('publishes from the last stage, or with direct publishing', () => {
    expect(canPublishChangeSet(createRequest())).toBe(true);
    expect(canPublishChangeSet(createRequest({ status: 'draft' }))).toBe(false);

    // @ts-ignore Partial configuration
    cmsConfig.current = { publish_mode: { type: 'editorial_workflow', direct_publish: true } };
    expect(canPublishChangeSet(createRequest({ status: 'draft' }))).toBe(true);
  });

  test('respects the restrictions of the collections changed', () => {
    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'legal' }]),
    );
    // A folder of a collection no longer configured restricts nothing
    vi.mocked(getCollection).mockReturnValue(undefined);
    expect(canPublishChangeSet(createRequest())).toBe(true);
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ publish: false }));
    expect(canPublishChangeSet(createRequest())).toBe(false);
    // Moving a file out of such a collection changes it too
    vi.mocked(getEntryFoldersByPath).mockImplementation(
      (path) => /** @type {any} */ (path === 'legal/a.md' ? [{ collectionName: 'legal' }] : []),
    );
    expect(
      canPublishChangeSet(
        createRequest({ files: [{ path: 'content/a.md', previousPath: 'legal/a.md' }] }),
      ),
    ).toBe(false);
    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'legal' }]),
    );

    // @ts-ignore Partial configuration
    cmsConfig.current = { publish_mode: { type: 'editorial_workflow', direct_publish: true } };
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        publish_mode: { type: 'editorial_workflow', direct_publish: false },
      }),
    );
    expect(canPublishChangeSet(createRequest({ status: 'draft' }))).toBe(false);
    expect(canPublishChangeSet(createRequest())).toBe(true);
    vi.mocked(getCollection).mockReset();
    vi.mocked(getEntryFoldersByPath).mockReset();
  });

  test('does not publish when the user can’t merge', () => {
    expect(canPublishChangeSet(createRequest({ canMerge: false }))).toBe(false);
    mergeLockedBranch.current = 'main';
    expect(canPublishChangeSet(createRequest())).toBe(false);
  });
});

describe('external review', () => {
  const external = /** @type {any} */ ({
    publish_mode: { type: 'editorial_workflow', external_review: true },
  });

  const url = 'https://example.com/pull/1';

  test('applies with the site-level option, which stops publishing', async () => {
    cmsConfig.current = external;

    expect(isChangeSetReviewedExternally()).toBe(true);
    expect(isChangeSetReviewedExternally(createRequest())).toBe(true);
    expect(canPublishChangeSet(createRequest())).toBe(false);
    await expect(publishChangeSet(createRequest())).rejects.toThrow(
      'A change set reviewed externally cannot be published from the CMS.',
    );
    expect(workflow.fetchMergeState).not.toHaveBeenCalled();
    expect(callEventHooks).not.toHaveBeenCalled();
    expect(workflow.updateStatus).not.toHaveBeenCalled();
    expect(workflow.publish).not.toHaveBeenCalled();
  });

  test('applies when any collection changed has the option', () => {
    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'legal' }]),
    );
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        publish_mode: { type: 'editorial_workflow', external_review: true },
      }),
    );

    expect(isChangeSetReviewedExternally(createRequest())).toBe(true);
    expect(isChangeSetReviewedExternally()).toBe(false);
    expect(canPublishChangeSet(createRequest())).toBe(false);

    vi.mocked(getCollection).mockReset();
    vi.mocked(getEntryFoldersByPath).mockReset();
  });

  test('applies when any collection whose assets are changed has the option', () => {
    vi.mocked(getAssetFoldersByPath).mockImplementation((path) =>
      path.startsWith('static/legal/')
        ? /** @type {any} */ ([{ collectionName: 'legal' }, { collectionName: undefined }])
        : [],
    );
    vi.mocked(getCollection).mockReturnValue(external);

    const request = createRequest({
      url,
      files: [{ path: 'static/new.pdf', previousPath: 'static/legal/old.pdf' }],
    });

    expect(isChangeSetReviewedExternally(request)).toBe(true);
    expect(canPublishChangeSet(request)).toBe(false);
    expect(canReviewChangeSetExternally(request)).toBe(true);
    expect(isChangeSetReviewedExternally(createRequest({ files: [{ path: 'a.pdf' }] }))).toBe(
      false,
    );

    vi.mocked(getCollection).mockReset();
    vi.mocked(getAssetFoldersByPath).mockReset().mockReturnValue([]);
  });

  test('looks the collections up again once the entries or the files are replaced', () => {
    vi.mocked(getCollection).mockReturnValue(external);

    const request = createRequest({ files: [{ path: 'content/a.md' }] });

    expect(isChangeSetReviewedExternally(request)).toBe(false);

    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'legal' }]),
    );

    // The file list is the same, even with another status
    expect(isChangeSetReviewedExternally({ ...request, status: 'draft' })).toBe(false);

    expect(isChangeSetReviewedExternally({ ...request, files: [...request.files] })).toBe(true);
    allEntries.current = [];
    expect(isChangeSetReviewedExternally(request)).toBe(true);

    vi.mocked(getCollection).mockReset();
    vi.mocked(getEntryFoldersByPath).mockReset().mockReturnValue([]);
  });

  test('links to an open pull request past the drafting stage', () => {
    expect(canReviewChangeSetExternally(createRequest({ url }))).toBe(false);

    cmsConfig.current = external;

    expect(canReviewChangeSetExternally()).toBe(false);
    expect(canReviewChangeSetExternally(createRequest())).toBe(false);
    expect(canReviewChangeSetExternally(createRequest({ url }))).toBe(true);
    expect(canReviewChangeSetExternally(createRequest({ url, status: 'draft' }))).toBe(false);
    expect(canReviewChangeSetExternally(createRequest({ url, closed: true }))).toBe(false);
  });
});

describe('moveChangeSet()', () => {
  test('approves a set moved to ready, keeping its files', async () => {
    const request = createRequest({ status: 'draft' });
    const other = createRequest({ branch: 'cms/=changes/other' });

    changeSetRequests.current = [request, other];
    workflow.updateStatus.mockResolvedValue({ ...request, files: [] });
    await moveChangeSet(request, 'pending_publish');

    expect(changeSetRequests.current[0].status).toBe('pending_publish');
    expect(changeSetRequests.current[0].files).toEqual(request.files);
    expect(changeSetRequests.current[1]).toBe(other);
    expect(recordApproval).toHaveBeenCalledWith(expect.anything(), {
      verify: expect.any(Function),
      body: undefined,
      skipReviewReload: undefined,
    });
  });

  test('keeps what was saved while the stage was being changed', async () => {
    const request = createRequest({ status: 'draft' });
    const saved = { ...request, headSHA: 'bbb', files: [{ path: 'content/b.md' }] };

    changeSetRequests.current = [request];
    workflow.updateStatus.mockImplementation(async () => {
      changeSetRequests.current = [saved];

      return { ...request, number: 2 };
    });

    const moved = await moveChangeSet(request, 'pending_review');

    expect(changeSetRequests.current).toEqual([{ ...saved, number: 2, status: 'pending_review' }]);
    // What is acted on stays at the head the user has seen
    expect(moved.headSHA).toBe('aaa');
    expect(moved.files).toEqual(request.files);
  });

  test('doesn’t add back a set removed while the stage was being changed', async () => {
    const request = createRequest({ status: 'draft' });

    changeSetRequests.current = [request];
    workflow.updateStatus.mockImplementation(async () => {
      changeSetRequests.current = [];

      return request;
    });
    await moveChangeSet(request, 'pending_review');

    expect(changeSetRequests.current).toEqual([]);
  });

  test('withdraws the approval of a set taken back', async () => {
    const request = createRequest();

    workflow.updateStatus.mockResolvedValue(request);
    await moveChangeSet(request, 'draft');
    expect(withdrawRecordedApproval).toHaveBeenCalledWith(expect.anything(), {
      skipReviewReload: undefined,
    });
  });

  test('reviews nothing between the earlier stages', async () => {
    const request = createRequest({ status: 'draft' });

    workflow.updateStatus.mockResolvedValue(request);
    await moveChangeSet(request, 'pending_review');
    expect(recordApproval).not.toHaveBeenCalled();
    expect(withdrawRecordedApproval).not.toHaveBeenCalled();
  });
});

describe('moveChangeSet() approval', () => {
  const approve = vi.fn();

  beforeEach(async () => {
    const actual = /** @type {any} */ (await vi.importActual('$lib/services/workflow/status'));

    vi.mocked(recordApproval).mockImplementation(actual.recordApproval);
    vi.mocked(withdrawRecordedApproval).mockImplementation(actual.withdrawRecordedApproval);
    vi.mocked(verifyBeforeApproval).mockImplementation(actual.verifyBeforeApproval);
    Object.assign(workflow, { approve });
    workflow.updateStatus.mockResolvedValue({ headSHA: 'zzz' });
    workflow.fetchMergeState.mockResolvedValue(createState());
  });

  afterEach(() => {
    vi.mocked(recordApproval).mockReset();
    vi.mocked(withdrawRecordedApproval).mockReset();
  });

  const request = createRequest({ status: 'pending_review' });

  test('approves a clean set at the head the user has seen', async () => {
    await moveChangeSet(request, 'pending_publish');

    expect(approve).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ headSHA: 'aaa' }));
  });

  test('approves with the text of the review', async () => {
    await moveChangeSet(request, 'pending_publish', { reviewBody: 'Good' });

    expect(approve).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'Good');
  });

  test('doesn’t approve a set changing a file the CMS doesn’t show', async () => {
    workflow.fetchMergeState.mockResolvedValue(
      createState({
        files: [
          { path: 'content/a.md', status: 'modified', mode: '100644' },
          { path: '.github/workflows/x.yml', status: 'added', mode: '100644' },
        ],
      }),
    );
    changeSetRequests.current = [request];

    await expect(moveChangeSet(request, 'pending_publish')).rejects.toMatchObject({
      message: PUBLISH_REFUSED,
      cause: { reason: 'other_changes' },
    });
    expect(approve).not.toHaveBeenCalled();
    // The set stays where it was
    expect(workflow.updateStatus).not.toHaveBeenCalled();
    expect(changeSetRequests.current[0].status).toBe('pending_review');
  });

  test('doesn’t approve a set whose branch has moved on', async () => {
    workflow.fetchMergeState.mockResolvedValue(createState({ headSHA: 'bbb' }));

    await expect(moveChangeSet(request, 'pending_publish')).rejects.toMatchObject({
      cause: { reason: 'entry_changed' },
    });
    expect(approve).not.toHaveBeenCalled();
  });

  test('verifies nothing when withdrawing an approval', async () => {
    Object.assign(workflow, { withdrawApproval: vi.fn() });
    await moveChangeSet(createRequest(), 'draft');

    expect(workflow.fetchMergeState).not.toHaveBeenCalled();
  });
});

describe('verifyChangeSet()', () => {
  test('accepts the files the CMS has listed', async () => {
    await expect(verifyChangeSet(createRequest(), createState())).resolves.toBeUndefined();
  });

  test('accepts a removal and a rename of listed files', async () => {
    const request = createRequest({ files: [{ path: 'content/a.md' }, { path: 'content/b.md' }] });

    const state = createState({
      files: [
        { path: 'content/a.md', status: 'removed' },
        { path: 'content/b.md', previousPath: 'content/c.md', status: 'renamed', mode: '100644' },
      ],
    });

    await expect(verifyChangeSet(request, state)).resolves.toBeUndefined();
  });

  test.each([
    [{ onConfiguredBranches: false }, 'other_changes'],
    [{ complete: false }, 'other_changes'],
    [{ headSHA: 'zzz' }, 'entry_changed'],
    [{ files: [{ path: 'content/z.md', status: 'added', mode: '100644' }] }, 'other_changes'],
    [{ files: [{ path: 'content/a.md', status: 'modified', mode: '120000' }] }, 'other_changes'],
    [
      {
        files: [
          {
            path: 'content/a.md',
            previousPath: 'ci.yml',
            status: 'renamed',
            mode: '100644',
          },
        ],
      },
      'other_changes',
    ],
  ])('refuses %o', async (props, reason) => {
    await expect(verifyChangeSet(createRequest(), createState(props))).rejects.toThrow(
      expect.objectContaining({
        message: PUBLISH_REFUSED,
        cause: expect.objectContaining({ reason }),
      }),
    );
  });

  test('refuses files that are not content, or in the CMS folder', async () => {
    await Promise.all(
      ['ci.yml', 'admin/a.js'].map(async (path) => {
        const request = createRequest({ files: [{ path }] });
        const state = createState({ files: [{ path, status: 'added', mode: '100644' }] });

        await expect(verifyChangeSet(request, state)).rejects.toThrow(PUBLISH_REFUSED);
      }),
    );
  });

  test('accepts entry template files, and nothing else in their folder', async () => {
    /**
     * Verify a set changing the file at the given path.
     * @param {string} path File path.
     * @param {string} [mode] File mode.
     * @returns {Promise<void>}
     */
    const verify = (path, mode = '100644') =>
      verifyChangeSet(
        createRequest({ files: [{ path }] }),
        createState({ files: [{ path, status: 'added', mode }] }),
      );

    await expect(verify('.sveltia/templates/posts/rfc.json')).resolves.toBeUndefined();

    await Promise.all(
      [
        '.sveltia/templates/posts/rfc.js',
        '.sveltia/templates/posts/a/rfc.json',
        '.sveltia/templates/rfc.json',
        '.sveltia/templates/posts/.gitattributes',
      ].map(async (path) => {
        await expect(verify(path)).rejects.toThrow(PUBLISH_REFUSED);
      }),
    );

    // The CMS folder is still off limits
    vi.mocked(isInCmsFolder).mockReturnValueOnce(true);
    await expect(verify('.sveltia/templates/admin/config.json')).rejects.toThrow(PUBLISH_REFUSED);

    // Nor a symbolic link
    await expect(verify('.sveltia/templates/posts/rfc.json', '120000')).rejects.toThrow(
      PUBLISH_REFUSED,
    );
  });

  test('refuses a change to the private config file', async () => {
    vi.mocked(getPrivateConfigFile).mockReturnValue({ path: 'content/a.md', type: 'text/yaml' });

    await expect(verifyChangeSet(createRequest(), createState())).rejects.toThrow(PUBLISH_REFUSED);

    // Nor move it
    const moved = createState({
      files: [{ path: 'content/a.md', previousPath: 'content/b.md', mode: '100644' }],
    });

    vi.mocked(getPrivateConfigFile).mockReturnValue({ path: 'content/b.md', type: 'text/yaml' });
    await expect(verifyChangeSet(createRequest(), moved)).rejects.toThrow(PUBLISH_REFUSED);
    vi.mocked(getPrivateConfigFile).mockReset();
  });

  test('refuses a file moved out of the CMS folder', async () => {
    const request = createRequest({ files: [{ path: 'content/a.md' }] });

    const state = createState({
      files: [
        {
          path: 'content/a.md',
          previousPath: 'content/admin.md',
          status: 'renamed',
          mode: '100644',
        },
      ],
    });

    vi.mocked(isInCmsFolder).mockImplementation((path) => path === 'content/admin.md');
    await expect(verifyChangeSet(request, state)).rejects.toThrow(PUBLISH_REFUSED);
    vi.mocked(isInCmsFolder).mockReset();
  });

  test('refuses entry files the CMS can’t show in full', async () => {
    const request = createRequest();
    const state = createState();

    vi.mocked(findUnshownFilePaths).mockResolvedValueOnce(['content/a.md']);

    await expect(verifyChangeSet(request, state)).rejects.toThrow(
      expect.objectContaining({
        message: PUBLISH_REFUSED,
        cause: { reason: 'other_changes', paths: ['content/a.md'] },
      }),
    );
    expect(findUnshownFilePaths).toHaveBeenCalledExactlyOnceWith(request, state);
  });

  test('refuses a request without a head on record', async () => {
    await expect(
      verifyChangeSet(createRequest({ headSHA: undefined }), createState()),
    ).rejects.toThrow(PUBLISH_REFUSED);
  });
});

describe('publishChangeSet()', () => {
  beforeEach(() => {
    const collection = /** @type {any} */ ({ name: 'posts' });

    workflow.fetchMergeState.mockResolvedValue(createState());
    vi.mocked(getCollection).mockImplementation((name) =>
      name === 'gone' ? undefined : collection,
    );
    vi.mocked(getCollectionFile).mockReturnValue(/** @type {any} */ ({ name: 'file' }));
    vi.mocked(getEntryFoldersByPath).mockImplementation((path) => {
      if (path === 'content/orphan.md') {
        return [];
      }

      return /** @type {any} */ ([
        {
          collectionName: path === 'content/gone.md' ? 'gone' : 'posts',
          ...(path === 'content/file.md' && { fileName: 'file' }),
        },
      ]);
    });
    allEntries.current = /** @type {any} */ (
      ['a', 'file', 'gone', 'orphan', 'untouched'].map((name) => ({
        paths: [`content/${name}.md`],
        locales: {},
      }))
    );
  });

  test('runs the hooks around the merge, then leaves the set', async () => {
    const files = ['a', 'file', 'gone', 'orphan'].map((name) => ({ path: `content/${name}.md` }));

    workflow.fetchMergeState.mockResolvedValue(
      createState({
        files: files.map(({ path }) => ({ path, status: 'modified', mode: '100644' })),
      }),
    );
    await publishChangeSet(createRequest({ files: [...files, { path: 'x', deleted: true }] }));

    expect(callEventHooks).toHaveBeenCalledTimes(4);
    expect(workflow.publish).toHaveBeenCalled();
    expect(workflow.updateStatus).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith(expect.not.stringContaining('changes='));
  });

  test('marks a draft pull request ready before merging it', async () => {
    const request = createRequest({ status: 'draft' });

    workflow.updateStatus.mockResolvedValue({ ...request, status: 'pending_publish' });
    await publishChangeSet(request);

    expect(workflow.updateStatus).toHaveBeenCalledWith(request, 'pending_publish');
    expect(recordApproval).toHaveBeenCalledWith(expect.anything(), {
      verify: expect.any(Function),
      body: undefined,
      // The merge follows
      skipReviewReload: true,
    });
    expect(workflow.publish).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'pending_publish', files: request.files }),
    );
  });

  describe('with a file holding all entries', () => {
    const path = 'content/all.json';
    const files = [{ path, status: 'modified', mode: '100644' }];
    const fetchFileText = vi.fn();

    /**
     * Get the titles of the entries the `prePublish` hooks have run on.
     * @returns {string[]} Titles.
     */
    const getHookedTitles = () =>
      vi
        .mocked(callEventHooks)
        .mock.calls.filter(([{ type }]) => type === 'prePublish')
        .map(([{ entry }]) => entry.locales._default.content.title);

    beforeEach(() => {
      Object.assign(/** @type {any} */ (backend.current), { fetchFileText });
      workflow.fetchMergeState.mockResolvedValue(createState({ files }));
      allEntries.current = /** @type {any} */ (
        ['B', 'A', 'C', 'A'].map((title, arrayIndex) => ({
          id: `${arrayIndex}`,
          arrayIndex,
          paths: [path],
          locales: { _default: { path, content: { title } } },
        }))
      );
    });

    afterEach(() => {
      delete (/** @type {any} */ (backend.current).fetchFileText);
    });

    test('runs the hooks only on the entries the set adds or changes', async () => {
      fetchFileText.mockResolvedValue(JSON.stringify([{ title: 'A' }, { title: 'B' }]));

      await publishChangeSet(createRequest({ files: [{ path }] }));

      expect(fetchFileText).toHaveBeenCalledExactlyOnceWith(path, { working: true });
      // The second `A` is one more than the base branch has
      expect(getHookedTitles()).toEqual(['C', 'A']);
      expect(callEventHooks).toHaveBeenCalledTimes(4);
    });

    test('runs the hooks on every entry of a new file', async () => {
      fetchFileText.mockResolvedValue(undefined);

      await publishChangeSet(createRequest({ files: [{ path }] }));

      expect(getHookedTitles()).toEqual(['B', 'A', 'C', 'A']);
    });

    test('refuses to publish when the base branch file can’t be read', async () => {
      fetchFileText.mockRejectedValue(new Error('offline'));

      await expect(publishChangeSet(createRequest({ files: [{ path }] }))).rejects.toThrow(
        'offline',
      );

      // A hook may be there to block the publishing, so it can’t be skipped
      expect(callEventHooks).not.toHaveBeenCalled();
      expect(workflow.publish).not.toHaveBeenCalled();
    });
  });

  test('joins a publish in flight', async () => {
    const request = createRequest();

    await Promise.all([publishChangeSet(request), publishChangeSet(request)]);

    expect(workflow.publish).toHaveBeenCalledOnce();
  });

  test('does nothing when refused', async () => {
    workflow.fetchMergeState.mockResolvedValue(createState({ headSHA: 'zzz' }));
    await expect(publishChangeSet(createRequest())).rejects.toThrow(PUBLISH_REFUSED);
    expect(callEventHooks).not.toHaveBeenCalled();
    expect(workflow.publish).not.toHaveBeenCalled();
  });

  test('does nothing when the set holds content the CMS can’t show', async () => {
    vi.mocked(findUnshownFilePaths).mockResolvedValueOnce(['content/a.md']);
    await expect(publishChangeSet(createRequest())).rejects.toThrow(PUBLISH_REFUSED);
    expect(callEventHooks).not.toHaveBeenCalled();
    expect(workflow.publish).not.toHaveBeenCalled();
  });

  describe('with entries changed by the hooks', () => {
    beforeEach(() => {
      allEntries.current = /** @type {any} */ (
        ['a', 'file'].map((name) => ({
          id: name,
          paths: [`content/${name}.md`],
          locales: { _default: { path: `content/${name}.md`, content: {} } },
        }))
      );
      vi.mocked(callEventHooks).mockImplementation(async ({ type, entry }) => {
        if (type === 'prePublish' && entry.id === 'a') {
          entry.locales._default.content = { title: 'Published' };
        }
      });
      workflow.savePullRequest.mockResolvedValue({ commit: { sha: 'bbb', files: {} } });
      workflow.fetchMergeState.mockImplementation(async (request) =>
        createState({ headSHA: request.headSHA }),
      );
      vi.mocked(saveChanges).mockImplementation(
        async ({ changes, savingEntries = [], options, commit }) => ({
          commit: await /** @type {any} */ (commit)(changes, options),
          savedEntries: savingEntries.map((entry) => ({ ...entry, commitDate: new Date(0) })),
          savedAssets: [],
        }),
      );
    });

    afterEach(() => {
      vi.mocked(callEventHooks).mockReset();
      resetSeenHeads();
    });

    test('commits them to the set, then checks, approves and publishes it', async () => {
      const request = createRequest({
        files: [{ path: 'content/a.md' }, { path: 'content/file.md' }],
      });

      changeSetRequests.current = [request];
      reviewedHead.current = 'aaa';
      workflow.fetchMergeState.mockImplementation(async ({ headSHA }) =>
        createState({
          headSHA,
          files: request.files.map((/** @type {any} */ { path }) => ({
            path,
            status: 'modified',
            mode: '100644',
          })),
        }),
      );
      await publishChangeSet(request);

      expect(saveChanges).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          options: expect.objectContaining({ commitType: 'update', userMessage: '' }),
        }),
      );
      expect(workflow.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ branch: BRANCH, pullRequest: request }),
      );
      expect(reviewedHead.current).toBe('bbb');
      expect(recordApproval).toHaveBeenCalledWith(expect.objectContaining({ headSHA: 'bbb' }), {
        verify: expect.any(Function),
        body: undefined,
        skipReviewReload: true,
      });
      // The callback has nothing left to check
      await vi.mocked(recordApproval).mock.calls[0][1]?.verify?.();
      expect(workflow.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          headSHA: 'bbb',
          files: [
            expect.objectContaining({ path: 'content/a.md', text: 'new' }),
            { path: 'content/file.md' },
          ],
        }),
      );
      expect(callEventHooks).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'postPublish',
          entry: expect.objectContaining({ id: 'a', commitDate: new Date(0) }),
        }),
      );
      expect(callEventHooks).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'postPublish', entry: allEntries.current[1] }),
      );
    });

    test('approves a draft set only when it’s moved on', async () => {
      const request = createRequest({ status: 'draft' });

      changeSetRequests.current = [request];
      workflow.updateStatus.mockImplementation(async (r, status) => ({ ...r, status }));
      await publishChangeSet(request);

      expect(workflow.updateStatus).toHaveBeenCalledWith(
        expect.objectContaining({ headSHA: 'bbb' }),
        'pending_publish',
      );
      expect(recordApproval).toHaveBeenCalledOnce();
    });

    test('keeps the new head when the merge fails', async () => {
      const request = createRequest({ status: 'pending_review' });

      changeSetRequests.current = [request];
      workflow.publish.mockRejectedValueOnce(new Error('refused'));

      await expect(publishChangeSet(request)).rejects.toThrow('refused');
      expect(changeSetRequests.current[0].headSHA).toBe('bbb');
      expect(recordApproval).not.toHaveBeenCalled();
    });

    test('refuses a commit that has landed on top of one made elsewhere', async () => {
      const request = createRequest();

      changeSetRequests.current = [request];
      reviewedHead.current = 'aaa';
      workflow.savePullRequest.mockResolvedValueOnce({
        commit: { sha: 'bbb', parentSha: 'pushed', files: {} },
      });

      await expect(publishChangeSet(request)).rejects.toThrow(
        expect.objectContaining({ cause: { reason: 'entry_changed', paths: [] } }),
      );
      expect(reviewedHead.current).toBe('aaa');
      expect(recordApproval).not.toHaveBeenCalled();
      expect(workflow.publish).not.toHaveBeenCalled();
    });

    test('changes nothing when the commit fails', async () => {
      const request = createRequest();

      changeSetRequests.current = [request];
      workflow.savePullRequest.mockRejectedValueOnce(new Error('conflict'));

      await expect(publishChangeSet(request)).rejects.toThrow('conflict');
      expect(changeSetRequests.current).toEqual([request]);
      expect(workflow.publish).not.toHaveBeenCalled();
    });
  });
});

describe('discardChangeSet()', () => {
  test('closes the pull request', async () => {
    changeSetRequests.current = [createRequest()];
    await discardChangeSet();
    expect(workflow.discard).toHaveBeenCalled();
    expect(workflow.deleteBranch).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalled();
  });

  test('deletes the branch when there is no pull request', async () => {
    await discardChangeSet();
    expect(workflow.deleteBranch).toHaveBeenCalledWith(BRANCH);
    expect(workflow.discard).not.toHaveBeenCalled();
  });
});

describe('getChangeSetContents()', () => {
  test('splits the files into entries and others', () => {
    vi.mocked(getCollection).mockImplementation((name) =>
      name === 'gone' ? undefined : /** @type {any} */ ({ name }),
    );
    vi.mocked(getEntryFoldersByPath).mockImplementation((path) => {
      if (path === 'orphan.md') {
        return [];
      }

      return /** @type {any} */ ([
        {
          collectionName: path === 'gone.md' ? 'gone' : 'posts',
          ...(path === 'file.md' && { fileName: 'about' }),
        },
      ]);
    });

    const entries = /** @type {any} */ (
      ['a', 'file', 'gone', 'orphan', 'untouched'].map((id) => ({
        id,
        subPath: id,
        paths: [`${id}.md`],
      }))
    );

    const files = /** @type {any} */ (
      ['a.md', 'file.md', 'gone.md', 'orphan.md', 'image.png'].map((path) => ({ path }))
    );

    expect(getChangeSetContents(files, entries)).toEqual({
      entries: [
        { key: 'a', label: 'a', path: '/posts/a', filePaths: ['a.md'] },
        { key: 'file', label: 'file', path: '/posts/about', filePaths: ['file.md'] },
      ],
      others: [{ path: 'gone.md' }, { path: 'orphan.md' }, { path: 'image.png' }],
    });

    // A renamed entry file is listed with the old path as well
    const renamed = /** @type {any} */ ([{ path: 'a.md', previousPath: 'b.md' }]);

    expect(getChangeSetContents(renamed, entries).others).toEqual(renamed);
  });
});

describe('createChangeSetId', () => {
  test('doesn’t cut a letter of two code units in half', () => {
    expect(createChangeSetId(`${'a'.repeat(59)}𠮷b`)).toMatch(/^a{59}𠮷-/u);
  });
});

describe('a request that can’t be opened', () => {
  test('still reads the open ones', async () => {
    changeSet.current = { id: 'b', branch: 'cms/=changes/b' };
    changeSetRequests.current = [];
    vi.mocked(reloadUnpublishedEntries).mockClear();
    vi.mocked(getWorkflowService).mockReturnValueOnce(
      /** @type {any} */ ({ openRequest: vi.fn().mockRejectedValue(new Error('exists')) }),
    );

    await expect(syncChangeSetRequest(/** @type {any} */ ({ sha: 'a' }))).rejects.toThrow('exists');
    expect(reloadUnpublishedEntries).toHaveBeenCalledWith({ fresh: true });
    changeSet.current = undefined;
  });
});

describe('changes not seen yet', () => {
  test('can’t be published or approved', async () => {
    reviewedHead.current = 'old';
    workflow.fetchMergeState.mockResolvedValue(createState());

    await expect(publishChangeSet(createRequest())).rejects.toThrow(PUBLISH_REFUSED);
    await expect(moveChangeSet(createRequest(), 'pending_publish')).rejects.toThrow(
      PUBLISH_REFUSED,
    );
    expect(workflow.publish).not.toHaveBeenCalled();
  });

  test('aren’t taken as seen with a commit made on top of them', async () => {
    const commit = /** @type {any} */ ({ sha: 'new' });

    changeSetRequests.current = [createRequest()];
    reviewedHead.current = 'old';
    // Committed on top of someone else’s commit, whether that has been loaded since or not
    await syncChangeSetRequest(commit);
    await syncChangeSetRequest(commit, { previousHead: 'theirs' });
    expect(reviewedHead.current).toBe('old');

    await syncChangeSetRequest(commit, { previousHead: 'old' });
    expect(reviewedHead.current).toBe('new');

    reviewedHead.current = undefined;
    await syncChangeSetRequest(commit, { previousHead: 'old' });
    expect(reviewedHead.current).toBe('new');
  });
});

describe('collections of a change set', () => {
  test('tells collections sharing a folder apart by their filters', () => {
    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'news' }, { collectionName: 'legal' }]),
    );
    vi.mocked(getCollection).mockImplementation(
      (name) => /** @type {any} */ ({ name, publish: name !== 'legal' }),
    );

    // Without the entry, either collection may be the one
    expect(canPublishChangeSet(createRequest())).toBe(false);

    allEntries.current = /** @type {any} */ ([{ id: 'a', paths: ['content/a.md'] }]);
    vi.mocked(matchesCollectionFilter).mockImplementation(
      (collection) => /** @type {any} */ (collection).name === 'news',
    );
    expect(canPublishChangeSet(createRequest())).toBe(true);

    allEntries.current = [];
    vi.mocked(getCollection).mockReset();
    vi.mocked(getEntryFoldersByPath).mockReset();
  });

  test('judges a folder placeholder like a file next to it', async () => {
    const files = [{ path: 'content/sub/.gitkeep', status: 'added', mode: '100644' }];

    await expect(
      verifyChangeSet(createRequest({ files }), createState({ files })),
    ).resolves.toBeUndefined();
  });
});

describe('a long name', () => {
  test('is cut to fit in a branch name', () => {
    const id = createChangeSetId('𠮷'.repeat(60));

    expect(new TextEncoder().encode(id).length).toBeLessThanOrEqual(157);
    expect(id).toMatch(/^𠮷+-3f2a9c$/u);
  });
});

describe('with an Open Authoring contributor', () => {
  const commit = /** @type {any} */ ({ sha: 'bbb', date: new Date(0) });

  beforeEach(() => {
    forkedRepository.current = { owner: 'contributor', repo: 'site' };
  });

  afterEach(() => {
    forkedRepository.current = undefined;
  });

  test('records a set without a pull request as a draft after a commit', async () => {
    saveChangeSetName(BRANCH, 'Spring Launch');
    await syncChangeSetRequest(commit);

    expect(workflow.openRequest).not.toHaveBeenCalled();
    expect(changeSetRequests.current).toEqual([
      expect.objectContaining({
        branch: BRANCH,
        title: 'Spring Launch',
        status: 'draft',
        headSHA: 'bbb',
      }),
    ]);
    expect(changeSetRequests.current[0].number).toBeUndefined();
    expect(reloadUnpublishedEntries).toHaveBeenCalled();
  });

  test('doesn’t open the pull request of a set with commits', async () => {
    saveChangeSetCommit(BRANCH);
    await recoverChangeSetRequest();

    expect(workflow.fetchBranchHead).not.toHaveBeenCalled();
    expect(workflow.openRequest).not.toHaveBeenCalled();
  });

  test('can’t publish, but can discard their own set', () => {
    const request = createRequest({ canMerge: false });

    expect(canPublishChangeSet(request)).toBe(false);
    expect(canDiscardChangeSet(request)).toBe(true);
  });

  test('opens the pull request with the name of the set when handing it over', async () => {
    saveChangeSetName(BRANCH, 'Spring Launch');

    const request = createRequest({ number: undefined, title: 'Update', status: 'draft' });

    changeSetRequests.current = [request];
    workflow.updateStatus.mockResolvedValue({ number: 2 });
    await moveChangeSet(request, 'pending_review');

    expect(workflow.updateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Spring Launch' }),
      'pending_review',
    );
    expect(changeSetRequests.current[0]).toMatchObject({ number: 2, title: 'Spring Launch' });
  });

  test('keeps the title of a pull request that is open', async () => {
    const request = createRequest({ title: 'Open', status: 'draft' });

    changeSetRequests.current = [request];
    workflow.updateStatus.mockResolvedValue({});
    await moveChangeSet(request, 'pending_review');

    expect(workflow.updateStatus).toHaveBeenCalledWith(request, 'pending_review');
  });
});

describe('canDiscardChangeSet()', () => {
  test('lets anyone discard a set without a pull request, and others if they can merge', () => {
    expect(canDiscardChangeSet()).toBe(true);
    expect(canDiscardChangeSet(createRequest())).toBe(true);
    expect(canDiscardChangeSet(createRequest({ canMerge: false }))).toBe(false);
  });
});
