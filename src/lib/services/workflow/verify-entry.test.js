import { describe, expect, test, vi } from 'vitest';

import { checkReviewedHead, verifyMergeState } from '$lib/services/workflow/merge-checks';
import { verifyReviewedEntry, verifyShownEntry } from '$lib/services/workflow/verify-entry';

vi.mock('$lib/services/workflow/merge-checks', () => ({
  checkReviewedHead: vi.fn(),
  verifyMergeState: vi.fn(),
}));

const mergeState = { headSHA: 'abc', files: [] };

/**
 * Create a workflow service and an unpublished entry.
 * @returns {{ workflow: any, entry: any }} Service and entry.
 */
const setUp = () => ({
  workflow: { fetchMergeState: vi.fn(async () => mergeState), fetchUnchangedPaths: vi.fn() },
  entry: { workflow: { pullRequest: { number: 1, headSHA: 'abc' } } },
});

describe('verifyShownEntry()', () => {
  test('reads the pull request afresh and checks it against the entry', async () => {
    const { workflow, entry } = setUp();

    await expect(verifyShownEntry(workflow, entry)).resolves.toBe(mergeState);
    expect(workflow.fetchMergeState).toHaveBeenCalledExactlyOnceWith(entry.workflow.pullRequest);
    expect(verifyMergeState).toHaveBeenCalledExactlyOnceWith(
      entry,
      mergeState,
      workflow.fetchUnchangedPaths,
    );
  });

  test('passes a refusal on', async () => {
    const { workflow, entry } = setUp();

    vi.mocked(verifyMergeState).mockRejectedValueOnce(new Error('publish_refused'));

    await expect(verifyShownEntry(workflow, entry)).rejects.toThrow('publish_refused');
  });
});

describe('verifyReviewedEntry()', () => {
  test('checks the reviewed version before reading the pull request', async () => {
    const { workflow, entry } = setUp();

    await expect(verifyReviewedEntry(workflow, entry, 'abc')).resolves.toBe(mergeState);
    expect(checkReviewedHead).toHaveBeenCalledExactlyOnceWith(entry, 'abc');
    expect(checkReviewedHead).toHaveBeenCalledBefore(workflow.fetchMergeState);
  });

  test('reads nothing when another version has been reviewed', async () => {
    const { workflow, entry } = setUp();

    vi.mocked(checkReviewedHead).mockImplementationOnce(() => {
      throw new Error('publish_refused');
    });

    await expect(verifyReviewedEntry(workflow, entry, 'old')).rejects.toThrow('publish_refused');
    expect(workflow.fetchMergeState).not.toHaveBeenCalled();
  });
});
