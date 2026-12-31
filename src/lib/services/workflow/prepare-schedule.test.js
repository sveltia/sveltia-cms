import { afterEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { checkReviewedHead, findRefusedPaths } from '$lib/services/workflow/merge-checks';
import { findOutdatedRewrites } from '$lib/services/workflow/outdated-rewrites';
import { prepareScheduledPublish } from '$lib/services/workflow/prepare-schedule';
import { updateWorkflowStatus } from '$lib/services/workflow/status';
import { canPublish } from '$lib/services/workflow/validate';
import { createEntry, workflowService } from '$lib/test/workflow';

vi.mock('$lib/services/workflow/service', () => ({
  getWorkflowService: vi.fn(() => workflowService),
}));
vi.mock('$lib/services/workflow/status', () => ({ updateWorkflowStatus: vi.fn() }));
vi.mock('$lib/services/workflow/validate', () => ({ canPublish: vi.fn(async () => true) }));
vi.mock('$lib/services/workflow/merge-checks', () => ({
  checkReviewedHead: vi.fn(),
  createChangesRefusal: vi.fn(),
  findRefusedPaths: vi.fn(async () => []),
}));
vi.mock('$lib/services/workflow/outdated-rewrites', () => ({ findOutdatedRewrites: vi.fn() }));

afterEach(() => {
  cmsConfig.current = undefined;
  allUnpublishedEntries.current = [];
});

describe('prepareScheduledPublish', () => {
  test('refuses an incomplete entry, as publishing does', async () => {
    const entry = createEntry('cms/posts/hello', 'draft');
    const draft = /** @type {any} */ ({ id: 'draft' });

    vi.mocked(canPublish).mockResolvedValueOnce(false);

    allUnpublishedEntries.current = [entry];
    await expect(prepareScheduledPublish(entry, entry, { draft })).rejects.toMatchObject({
      cause: { message: expect.any(String) },
    });
    expect(canPublish).toHaveBeenCalledWith({ entry, draft });
    expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test.each([
    ['has left the board', () => []],
    [
      'has moved to another stage',
      (/** @type {any} */ entry) => [
        { ...entry, workflow: { ...entry.workflow, status: 'draft' } },
      ],
    ],
  ])('refuses an entry that %s while being checked', async (_label, getEntries) => {
    const entry = createEntry('cms/posts/hello', 'pending_publish');

    allUnpublishedEntries.current = [entry];
    vi.mocked(canPublish).mockImplementationOnce(async () => {
      allUnpublishedEntries.current = getEntries(entry);

      return true;
    });

    await expect(prepareScheduledPublish(entry, entry)).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/./) },
    });
    expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('checks the reviewed entry as a publish would, and returns its pull request', async () => {
    const entry = createEntry('cms/posts/hello', 'pending_publish');
    const reviewed = createEntry('cms/posts/hello', 'pending_publish');
    const mergeState = /** @type {any} */ ({ headSHA: 'abc' });

    entry.workflow.pullRequest.headSHA = 'abc';
    reviewed.workflow.pullRequest.headSHA = 'abc';
    workflowService.fetchMergeState.mockResolvedValueOnce(mergeState);

    allUnpublishedEntries.current = [entry];
    await expect(prepareScheduledPublish(entry, reviewed)).resolves.toEqual({
      pullRequest: entry.workflow.pullRequest,
      mergeMethod: 'merge',
      action: 'publish',
    });
    expect(checkReviewedHead).toHaveBeenCalledWith(entry, 'abc');
    expect(findRefusedPaths).toHaveBeenCalledWith(
      entry,
      mergeState,
      workflowService.fetchUnchangedPaths,
    );
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('takes an entry whose pull request has outdated rewrites only if they can be merged', async () => {
    const entry = createEntry('cms/posts/hello', 'pending_publish');
    const changes = /** @type {any[]} */ ([{ action: 'update', path: 'home.md', data: '' }]);

    allUnpublishedEntries.current = [entry];
    vi.mocked(findRefusedPaths).mockResolvedValueOnce(['home.md']);
    vi.mocked(findOutdatedRewrites).mockResolvedValueOnce({ changes, mergeable: true });
    await expect(prepareScheduledPublish(entry, entry)).resolves.toMatchObject({
      action: 'publish',
    });

    vi.mocked(findRefusedPaths).mockResolvedValueOnce(['home.md']);
    vi.mocked(findOutdatedRewrites).mockResolvedValueOnce({ changes, mergeable: false });
    await expect(prepareScheduledPublish(entry, entry)).rejects.toMatchObject({
      cause: { message: 'workflow.publish_refused_other_changes' },
    });
  });

  test('takes a pending deletion as one to carry out', async () => {
    const entry = createEntry('cms/posts/hello', 'pending_deletion');

    allUnpublishedEntries.current = [entry];
    await expect(prepareScheduledPublish(entry, entry)).resolves.toMatchObject({
      action: 'delete',
    });
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('squash-merges with the `squash_merges` option', async () => {
    cmsConfig.current = /** @type {any} */ ({ backend: { squash_merges: true } });

    const entry = createEntry('cms/posts/hello', 'pending_publish');

    allUnpublishedEntries.current = [entry];
    await expect(prepareScheduledPublish(entry, entry)).resolves.toMatchObject({
      mergeMethod: 'squash',
    });
  });

  test('marks a draft ready, as the Git service won’t merge a draft pull request', async () => {
    const entry = createEntry('cms/posts/hello', 'draft');

    vi.mocked(updateWorkflowStatus).mockImplementationOnce(
      async ({ workflow }, status) =>
        /** @type {any} */ ({ workflow: { pullRequest: { ...workflow.pullRequest, status } } }),
    );

    allUnpublishedEntries.current = [entry];

    const { pullRequest } = await prepareScheduledPublish(entry, entry);

    expect(updateWorkflowStatus).toHaveBeenCalledExactlyOnceWith(entry, 'pending_publish');
    expect(pullRequest.status).toBe('pending_publish');
  });

  test('refuses an entry reviewed externally, before anything changes', async () => {
    cmsConfig.current = /** @type {any} */ ({
      publish_mode: { type: 'editorial_workflow', external_review: true },
    });

    const entry = createEntry('cms/posts/hello', 'draft');

    allUnpublishedEntries.current = [entry];
    await expect(prepareScheduledPublish(entry, entry)).rejects.toThrow(
      'This entry cannot be scheduled to be published.',
    );
    expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test.each([
    [
      'a contributor’s pull request',
      (/** @type {any} */ entry) => Object.assign(entry.workflow.pullRequest, { fork: {} }),
    ],
    [
      'a branch without a pull request',
      (/** @type {any} */ entry) =>
        Object.assign(entry.workflow.pullRequest, { number: undefined }),
    ],
  ])('refuses %s', async (_label, change) => {
    const entry = createEntry('cms/posts/hello', 'pending_publish');

    change(entry);

    allUnpublishedEntries.current = [entry];
    await expect(prepareScheduledPublish(entry, entry)).rejects.toThrow(
      'This entry cannot be scheduled to be published.',
    );
    expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
  });

  test('says why the checks refused it', async () => {
    const entry = createEntry('cms/posts/hello', 'pending_publish');

    vi.mocked(checkReviewedHead).mockImplementationOnce(() => {
      throw new Error('publish_refused', { cause: { reason: 'entry_changed', paths: [] } });
    });

    allUnpublishedEntries.current = [entry];
    await expect(prepareScheduledPublish(entry, entry)).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/./) },
    });
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });
});
