import { describe, expect, test, vi } from 'vitest';

import {
  checkReviewedHead,
  createChangesRefusal,
  findRefusedPaths,
} from '$lib/services/workflow/merge-checks';
import { findOutdatedRewrites } from '$lib/services/workflow/outdated-rewrites';
import { verifyReviewedEntry, verifyShownEntry } from '$lib/services/workflow/verify-entry';

vi.mock('$lib/services/workflow/merge-checks', () => ({
  checkReviewedHead: vi.fn(),
  createChangesRefusal: vi.fn(async () => new Error('publish_refused')),
  findRefusedPaths: vi.fn(async () => []),
}));
vi.mock('$lib/services/workflow/outdated-rewrites', () => ({ findOutdatedRewrites: vi.fn() }));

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

    await expect(verifyShownEntry(workflow, entry)).resolves.toEqual({ mergeState });
    expect(workflow.fetchMergeState).toHaveBeenCalledExactlyOnceWith(entry.workflow.pullRequest);
    expect(findRefusedPaths).toHaveBeenCalledExactlyOnceWith(
      entry,
      mergeState,
      workflow.fetchUnchangedPaths,
    );
    expect(findOutdatedRewrites).not.toHaveBeenCalled();
  });

  test('passes a refusal on', async () => {
    const { workflow, entry } = setUp();

    vi.mocked(findRefusedPaths).mockRejectedValueOnce(new Error('publish_refused'));

    await expect(verifyShownEntry(workflow, entry)).rejects.toThrow('publish_refused');
  });

  test('tells how to bring outdated rewrites up to date', async () => {
    const { workflow, entry } = setUp();
    const outdated = { changes: [], mergeable: true };

    vi.mocked(findRefusedPaths).mockResolvedValueOnce(['home.md']);
    vi.mocked(findOutdatedRewrites).mockResolvedValueOnce(outdated);

    await expect(verifyShownEntry(workflow, entry)).resolves.toEqual({ mergeState, outdated });
    expect(findOutdatedRewrites).toHaveBeenCalledExactlyOnceWith(entry, mergeState, ['home.md']);
  });

  test('refuses files that aren’t outdated rewrites', async () => {
    const { workflow, entry } = setUp();

    vi.mocked(findRefusedPaths).mockResolvedValueOnce(['home.md']);
    vi.mocked(findOutdatedRewrites).mockResolvedValueOnce(undefined);

    await expect(verifyShownEntry(workflow, entry)).rejects.toThrow('publish_refused');
    expect(createChangesRefusal).toHaveBeenCalledExactlyOnceWith(entry, mergeState, ['home.md']);
  });
});

describe('verifyReviewedEntry()', () => {
  test('checks the reviewed version before reading the pull request', async () => {
    const { workflow, entry } = setUp();

    await expect(verifyReviewedEntry(workflow, entry, 'abc')).resolves.toBeUndefined();
    expect(checkReviewedHead).toHaveBeenCalledExactlyOnceWith(entry, 'abc');
    expect(checkReviewedHead).toHaveBeenCalledBefore(workflow.fetchMergeState);
  });

  test('takes outdated rewrites only if they can be merged as they are', async () => {
    const { workflow, entry } = setUp();
    const changes = /** @type {any[]} */ ([{ action: 'update', path: 'home.md', data: '' }]);

    vi.mocked(findRefusedPaths).mockResolvedValueOnce(['home.md']);
    vi.mocked(findOutdatedRewrites).mockResolvedValueOnce({ changes, mergeable: true });
    await expect(verifyReviewedEntry(workflow, entry, 'abc')).resolves.toBeUndefined();

    vi.mocked(findRefusedPaths).mockResolvedValueOnce(['home.md']);
    vi.mocked(findOutdatedRewrites).mockResolvedValueOnce({ changes, mergeable: false });
    await expect(verifyReviewedEntry(workflow, entry, 'abc')).rejects.toMatchObject({
      message: 'publish_refused',
      cause: { reason: 'other_changes', paths: ['home.md'] },
    });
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
