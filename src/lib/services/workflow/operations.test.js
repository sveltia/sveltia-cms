import { beforeEach, describe, expect, test, vi } from 'vitest';

import { loadChunk } from '$lib/services/app/dependencies';
import { unpublishedEntriesLoaded } from '$lib/services/workflow';
import { workflowServices } from '$lib/services/workflow/backend';
import {
  checkForWorkflowChanges,
  deleteWorkflowEntries,
  discardWorkflowEntries,
  discardWorkflowEntry,
  loadUnpublishedEntries,
  publishReviewedEntry,
  publishWorkflowEntry,
  reloadUnpublishedEntries,
  saveWorkflowChanges,
  updateWorkflowStatus,
} from '$lib/services/workflow/operations';
import { getReadyWorkflow, startLoadingPullRequests } from '$lib/services/workflow/ready';

vi.mock('$lib/services/app/dependencies', () => ({
  loadChunk: vi.fn(),
}));

vi.mock('$lib/services/workflow', () => ({
  unpublishedEntriesLoaded: { current: false },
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

  test.each([
    ['saveWorkflowChanges', saveWorkflowChanges],
    ['updateWorkflowStatus', updateWorkflowStatus],
    ['publishWorkflowEntry', publishWorkflowEntry],
    ['publishReviewedEntry', publishReviewedEntry],
    ['discardWorkflowEntry', discardWorkflowEntry],
    ['discardWorkflowEntries', discardWorkflowEntries],
    ['deleteWorkflowEntries', deleteWorkflowEntries],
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
