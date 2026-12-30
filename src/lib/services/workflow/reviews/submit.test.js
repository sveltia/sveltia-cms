import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isReadonly } from '$lib/services/config/readonly';
import { getUnpublishedEntryByBranch } from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { verifyAssetRequest } from '$lib/services/workflow/asset-requests';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { verifyChangeSet } from '$lib/services/workflow/change-sets';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';
import { loadReviewActivity } from '$lib/services/workflow/reviews/load';
import { getReviewPermissions, getReviewSubject } from '$lib/services/workflow/reviews/permissions';
import { parseBody } from '$lib/services/workflow/reviews/records';
import { getReviewSignature, isBotSession } from '$lib/services/workflow/reviews/session';
import {
  addComment,
  fetchReviewerCandidates,
  replyToComment,
  replyToThread,
  resolveComment,
  resolveThread,
  setReviewerRequest,
  submitEntryReview,
  submitRequestReview,
} from '$lib/services/workflow/reviews/submit';
import { getWorkflowService } from '$lib/services/workflow/service';
import {
  approveEntry,
  reviewPullRequest,
  updateWorkflowStatus,
} from '$lib/services/workflow/status';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key) }));
vi.mock('$lib/services/config/readonly', () => ({ isReadonly: vi.fn() }));
vi.mock('$lib/services/workflow', () => ({ getUnpublishedEntryByBranch: vi.fn() }));
vi.mock('$lib/services/workflow/asset-branch', async (importOriginal) => ({
  ...(await importOriginal()),
  assetRequests: { current: [] },
  /**
   * @param branch
   */
  /**
   * Check for an asset branch.
   * @param {string} branch Branch.
   * @returns {boolean} Result.
   */
  isAssetRequestBranch: (branch) => branch.includes('assets'),
}));
vi.mock('$lib/services/workflow/asset-requests', () => ({ verifyAssetRequest: vi.fn() }));
vi.mock('$lib/services/workflow/change-set-state', () => ({ changeSetRequests: { current: [] } }));
vi.mock('$lib/services/workflow/change-sets', () => ({ verifyChangeSet: vi.fn() }));
vi.mock('$lib/services/workflow/open-authoring', () => ({ openAuthoring: { current: false } }));
vi.mock('$lib/services/workflow/pull-request-author', () => ({ isPullRequestAuthor: vi.fn() }));
vi.mock('$lib/services/workflow/reviews/load', () => ({ loadReviewActivity: vi.fn() }));
vi.mock('$lib/services/workflow/reviews/permissions', async (importOriginal) => ({
  ...(await importOriginal()),
  getReviewPermissions: vi.fn(),
  getReviewSubject: vi.fn(),
}));
vi.mock('$lib/services/workflow/reviews/session', () => ({
  getReviewSignature: vi.fn(),
  isBotSession: vi.fn(),
}));

const { service } = vi.hoisted(() => ({
  service: {
    submitReview: vi.fn(),
    addReviewComment: vi.fn(),
    replyToThread: vi.fn(),
    resolveThread: vi.fn(),
    fetchReviewerCandidates: vi.fn(),
    setReviewerRequest: vi.fn(),
    fetchMergeState: vi.fn(),
    fetchBranchHead: vi.fn(),
  },
}));

vi.mock('$lib/services/workflow/service', () => ({
  getWorkflowService: vi.fn(),
}));
vi.mock('$lib/services/workflow/status', () => ({
  approveEntry: vi.fn(),
  reviewPullRequest: vi.fn(),
  updateWorkflowStatus: vi.fn(),
}));

/** @type {any} */
const pullRequest = { number: 1, branch: 'cms/posts/hello', headSHA: 'abc' };
/** @type {any} */
const entry = { workflow: { pullRequest, status: 'draft' } };
/** @type {any} */
const stages = ['draft', 'pending_review', 'pending_publish'];
const contributorState = /** @type {{ current: boolean }} */ (openAuthoring);

const all = {
  canComment: true,
  canRequestChanges: true,
  canApprove: true,
  canRequestReviewers: true,
  isAuthor: false,
};

/**
 * Set the stage of what is reviewed.
 * @param {string} stage Stage.
 * @param {string[]} [available] Stages it moves through.
 */
const setStage = (stage, available = stages) => {
  vi.mocked(getReviewSubject).mockImplementation(
    (subject) =>
      /** @type {any} */ ({
        pullRequest: subject.workflow?.pullRequest ?? subject,
        stage,
        stages: available,
      }),
  );
};

/**
 * Get the first review submitted.
 * @returns {any} Parsed body with verdict.
 */
const submitted = () => {
  const { verdict, body } = service.submitReview.mock.calls[0][1];

  return { verdict, ...parseBody(body) };
};

describe('workflow/reviews/submit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getWorkflowService).mockReturnValue(/** @type {any} */ (service));
    contributorState.current = false;
    vi.mocked(isReadonly).mockReturnValue(false);
    vi.mocked(isPullRequestAuthor).mockReturnValue(false);
    vi.mocked(isBotSession).mockReturnValue(false);
    vi.mocked(getReviewSignature).mockReturnValue(undefined);
    vi.mocked(getReviewPermissions).mockReturnValue(all);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(entry);
    setStage('pending_review');
    vi.mocked(updateWorkflowStatus).mockResolvedValue(/** @type {any} */ (entry));
    service.submitReview.mockResolvedValue(undefined);
    service.fetchMergeState.mockResolvedValue({ headSHA: 'abc' });
    service.fetchBranchHead.mockResolvedValue('abc');
  });

  describe('submitEntryReview()', () => {
    const base = { entry, reviewedHeadSHA: 'abc' };

    test('submits a comment without moving the entry, then reads the conversation', async () => {
      await submitEntryReview({ ...base, verdict: 'commented', summary: 'Hi' });

      expect(submitted()).toMatchObject({ verdict: 'commented', text: 'Hi' });
      expect(updateWorkflowStatus).not.toHaveBeenCalled();
      expect(loadReviewActivity).toHaveBeenCalledWith(pullRequest, { force: true });
    });

    test('asks for changes, then moves the entry back to Draft', async () => {
      await submitEntryReview({ ...base, verdict: 'changes_requested' });

      expect(submitted().verdict).toBe('changes_requested');
      expect(updateWorkflowStatus).toHaveBeenCalledWith(entry, 'draft', {
        reviewedHeadSHA: 'abc',
        skipReviewReload: true,
      });
      // The head of the branch is all that’s read, and the conversation once
      expect(service.fetchBranchHead).toHaveBeenCalledExactlyOnceWith('cms/posts/hello');
      expect(service.fetchMergeState).not.toHaveBeenCalled();
      expect(loadReviewActivity).toHaveBeenCalledExactlyOnceWith(pullRequest, { force: true });
    });

    test('leaves a draft where it is, and posts as a comment through the bot', async () => {
      setStage('draft');
      vi.mocked(isBotSession).mockReturnValue(true);
      vi.mocked(getReviewSignature).mockReturnValue({ name: 'Jane', login: 'jane' });

      await submitEntryReview({ ...base, verdict: 'changes_requested' });

      expect(submitted()).toMatchObject({
        verdict: 'commented',
        review: { verdict: 'changes_requested', commit: 'abc', by: { login: 'jane' } },
      });
      expect(updateWorkflowStatus).not.toHaveBeenCalled();
    });

    test('says when the review was submitted but the entry couldn’t be moved', async () => {
      vi.mocked(updateWorkflowStatus).mockRejectedValue(new Error('nope'));

      await expect(
        submitEntryReview({ ...base, verdict: 'changes_requested' }),
      ).rejects.toMatchObject({
        message: 'workflow.review.submitted_but_not_moved',
        cause: { reviewSubmitted: true },
      });
      expect(loadReviewActivity).toHaveBeenCalled();
    });

    test('approves by moving the entry to Ready with the review text', async () => {
      await submitEntryReview({ ...base, verdict: 'approved', summary: 'Good' });

      expect(updateWorkflowStatus).toHaveBeenCalledWith(entry, 'pending_publish', {
        reviewedHeadSHA: 'abc',
        reviewBody: expect.stringContaining('Good'),
        skipReviewReload: true,
      });
      expect(service.submitReview).not.toHaveBeenCalled();
      expect(approveEntry).not.toHaveBeenCalled();
    });

    test('posts no feedback on a pull request that has moved on at the host', async () => {
      service.fetchBranchHead.mockResolvedValue('new');

      await expect(submitEntryReview({ ...base, verdict: 'commented' })).rejects.toThrow(
        'publish_refused',
      );
      await expect(submitEntryReview({ ...base, verdict: 'changes_requested' })).rejects.toThrow(
        'publish_refused',
      );
      expect(service.submitReview).not.toHaveBeenCalled();
      expect(updateWorkflowStatus).not.toHaveBeenCalled();
    });

    test('takes a branch that’s gone for one that has changed', async () => {
      // With neither head known, the two mustn’t be taken for the same
      vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(
        /** @type {any} */ ({
          workflow: { pullRequest: { ...pullRequest, headSHA: undefined }, status: 'draft' },
        }),
      );
      service.fetchBranchHead.mockResolvedValue(undefined);

      await expect(
        submitEntryReview({ entry, reviewedHeadSHA: undefined, verdict: 'commented' }),
      ).rejects.toThrow('publish_refused');
      expect(service.submitReview).not.toHaveBeenCalled();
    });

    test('reads the pull request of a contributor’s fork for its head', async () => {
      const forked = { ...pullRequest, fork: { owner: 'jane', repo: 'site' } };

      const forkedEntry = /** @type {any} */ ({
        workflow: { pullRequest: forked, status: 'draft' },
      });

      vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(forkedEntry);
      await submitEntryReview({ ...base, entry: forkedEntry, verdict: 'commented' });

      expect(service.fetchMergeState).toHaveBeenCalledExactlyOnceWith(forked);
      expect(service.fetchBranchHead).not.toHaveBeenCalled();

      service.fetchMergeState.mockResolvedValue({ headSHA: undefined });
      await expect(
        submitEntryReview({ ...base, entry: forkedEntry, verdict: 'commented' }),
      ).rejects.toThrow('publish_refused');
    });

    test('reports an approval refused by the move, posting nothing', async () => {
      vi.mocked(updateWorkflowStatus).mockRejectedValueOnce(new Error('publish_refused'));

      await expect(submitEntryReview({ ...base, verdict: 'approved' })).rejects.toThrow(
        'publish_refused',
      );
      expect(service.submitReview).not.toHaveBeenCalled();
      expect(approveEntry).not.toHaveBeenCalled();
    });

    test('only approves an entry already Ready, or without that stage', async () => {
      setStage('pending_publish');
      await submitEntryReview({ ...base, verdict: 'approved' });

      setStage('draft', ['draft', 'pending_review']);
      await submitEntryReview({ ...base, verdict: 'approved' });

      expect(approveEntry).toHaveBeenCalledTimes(2);
      expect(approveEntry).toHaveBeenCalledWith(entry, {
        reviewedHeadSHA: 'abc',
        reviewBody: expect.any(String),
        skipReviewReload: true,
      });
      expect(updateWorkflowStatus).not.toHaveBeenCalled();
    });

    test('refuses a review of another version, or of an entry that is gone', async () => {
      await expect(
        submitEntryReview({ entry, reviewedHeadSHA: 'old', verdict: 'commented' }),
      ).rejects.toThrow('publish_refused');

      vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(undefined);
      await expect(submitEntryReview({ ...base, verdict: 'commented' })).rejects.toThrow(
        'publish_refused',
      );
      expect(service.submitReview).not.toHaveBeenCalled();
    });

    test('refuses a verdict the user can’t give', async () => {
      vi.mocked(getReviewPermissions).mockReturnValue({ ...all, canApprove: false });

      await expect(submitEntryReview({ ...base, verdict: 'approved' })).rejects.toThrow(
        'Not allowed',
      );
      await submitEntryReview({ ...base, verdict: 'commented', isBranchAuthor: true });
      expect(getReviewPermissions).toHaveBeenLastCalledWith(entry, { isBranchAuthor: true });
    });

    test('doesn’t submit the same review twice at once', async () => {
      const first = submitEntryReview({ ...base, verdict: 'commented' });

      await expect(submitEntryReview({ ...base, verdict: 'commented' })).rejects.toThrow(
        'Already being submitted',
      );
      await first;
      await submitEntryReview({ ...base, verdict: 'commented' });
      expect(service.submitReview).toHaveBeenCalledTimes(2);
    });
  });

  describe('submitRequestReview()', () => {
    /** @type {any} */
    const set = { number: 2, branch: 'cms/=changes/a', headSHA: 'abc' };
    /** @type {any} */
    const asset = { number: 3, branch: 'cms/=assets/b', headSHA: 'abc' };
    const move = vi.fn();

    /**
     * Submit a review.
     * @param {any} request Pull request.
     * @param {any} verdict Verdict.
     * @param {Record<string, any>} [props] Other arguments.
     * @returns {Promise<void>} Result.
     */
    const submit = (request, verdict, props = {}) =>
      submitRequestReview({
        pullRequest: request,
        reviewedHeadSHA: 'abc',
        verdict,
        move,
        ...props,
      });

    beforeEach(() => {
      /** @type {any} */ (changeSetRequests).current = [set];
      /** @type {any} */ (assetRequests).current = [asset];
    });

    test('refuses a request that has changed or gone', async () => {
      await expect(submit(set, 'commented', { reviewedHeadSHA: 'old' })).rejects.toThrow(
        'publish_refused',
      );
      await expect(submit({ ...set, branch: 'cms/=changes/x' }, 'commented')).rejects.toThrow(
        'publish_refused',
      );
    });

    test('comments, or asks for changes and moves back to Draft', async () => {
      await submit(set, 'commented');
      expect(move).not.toHaveBeenCalled();

      await submit(set, 'changes_requested');
      expect(move).toHaveBeenCalledWith('draft', { skipReviewReload: true });

      setStage('draft');
      move.mockClear();
      await submit(set, 'changes_requested');
      expect(move).not.toHaveBeenCalled();
    });

    test('posts no feedback on a request that has moved on at the host', async () => {
      service.fetchBranchHead.mockResolvedValue('new');

      await expect(submit(set, 'commented')).rejects.toThrow('publish_refused');
      await expect(submit(asset, 'changes_requested')).rejects.toThrow('publish_refused');
      expect(service.submitReview).not.toHaveBeenCalled();
      expect(move).not.toHaveBeenCalled();
    });

    test('says when the review was submitted but the move failed', async () => {
      move.mockRejectedValueOnce(new Error('nope'));

      await expect(submit(asset, 'changes_requested')).rejects.toMatchObject({
        cause: { reviewSubmitted: true },
      });
    });

    test('has the move approve the request with the review body', async () => {
      await submit(set, 'approved', { summary: 'Good' });
      await submit(asset, 'approved', { summary: 'Good' });

      expect(move).toHaveBeenCalledTimes(2);
      expect(move).toHaveBeenCalledWith('pending_publish', {
        reviewBody: expect.stringContaining('Good'),
        skipReviewReload: true,
      });
      expect(service.submitReview).not.toHaveBeenCalled();
      expect(reviewPullRequest).not.toHaveBeenCalled();
    });

    test.each([
      ['a change set', set, verifyChangeSet],
      ['asset files', asset, verifyAssetRequest],
    ])('only approves %s already Ready, once verified', async (_label, request, check) => {
      setStage('pending_publish');
      await submit(request, 'approved');

      expect(move).not.toHaveBeenCalled();
      expect(reviewPullRequest).toHaveBeenCalledWith(
        request,
        true,
        expect.any(Function),
        expect.any(String),
        { skipReviewReload: true },
      );

      const verify = /** @type {() => Promise<void>} */ (
        vi.mocked(reviewPullRequest).mock.calls[0][2]
      );

      service.fetchMergeState.mockResolvedValue('state');
      await verify();
      expect(check).toHaveBeenCalledWith(request, 'state');
    });
  });

  describe('conversation', () => {
    test('posts comments, replies and resolutions, then reads again', async () => {
      await addComment(pullRequest, ' <!-- x ');
      await replyToComment(pullRequest, 'a1', 'Reply');
      await resolveComment(pullRequest, { id: 'a1', label: 'Title' }, true);
      await replyToThread(pullRequest, 't', ' Yes ');
      await resolveThread(pullRequest, 't', true);

      const bodies = service.addReviewComment.mock.calls.map(([, body]) => body);

      expect(bodies[0]).toBe('&lt;!-- x');
      expect(parseBody(bodies[1])).toMatchObject({ reply: { to: 'a1' }, text: 'Reply' });
      expect(parseBody(bodies[2]).resolve).toEqual({ to: 'a1', resolved: true });
      expect(service.replyToThread).toHaveBeenCalledWith(pullRequest, 't', 'Yes');
      expect(service.resolveThread).toHaveBeenCalledWith(pullRequest, 't', true);
      expect(loadReviewActivity).toHaveBeenCalledTimes(5);
    });

    test('refuses without a number, when read-only, or for another contributor’s', async () => {
      await expect(addComment({ ...pullRequest, number: undefined }, 'a')).rejects.toThrow();
      vi.mocked(isReadonly).mockReturnValue(true);
      await expect(addComment(pullRequest, 'a')).rejects.toThrow();
      vi.mocked(isReadonly).mockReturnValue(false);
      contributorState.current = true;
      await expect(addComment(pullRequest, 'a')).rejects.toThrow();
      vi.mocked(isPullRequestAuthor).mockReturnValue(true);
      await addComment(pullRequest, 'a');
      await expect(
        setReviewerRequest(pullRequest, { login: 'a', name: 'a' }, true),
      ).rejects.toThrow();
      expect(service.setReviewerRequest).not.toHaveBeenCalled();
    });

    test('lists and asks reviewers', async () => {
      const reviewer = { login: 'a', name: 'A' };

      service.fetchReviewerCandidates.mockResolvedValue([reviewer]);

      await expect(fetchReviewerCandidates(pullRequest)).resolves.toEqual([reviewer]);
      await setReviewerRequest(pullRequest, reviewer, false);
      expect(service.setReviewerRequest).toHaveBeenCalledWith(pullRequest, reviewer, false);
    });
  });
});
