import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { callEventHooks } from '$lib/services/api/events';
import { isAdditionsEnabled } from '$lib/services/app/additions';
import { backend } from '$lib/services/backends';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { user } from '$lib/services/user/account.svelte';
import {
  allUnpublishedEntries,
  getUnpublishedEntryByBranch,
  publishingBranches,
} from '$lib/services/workflow';
import { trackDeployingEntry } from '$lib/services/workflow/deploy';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { refreshReview } from '$lib/services/workflow/reviews/load';
import { resetReviews, reviewNotice } from '$lib/services/workflow/reviews/state';
import { approveEntry, recordApproval, updateWorkflowStatus } from '$lib/services/workflow/status';
import { upsertUnpublishedEntry } from '$lib/services/workflow/unpublished-store';
import { createEntry, workflowService } from '$lib/test/workflow';

const { additions } = vi.hoisted(() => ({
  additions: {
    cancelEntrySchedule: vi.fn(),
    recordScheduleCommit: vi.fn(),
    renewEntrySchedule: vi.fn(),
  },
}));

vi.mock('$lib/services/app/additions', () => ({
  getAdditions: vi.fn(() => additions),
  isAdditionsEnabled: vi.fn(() => false),
}));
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
vi.mock('$lib/services/backends/commit-prompt', () => ({
  promptCommitMessage: vi.fn(async (_changes, options) => options),
}));
vi.mock('$lib/services/backends/git/shared/commits');
vi.mock('$lib/services/backends/save');
vi.mock('$lib/services/contents/draft/save/file-changes', () => ({ resolveCacheDB: vi.fn() }));
vi.mock('$lib/services/deployments/resolve');
vi.mock('$lib/services/workflow/deploy');
vi.mock('$lib/services/workflow/reviews/load', () => ({ refreshReview: vi.fn() }));
vi.mock('$lib/services/workflow/assets', async (importOriginal) => ({
  ...(await importOriginal()),
  getUsedAssetPaths: vi.fn(() => new Set()),
}));

/**
 * Create the state of a pull request holding nothing unexpected.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} Merge state.
 */
const createMergeState = (props) => ({
  headSHA: 'abc',
  onConfiguredBranches: true,
  files: [],
  complete: true,
  ...props,
});

describe('workflow/status', () => {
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

  describe('updateWorkflowStatus', () => {
    test('updates the status and the store', async () => {
      const entry = createEntry('cms/posts/hello');

      upsertUnpublishedEntry(entry);

      const pullRequest = { ...entry.workflow.pullRequest, status: 'pending_review' };

      workflowService.updateStatus.mockResolvedValue(pullRequest);

      const updated = await updateWorkflowStatus(entry, 'pending_review');

      expect(workflowService.updateStatus).toHaveBeenCalledWith(
        entry.workflow.pullRequest,
        'pending_review',
      );

      expect(updated.workflow.status).toBe('pending_review');
      expect(getUnpublishedEntryByBranch('cms/posts/hello')).toBe(updated);
    });

    test('updates the store before the request completes', async () => {
      const entry = createEntry('cms/posts/hello');

      Object.assign(entry.workflow.pullRequest, { headSHA: 'abc' });
      upsertUnpublishedEntry(entry);

      /**
       * Resolve the pending backend request.
       * @type {(value: any) => void}
       */
      let resolveRequest = () => undefined;

      workflowService.updateStatus.mockReturnValue(
        new Promise((resolve) => {
          resolveRequest = resolve;
        }),
      );

      const promise = updateWorkflowStatus(entry, 'pending_publish');

      // The store already reflects the new status while the request is still in flight
      expect(getUnpublishedEntryByBranch('cms/posts/hello')?.workflow.status).toBe(
        'pending_publish',
      );

      resolveRequest({ ...entry.workflow.pullRequest, status: 'pending_publish' });
      await promise;

      expect(getUnpublishedEntryByBranch('cms/posts/hello')?.workflow.status).toBe(
        'pending_publish',
      );
    });

    test('rolls the store back when the request fails', async () => {
      const entry = createEntry('cms/posts/hello');

      Object.assign(entry.workflow.pullRequest, { headSHA: 'abc' });
      upsertUnpublishedEntry(entry);
      workflowService.updateStatus.mockRejectedValue(new Error('API error'));

      await expect(updateWorkflowStatus(entry, 'pending_publish')).rejects.toThrow('API error');
      expect(getUnpublishedEntryByBranch('cms/posts/hello')).toBe(entry);
    });

    test('moves an entry published since to the published list rather than rolling it back', async () => {
      // A maintainer merged the Open Authoring contributor’s request after the board was loaded,
      // and nothing was committed to the branch since
      const entry = createEntry('cms/contributor/repo/posts/hello', 'draft');

      upsertUnpublishedEntry(entry);

      allEntries.current = [
        /** @type {any} */ ({
          id: 'old',
          slug: 'hello',
          subPath: 'hello',
          locales: { _default: { slug: 'hello', path: 'content/posts/hello.md', content: {} } },
        }),
      ];
      workflowService.updateStatus.mockRejectedValue(new Error('entry_already_published'));

      await expect(updateWorkflowStatus(entry, 'pending_review')).rejects.toThrow(
        'entry_already_published',
      );

      expect(allUnpublishedEntries.current).toEqual([]);
      expect(allEntries.current.map((/** @type {any} */ e) => e.id)).toEqual([entry.id]);
      expect(/** @type {any} */ (allEntries.current[0]).workflow).toBeUndefined();
      // Nobody published it from here, so neither the hooks fire nor is the deployment tracked
      expect(callEventHooks).not.toHaveBeenCalled();
      expect(trackDeployingEntry).not.toHaveBeenCalled();
    });

    describe('approval', () => {
      /** The colleague who opened the pull request. */
      const colleague = { name: 'Alex', email: 'alex@example.com', login: 'alex' };

      /**
       * Create an unpublished entry whose pull request a colleague opened.
       * @param {string} status Workflow status.
       * @returns {any} Unpublished entry.
       */
      const createColleagueEntry = (status) => {
        const entry = createEntry('cms/posts/hello', status);

        Object.assign(entry.workflow.pullRequest, { author: colleague, headSHA: 'abc' });
        upsertUnpublishedEntry(entry);

        return entry;
      };

      beforeEach(() => {
        user.account = /** @type {any} */ ({ backendName: 'github', login: 'me' });
        workflowService.updateStatus.mockImplementation(async (pullRequest, status) => ({
          ...pullRequest,
          status,
        }));
      });

      afterEach(() => {
        user.account = undefined;
      });

      test.each(['draft', 'pending_review'])(
        'approves the pull request moved from %s to pending_publish',
        async (status) => {
          const entry = createColleagueEntry(status);

          await updateWorkflowStatus(entry, 'pending_publish');

          expect(workflowService.approve).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ number: 1, headSHA: 'abc', status: 'pending_publish' }),
          );
          // The pull request is out of the draft state by the time it’s approved
          expect(workflowService.updateStatus).toHaveBeenCalledBefore(workflowService.approve);
          expect(workflowService.approve).toHaveBeenCalledBefore(vi.mocked(refreshReview));
        },
      );

      test.each(['draft', 'pending_review'])(
        'withdraws the approval when the pull request moves from pending_publish to %s',
        async (status) => {
          await updateWorkflowStatus(
            createColleagueEntry('pending_publish'),
            /** @type {any} */ (status),
          );

          expect(workflowService.withdrawApproval).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ number: 1, files: [], status }),
          );
          expect(workflowService.approve).not.toHaveBeenCalled();
          // So the card doesn’t go on saying it’s approved
          expect(refreshReview).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ number: 1 }),
          );
        },
      );

      test.each([
        ['pending_review', 'pending_publish'],
        ['pending_publish', 'draft'],
      ])('reads no reviews from %s to %s when told not to', async (from, to) => {
        await updateWorkflowStatus(createColleagueEntry(from), /** @type {any} */ (to), {
          skipReviewReload: true,
        });

        expect(refreshReview).not.toHaveBeenCalled();
      });

      test.each([
        ['draft', 'pending_review'],
        ['pending_review', 'draft'],
        ['pending_deletion', 'pending_publish'],
      ])('reviews nothing when the pull request moves from %s to %s', async (from, to) => {
        await updateWorkflowStatus(createColleagueEntry(from), /** @type {any} */ (to));

        expect(workflowService.approve).not.toHaveBeenCalled();
        expect(workflowService.withdrawApproval).not.toHaveBeenCalled();
      });

      test.each(['draft', 'pending_review'])(
        'unschedules the publish of an entry moved from pending_publish to %s',
        async (status) => {
          const entry = createColleagueEntry('pending_publish');

          await updateWorkflowStatus(entry, /** @type {any} */ (status));

          expect(additions.cancelEntrySchedule).toHaveBeenCalledExactlyOnceWith(entry, {
            required: true,
          });
          expect(additions.cancelEntrySchedule).toHaveBeenCalledAfter(workflowService.updateStatus);
        },
      );

      test('unschedules an entry taken back from an earlier stage too', async () => {
        await updateWorkflowStatus(createColleagueEntry('pending_review'), 'draft');

        expect(additions.cancelEntrySchedule).toHaveBeenCalledOnce();
      });

      test('keeps the schedule of an entry that couldn’t be moved back', async () => {
        workflowService.updateStatus.mockRejectedValueOnce(new Error('Rate limited'));

        await expect(
          updateWorkflowStatus(createColleagueEntry('pending_publish'), 'pending_review'),
        ).rejects.toThrow('Rate limited');
        expect(additions.cancelEntrySchedule).not.toHaveBeenCalled();
      });

      test('puts an entry back whose schedule can’t be canceled', async () => {
        const entry = createColleagueEntry('pending_publish');

        additions.cancelEntrySchedule.mockRejectedValueOnce(new Error('Offline'));

        await expect(updateWorkflowStatus(entry, 'pending_review')).rejects.toThrow('Offline');
        expect(
          workflowService.updateStatus.mock.calls.map((/** @type {any[]} */ [, status]) => status),
        ).toEqual(['pending_review', 'pending_publish']);
        expect(getUnpublishedEntryByBranch(entry.workflow.pullRequest.branch)?.workflow).toEqual(
          expect.objectContaining({
            status: 'pending_publish',
            pullRequest: expect.objectContaining({ status: 'pending_publish' }),
          }),
        );
        expect(workflowService.withdrawApproval).not.toHaveBeenCalled();
      });

      test('reports the schedule even if the entry can’t be put back', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { updateStatus } = workflowService;
        const implementation = updateStatus.getMockImplementation();

        additions.cancelEntrySchedule.mockRejectedValueOnce(new Error('Offline'));
        updateStatus.mockImplementation(
          async (/** @type {any} */ pullRequest, /** @type {any} */ status) => {
            if (status === 'pending_publish') {
              throw new Error('Rate limited');
            }

            return { ...pullRequest, status };
          },
        );

        await expect(
          updateWorkflowStatus(createColleagueEntry('pending_publish'), 'pending_review'),
        ).rejects.toThrow('Offline');
        expect(consoleError).toHaveBeenCalledWith(new Error('Rate limited'));

        updateStatus.mockImplementation(/** @type {any} */ (implementation));
        consoleError.mockRestore();
      });

      test('keeps the schedule of an entry moved to pending_publish', async () => {
        await updateWorkflowStatus(createColleagueEntry('pending_review'), 'pending_publish');

        expect(additions.cancelEntrySchedule).not.toHaveBeenCalled();
      });

      test('doesn’t withdraw an approval of the user’s own pull request', async () => {
        const entry = createColleagueEntry('pending_publish');

        entry.workflow.pullRequest.author = { ...colleague, login: 'me' };
        await updateWorkflowStatus(entry, 'pending_review');

        expect(workflowService.withdrawApproval).not.toHaveBeenCalled();
      });

      test('keeps the status change when the withdrawal fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = new Error('Must have admin rights');

        workflowService.withdrawApproval.mockRejectedValueOnce(error);

        const updated = await updateWorkflowStatus(
          createColleagueEntry('pending_publish'),
          'pending_review',
        );

        expect(updated.workflow.status).toBe('pending_review');
        expect(warn).toHaveBeenCalledWith(
          'Failed to withdraw the approval of the pull request.',
          error,
        );
        warn.mockRestore();
      });

      test('doesn’t approve a pull request from a contributor’s fork', async () => {
        // The CMS has only shown the entry, not whatever else the contributor’s branch holds
        const entry = createColleagueEntry('pending_review');

        entry.workflow.pullRequest.fork = { owner: 'alice', repo: 'website', editable: true };
        await updateWorkflowStatus(entry, 'pending_publish');

        expect(workflowService.approve).not.toHaveBeenCalled();
      });

      test('doesn’t approve the user’s own pull request', async () => {
        const entry = createColleagueEntry('pending_review');

        entry.workflow.pullRequest.author = { ...colleague, login: 'me' };
        await updateWorkflowStatus(entry, 'pending_publish');

        expect(workflowService.approve).not.toHaveBeenCalled();
      });

      test('approves a pull request whose author is unknown', async () => {
        const entry = createColleagueEntry('pending_review');

        delete entry.workflow.pullRequest.author;
        await updateWorkflowStatus(entry, 'pending_publish');

        expect(workflowService.approve).toHaveBeenCalledOnce();
      });

      test('doesn’t approve with Open Authoring', async () => {
        forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'repo' });
        await updateWorkflowStatus(createColleagueEntry('pending_review'), 'pending_publish');

        expect(workflowService.approve).not.toHaveBeenCalled();
      });

      test('doesn’t approve a branch without a pull request', async () => {
        const entry = createColleagueEntry('pending_review');

        delete entry.workflow.pullRequest.number;
        await updateWorkflowStatus(entry, 'pending_publish');

        expect(workflowService.approve).not.toHaveBeenCalled();
      });

      test('doesn’t approve a pull request changing a file the CMS doesn’t show', async () => {
        workflowService.fetchMergeState.mockResolvedValueOnce(
          createMergeState({
            files: [{ path: '.github/workflows/x.yml', status: 'added', mode: '100644' }],
          }),
        );

        await expect(
          updateWorkflowStatus(createColleagueEntry('pending_review'), 'pending_publish'),
        ).rejects.toMatchObject({
          message: 'publish_refused',
          cause: { reason: 'other_changes', paths: ['.github/workflows/x.yml'] },
        });
        expect(workflowService.approve).not.toHaveBeenCalled();
        // The entry stays where it was
        expect(workflowService.updateStatus).not.toHaveBeenCalled();
        expect(getUnpublishedEntryByBranch('cms/posts/hello')?.workflow.status).toBe(
          'pending_review',
        );
      });

      test('doesn’t approve a pull request whose branch has moved on', async () => {
        workflowService.fetchMergeState.mockResolvedValueOnce(createMergeState({ headSHA: 'zzz' }));

        await expect(
          updateWorkflowStatus(createColleagueEntry('pending_review'), 'pending_publish'),
        ).rejects.toMatchObject({ cause: { reason: 'entry_changed' } });
        expect(workflowService.approve).not.toHaveBeenCalled();
        expect(workflowService.updateStatus).not.toHaveBeenCalled();
        expect(getUnpublishedEntryByBranch('cms/posts/hello')?.workflow.status).toBe(
          'pending_review',
        );
      });

      test('doesn’t approve a version newer than the one reviewed', async () => {
        await expect(
          updateWorkflowStatus(createColleagueEntry('pending_review'), 'pending_publish', {
            reviewedHeadSHA: 'old',
          }),
        ).rejects.toMatchObject({ cause: { reason: 'entry_changed' } });
        expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
        expect(workflowService.approve).not.toHaveBeenCalled();
      });

      test('doesn’t approve when the user has reviewed no version', async () => {
        await expect(
          updateWorkflowStatus(createColleagueEntry('pending_review'), 'pending_publish', {
            reviewedHeadSHA: undefined,
          }),
        ).rejects.toMatchObject({ cause: { reason: 'entry_changed' } });
        expect(workflowService.approve).not.toHaveBeenCalled();
      });

      test('approves at the verified head, not the one the backend reports', async () => {
        workflowService.updateStatus.mockImplementationOnce(async (pullRequest, status) => ({
          ...pullRequest,
          status,
          headSHA: 'zzz',
        }));

        await updateWorkflowStatus(createColleagueEntry('pending_review'), 'pending_publish');

        expect(workflowService.approve).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ headSHA: 'abc' }),
        );
        expect(workflowService.fetchMergeState).toHaveBeenCalledBefore(workflowService.approve);
      });

      test('doesn’t approve when the pull request can’t be read', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = new Error('Rate limited');

        workflowService.fetchMergeState.mockRejectedValueOnce(error);

        await updateWorkflowStatus(createColleagueEntry('pending_review'), 'pending_publish');

        expect(workflowService.approve).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledWith('Failed to approve the pull request.', error);
        warn.mockRestore();
      });

      test.each(
        /** @type {[string, Record<string, any>][]} */ ([
          ['with Open Authoring', { openAuthoring: true }],
          ['of a fork', { fork: { owner: 'alice', repo: 'website', editable: true } }],
          ['of the user’s own', { author: { ...colleague, login: 'me' } }],
          ['without a number', { number: undefined }],
        ]),
      )('verifies nothing for a pull request %s', async (_label, { openAuthoring, ...props }) => {
        const entry = createColleagueEntry('pending_review');

        if (openAuthoring) {
          forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'repo' });
        }

        Object.assign(entry.workflow.pullRequest, props);
        await updateWorkflowStatus(entry, 'pending_publish');

        expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
      });

      test('verifies nothing when withdrawing an approval', async () => {
        await updateWorkflowStatus(createColleagueEntry('pending_publish'), 'pending_review');

        expect(workflowService.fetchMergeState).not.toHaveBeenCalled();
      });

      test('keeps the status change when the approval fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = new Error('Can not approve');

        workflowService.approve.mockRejectedValueOnce(error);

        const updated = await updateWorkflowStatus(
          createColleagueEntry('pending_review'),
          'pending_publish',
        );

        expect(updated.workflow.status).toBe('pending_publish');
        expect(getUnpublishedEntryByBranch('cms/posts/hello')).toBe(updated);
        expect(warn).toHaveBeenCalledWith('Failed to approve the pull request.', error);
        warn.mockRestore();
      });
    });

    test('keeps the entry in place rather than moving it to the end', async () => {
      const first = createEntry('cms/posts/a');
      const second = createEntry('cms/posts/b');

      [first, second].forEach(upsertUnpublishedEntry);
      workflowService.updateStatus.mockResolvedValue(first.workflow.pullRequest);

      await updateWorkflowStatus(first, 'pending_review');

      expect(allUnpublishedEntries.current.map((/** @type {any} */ e) => e.id)).toEqual([
        'cms/posts/a',
        'cms/posts/b',
      ]);
    });
  });

  describe('review text', () => {
    /**
     * Move an entry under review to the ready stage with the text of a review.
     * @returns {Promise<any>} Result.
     */
    const approveWithText = async () => {
      const entry = createEntry('cms/posts/hello', 'pending_review');

      entry.workflow.pullRequest.headSHA = 'abc';
      workflowService.updateStatus.mockResolvedValue(entry.workflow.pullRequest);
      upsertUnpublishedEntry(entry);

      return updateWorkflowStatus(entry, 'pending_publish', { reviewBody: 'Text' });
    };

    beforeEach(() => {
      resetReviews();
      vi.mocked(isAdditionsEnabled).mockReturnValue(false);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    test('is submitted with the approval', async () => {
      await approveWithText();

      expect(workflowService.approve).toHaveBeenCalledWith(
        expect.objectContaining({ headSHA: 'abc' }),
        'Text',
      );
      expect(workflowService.submitReview).not.toHaveBeenCalled();
      expect(reviewNotice.current).toBeUndefined();
    });

    test('is kept as a comment, with a warning, when the approval fails', async () => {
      workflowService.approve.mockRejectedValueOnce(new Error('No'));

      await approveWithText();

      expect(reviewNotice.current).toEqual({ key: 'workflow.review.approval_failed' });
      expect(workflowService.submitReview).toHaveBeenCalledWith(expect.anything(), {
        verdict: 'commented',
        body: 'Text',
      });
    });

    test('raises no warning through the bot account', async () => {
      vi.mocked(isAdditionsEnabled).mockReturnValue(true);
      workflowService.approve.mockRejectedValueOnce(new Error('No'));

      await approveWithText();

      expect(reviewNotice.current).toBeUndefined();
      expect(workflowService.submitReview).toHaveBeenCalled();
    });

    test('warns about a failed approval without text', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_review');

      entry.workflow.pullRequest.headSHA = 'abc';
      workflowService.updateStatus.mockResolvedValue(entry.workflow.pullRequest);
      workflowService.approve.mockRejectedValueOnce(new Error('No'));

      await updateWorkflowStatus(entry, 'pending_publish');

      expect(reviewNotice.current).toBeDefined();
      expect(workflowService.submitReview).not.toHaveBeenCalled();
    });

    test('fails when neither the approval nor the text can be submitted', async () => {
      workflowService.approve.mockRejectedValueOnce(new Error('No'));
      workflowService.submitReview.mockRejectedValueOnce(new Error('Down'));

      await expect(approveWithText()).rejects.toThrow('Down');
    });

    test('is kept as a comment when no approval is attempted', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_review');

      entry.workflow.pullRequest.fork = { owner: 'a', repo: 'b', editable: true };
      workflowService.updateStatus.mockResolvedValue(entry.workflow.pullRequest);

      await updateWorkflowStatus(entry, 'pending_publish', { reviewBody: 'Text' });

      expect(workflowService.approve).not.toHaveBeenCalled();
      expect(workflowService.submitReview).toHaveBeenCalledOnce();
    });

    test('is kept as a comment when the move doesn’t approve', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      workflowService.updateStatus.mockResolvedValue(entry.workflow.pullRequest);

      await updateWorkflowStatus(entry, 'draft', { reviewBody: 'Text' });

      expect(workflowService.withdrawApproval).toHaveBeenCalled();
      expect(workflowService.submitReview).toHaveBeenCalledOnce();

      workflowService.submitReview.mockClear();
      await updateWorkflowStatus(createEntry('cms/posts/hello'), 'pending_review', {
        reviewBody: 'Text',
      });
      expect(workflowService.submitReview).toHaveBeenCalledOnce();
    });

    test('isn’t submitted when the entry has no pull request yet', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      entry.workflow.pullRequest.number = undefined;

      await approveEntry(entry, { reviewedHeadSHA: undefined, reviewBody: 'Text' });

      expect(workflowService.submitReview).not.toHaveBeenCalled();
    });

    test('leaves reading the reviews to the caller when told to', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      entry.workflow.pullRequest.headSHA = 'abc';

      await approveEntry(entry, { reviewedHeadSHA: 'abc', skipReviewReload: true });
      expect(workflowService.approve).toHaveBeenCalled();
      expect(refreshReview).not.toHaveBeenCalled();

      await approveEntry(entry, { reviewedHeadSHA: 'abc' });
      expect(refreshReview).toHaveBeenCalledOnce();
    });

    test('approves an entry without moving it, once verified', async () => {
      const entry = createEntry('cms/posts/hello', 'pending_publish');

      entry.workflow.pullRequest.headSHA = 'abc';

      await approveEntry(entry, { reviewedHeadSHA: 'abc', reviewBody: 'Text' });

      expect(workflowService.updateStatus).not.toHaveBeenCalled();
      expect(workflowService.fetchMergeState).toHaveBeenCalled();
      expect(workflowService.approve).toHaveBeenCalledWith(entry.workflow.pullRequest, 'Text');

      await expect(approveEntry(entry, { reviewedHeadSHA: 'old' })).rejects.toThrow(
        'publish_refused',
      );
    });
  });

  describe('recordApproval', () => {
    test('doesn’t approve without a check of the pull request', async () => {
      vi.spyOn(console, 'warn').mockImplementationOnce(() => {});

      await recordApproval(
        createEntry('cms/posts/hello').workflow.pullRequest,
        /** @type {any} */ ({}),
      );

      expect(workflowService.approve).not.toHaveBeenCalled();
      expect(reviewNotice.current).toEqual({ key: 'workflow.review.approval_failed' });
    });
  });
});
