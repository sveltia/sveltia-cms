import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { loadChunk } from '$lib/services/app/dependencies';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { unpublishedEntriesLoaded, unpublishedEntriesLoading } from '$lib/services/workflow';
import { workflowServices } from '$lib/services/workflow/backend';
import {
  addReviewComment,
  checkForWorkflowChanges,
  deleteWorkflowEntries,
  discardWorkflowEntries,
  discardWorkflowEntry,
  fetchReviewerCandidates,
  loadReviewActivity,
  loadUnpublishedEntries,
  publishReviewedEntry,
  publishWorkflowEntry,
  reloadUnpublishedEntries,
  replyToComment,
  replyToThread,
  resolveComment,
  resolveThread,
  saveWorkflowChanges,
  setReviewerRequest,
  submitEntryReview,
  submitRequestReview,
  updateWorkflowStatus,
} from '$lib/services/workflow/operations';
import { getReadyWorkflow, startLoadingPullRequests } from '$lib/services/workflow/ready';

vi.mock('$lib/services/app/dependencies', () => ({
  loadChunk: vi.fn(),
}));

const { loadingState, loadedState, finishLoading } = vi.hoisted(() => {
  const loading = { current: false };
  const loaded = { current: false };

  return {
    loadingState: loading,
    loadedState: loaded,
    /**
     * Mark the entries as loaded, like `finishLoadingUnpublishedEntries()`.
     */
    finishLoading: () => {
      loading.current = false;
      loaded.current = true;
    },
  };
});

vi.mock('$lib/services/workflow', () => ({
  unpublishedEntriesLoading: loadingState,
  unpublishedEntriesLoaded: loadedState,
  finishLoadingUnpublishedEntries: finishLoading,
}));

vi.mock('$lib/services/workflow/ready', () => ({
  getReadyWorkflow: vi.fn(),
  startLoadingPullRequests: vi.fn(),
}));

/**
 * Create the operations the `workflow` chunk exports, each resolving to its own name.
 * @returns {Record<string, import('vitest').Mock>} Operations.
 */
const createChunk = () =>
  Object.fromEntries(
    [
      'saveWorkflowChanges',
      'updateWorkflowStatus',
      'publishWorkflowEntry',
      'publishReviewedEntry',
      'discardWorkflowEntry',
      'discardWorkflowEntries',
      'deleteWorkflowEntries',
      'loadUnpublishedEntries',
      'reloadUnpublishedEntries',
      'checkForWorkflowChanges',
      'loadReviewActivity',
      'submitEntryReview',
      'submitRequestReview',
      'addReviewComment',
      'replyToComment',
      'resolveComment',
      'replyToThread',
      'resolveThread',
      'fetchReviewerCandidates',
      'setReviewerRequest',
    ].map((name) => [name, vi.fn(async () => name)]),
  );

describe('workflow/operations', () => {
  /** @type {Record<string, import('vitest').Mock>} */
  let chunk;

  beforeEach(() => {
    workflowServices.reset();
    chunk = createChunk();
    vi.mocked(loadChunk).mockResolvedValue(chunk);
    vi.mocked(getReadyWorkflow).mockReturnValue(/** @type {any} */ ({}));
    unpublishedEntriesLoaded.current = true;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each([
    ['saveWorkflowChanges', saveWorkflowChanges],
    ['updateWorkflowStatus', updateWorkflowStatus],
    ['publishWorkflowEntry', publishWorkflowEntry],
    ['publishReviewedEntry', publishReviewedEntry],
    ['discardWorkflowEntry', discardWorkflowEntry],
    ['discardWorkflowEntries', discardWorkflowEntries],
    ['deleteWorkflowEntries', deleteWorkflowEntries],
    ['loadReviewActivity', loadReviewActivity],
    ['submitEntryReview', submitEntryReview],
    ['submitRequestReview', submitRequestReview],
    ['addReviewComment', addReviewComment],
    ['replyToComment', replyToComment],
    ['resolveComment', resolveComment],
    ['replyToThread', replyToThread],
    ['resolveThread', resolveThread],
    ['fetchReviewerCandidates', fetchReviewerCandidates],
    ['setReviewerRequest', setReviewerRequest],
  ])('%s() calls its counterpart in the `workflow` chunk', async (name, operation) => {
    const args = [{ id: 'entry' }, 'pending_review'];

    // @ts-ignore
    await expect(operation(...args)).resolves.toBe(name);
    expect(chunk[name]).toHaveBeenCalledExactlyOnceWith(...args);
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('workflow');
  });

  describe('loadUnpublishedEntries()', () => {
    test('loads the entries from the pull requests being retrieved', async () => {
      const pullRequests = Promise.resolve([]);

      vi.mocked(startLoadingPullRequests).mockReturnValue(pullRequests);
      await loadUnpublishedEntries();
      expect(chunk.loadUnpublishedEntries).toHaveBeenCalledExactlyOnceWith(pullRequests);
    });

    test('marks the entries as loaded when the chunk fails to load', async () => {
      const error = new Error('Failed to fetch the chunk');

      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.mocked(loadChunk).mockRejectedValue(error);
      unpublishedEntriesLoaded.current = false;
      unpublishedEntriesLoading.current = true;

      await expect(loadUnpublishedEntries(Promise.reject(new Error('aborted')))).resolves.toBe(
        undefined,
      );
      // eslint-disable-next-line no-console
      expect(console.error).toHaveBeenCalledWith(error);
      expect(unpublishedEntriesLoaded.current).toBe(true);
      expect(unpublishedEntriesLoading.current).toBe(false);
    });

    test('leaves the state of a newer session alone when the chunk fails to load', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.mocked(loadChunk).mockImplementation(async () => {
        dataGeneration.current += 1;
        throw new Error('Failed to fetch the chunk');
      });
      unpublishedEntriesLoaded.current = false;
      unpublishedEntriesLoading.current = true;

      await loadUnpublishedEntries(Promise.resolve([]));
      expect(unpublishedEntriesLoaded.current).toBe(false);
      expect(unpublishedEntriesLoading.current).toBe(true);
    });

    test('fetches nothing without pull requests to load', async () => {
      vi.mocked(startLoadingPullRequests).mockReturnValue(undefined);
      await loadUnpublishedEntries();
      await loadUnpublishedEntries(undefined);
      expect(loadChunk).not.toHaveBeenCalled();
    });
  });

  describe('reloadUnpublishedEntries()', () => {
    test('reloads the entries through the `workflow` chunk', async () => {
      await expect(reloadUnpublishedEntries({ fresh: true })).resolves.toBe(
        'reloadUnpublishedEntries',
      );
      expect(chunk.reloadUnpublishedEntries).toHaveBeenCalledExactlyOnceWith({ fresh: true });
    });

    test('fetches nothing without Editorial Workflow in use, or before the entries are loaded', async () => {
      vi.mocked(getReadyWorkflow).mockReturnValueOnce(undefined);
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      unpublishedEntriesLoaded.current = false;
      await expect(reloadUnpublishedEntries()).resolves.toBe(false);
      expect(loadChunk).not.toHaveBeenCalled();
    });
  });

  describe('checkForWorkflowChanges()', () => {
    test('checks for changes through the `workflow` chunk', async () => {
      await expect(checkForWorkflowChanges({ maxAge: 0 })).resolves.toBe('checkForWorkflowChanges');
      expect(chunk.checkForWorkflowChanges).toHaveBeenCalledExactlyOnceWith({ maxAge: 0 });
    });

    test('fetches nothing without Editorial Workflow in use', async () => {
      vi.mocked(getReadyWorkflow).mockReturnValue(undefined);
      await expect(checkForWorkflowChanges()).resolves.toBe(false);
      expect(loadChunk).not.toHaveBeenCalled();
    });
  });
});
