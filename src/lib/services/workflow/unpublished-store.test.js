import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { fileStates } from '$lib/services/contents/file/state';
import {
  allUnpublishedEntries,
  getUnpublishedEntryByBranch,
  publishingBranches,
} from '$lib/services/workflow';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import {
  removeUnpublishedEntry,
  settlePublishedEntry,
  upsertUnpublishedEntry,
} from '$lib/services/workflow/unpublished-store';
import { createEntry, workflowService } from '$lib/test/workflow';

const { additions } = vi.hoisted(() => ({
  additions: {
    cancelEntrySchedule: vi.fn(),
    recordScheduleCommit: vi.fn(),
    renewEntrySchedule: vi.fn(),
  },
}));

vi.mock('$lib/services/app/additions', () => ({ getAdditions: vi.fn(() => additions) }));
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
vi.mock('$lib/services/workflow/merge-checks', () => ({
  checkReviewedHead: vi.fn(),
  verifyMergeState: vi.fn(),
}));
vi.mock('$lib/services/workflow/assets', async (importOriginal) => ({
  ...(await importOriginal()),
  getUsedAssetPaths: vi.fn(() => new Set()),
}));

describe('workflow/unpublished-store', () => {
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

  describe('settlePublishedEntry', () => {
    test('takes over only what was read from the branch', () => {
      const existing = createEntry('cms/posts/hello');
      const [{ path }] = Object.values(existing.locales);

      fileStates.set(path, { leadingComment: '# Kept' });

      settlePublishedEntry({
        ...existing,
        branchFileRecord: {
          states: new Map(),
          arrayItems: new Map(),
          integerSources: new Map(),
        },
      });

      expect(fileStates.get(path)).toEqual({ leadingComment: '# Kept' });
      expect(allEntries.current[0]).not.toHaveProperty('branchFileRecord');
      fileStates.clear();
    });
  });

  describe('store helpers', () => {
    test('upserts and finds an entry by branch', () => {
      const entry = createEntry('cms/posts/hello');

      upsertUnpublishedEntry(entry);
      expect(getUnpublishedEntryByBranch('cms/posts/hello')).toBe(entry);

      const updated = createEntry('cms/posts/hello', 'pending_review');

      upsertUnpublishedEntry(updated);
      expect(allUnpublishedEntries.current).toHaveLength(1);
      expect(getUnpublishedEntryByBranch('cms/posts/hello')).toBe(updated);
    });

    test('removes an entry by branch', () => {
      upsertUnpublishedEntry(createEntry('cms/posts/hello'));
      upsertUnpublishedEntry(createEntry('cms/posts/world'));
      removeUnpublishedEntry('cms/posts/hello');

      expect(allUnpublishedEntries.current).toHaveLength(1);
      expect(getUnpublishedEntryByBranch('cms/posts/hello')).toBeUndefined();
    });
  });
});
