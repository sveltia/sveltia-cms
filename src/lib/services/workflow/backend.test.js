import { describe, expect, test, vi } from 'vitest';

import { loadChunk } from '$lib/services/app/dependencies';

import { getLazyWorkflowService } from './backend';

vi.mock('$lib/services/app/dependencies', () => ({
  loadChunk: vi.fn(),
}));

describe('getLazyWorkflowService()', () => {
  test('calls the methods of the implementation in the `workflow` chunk once it’s loaded', async () => {
    const pullRequests = [{ number: 1 }];
    const pullRequest = { number: 2 };

    const githubWorkflow = {
      fetchPullRequests: vi.fn(async () => pullRequests),
      publish: vi.fn(async () => undefined),
    };

    vi.mocked(loadChunk).mockResolvedValue({ githubWorkflow });

    const service = getLazyWorkflowService('githubWorkflow');

    expect(Object.keys(service)).toEqual([
      'fetchPullRequests',
      'savePullRequest',
      'updateStatus',
      'approve',
      'withdrawApproval',
      'fetchBranchHead',
      'fetchMergeState',
      'fetchUnchangedPaths',
      'fetchPullRequestCommits',
      'publish',
      'discard',
      'createBranch',
      'openRequest',
      'deleteBranch',
      'fetchReviewStates',
      'fetchReviewActivity',
      'submitReview',
      'addReviewComment',
      'replyToThread',
      'resolveThread',
      'fetchReviewerCandidates',
      'setReviewerRequest',
    ]);
    expect(loadChunk).not.toHaveBeenCalled();

    await expect(service.fetchPullRequests()).resolves.toBe(pullRequests);
    await service.publish(/** @type {any} */ (pullRequest));

    expect(githubWorkflow.publish).toHaveBeenCalledExactlyOnceWith(pullRequest);
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('workflow');
  });
});
