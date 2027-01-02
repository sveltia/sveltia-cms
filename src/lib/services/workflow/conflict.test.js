import { beforeEach, describe, expect, test, vi } from 'vitest';

import { detectEntryConflict } from '$lib/services/contents/draft/save/conflict';
import { detectWorkflowConflict } from '$lib/services/workflow/conflict';
import { reloadUnpublishedEntries } from '$lib/services/workflow/operations';

// `backend.current` is derived state, so it’s read-only on the real module. The mock stands in
// with a plain object the tests can point at whichever backend they need
const { backend, getUnpublishedEntryByDraft } = vi.hoisted(() => ({
  backend: /** @type {{ current: any }} */ ({ current: undefined }),
  getUnpublishedEntryByDraft: vi.fn(),
}));

vi.mock('$lib/services/backends', () => ({ backend }));
vi.mock('$lib/services/contents/draft/save/conflict', async (importOriginal) => ({
  ...(await importOriginal()),
  detectEntryConflict: vi.fn(),
}));
vi.mock('$lib/services/workflow', () => ({ getUnpublishedEntryByDraft }));
vi.mock('$lib/services/workflow/operations', () => ({ reloadUnpublishedEntries: vi.fn() }));

/** The branch head the draft last committed. */
const HEAD = 'abc123';

/**
 * Build a draft editing an entry that already has a pull request.
 * @param {object} [overrides] Draft properties to override.
 * @returns {any} Draft.
 */
const createDraft = (overrides = {}) => ({
  isNew: false,
  collectionName: 'posts',
  fileName: undefined,
  originalEntry: {
    id: 'posts/hello',
    slug: 'hello',
    locales: { _default: { content: { title: 'Hello' } } },
    workflow: { pullRequest: { branch: 'cms/posts/hello', headSHA: HEAD } },
  },
  ...overrides,
});

describe('detectWorkflowConflict', () => {
  /** @type {any} */
  let fetchBranchHead;

  beforeEach(() => {
    fetchBranchHead = vi.fn(async () => HEAD);
    backend.current = { workflow: { fetchBranchHead } };
    vi.mocked(reloadUnpublishedEntries).mockResolvedValue(false);
    getUnpublishedEntryByDraft.mockReturnValue(undefined);
  });

  test('reports nothing when the branch is where the draft left it', async () => {
    await expect(detectWorkflowConflict(createDraft())).resolves.toBeUndefined();

    expect(fetchBranchHead).toHaveBeenCalledWith('cms/posts/hello');
    // The head is a small request; only a branch that has moved costs the reload
    expect(reloadUnpublishedEntries).not.toHaveBeenCalled();
  });

  test('reports a colleague’s change to the entry', async () => {
    const current = {
      id: 'posts/hello',
      locales: { _default: { content: { title: 'Hello again' } } },
    };

    fetchBranchHead.mockResolvedValue('def456');
    getUnpublishedEntryByDraft.mockReturnValue(current);

    await expect(detectWorkflowConflict(createDraft())).resolves.toEqual({
      type: 'modified',
      entry: current,
      canOverwrite: true,
    });

    // A reload already in flight may have listed the pull requests before the branch moved
    expect(reloadUnpublishedEntries).toHaveBeenCalledWith({ fresh: true });
  });

  test('compares with the entry as it was when the reload fails', async () => {
    const error = new Error('Failed to send the request');
    const spy = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const draft = createDraft();

    fetchBranchHead.mockResolvedValue('def456');
    vi.mocked(reloadUnpublishedEntries).mockRejectedValue(error);
    getUnpublishedEntryByDraft.mockReturnValue(draft.originalEntry);

    await expect(detectWorkflowConflict(draft)).resolves.toBeUndefined();

    expect(spy).toHaveBeenCalledWith('Failed to reload the unpublished entries.', error);
    spy.mockRestore();
  });

  test('reports the entry as deleted when it’s gone from the branch', async () => {
    fetchBranchHead.mockResolvedValue('def456');
    getUnpublishedEntryByDraft.mockReturnValue(undefined);

    await expect(detectWorkflowConflict(createDraft())).resolves.toEqual({
      type: 'deleted',
      canOverwrite: true,
    });
  });

  test('reports nothing when the branch moved without touching the entry', async () => {
    // Someone committed an asset, or rewrote the file without changing what it says
    const draft = createDraft();

    fetchBranchHead.mockResolvedValue('def456');
    getUnpublishedEntryByDraft.mockReturnValue({
      id: 'posts/hello',
      locales: draft.originalEntry.locales,
    });

    await expect(detectWorkflowConflict(draft)).resolves.toBeUndefined();
  });

  test('refuses to save over the change to an entry stored with the others', async () => {
    const draft = createDraft();

    draft.originalEntry.arrayIndex = 2;
    fetchBranchHead.mockResolvedValue('def456');
    getUnpublishedEntryByDraft.mockReturnValue({
      id: 'posts/hello',
      locales: { _default: { content: { title: 'Hello again' } } },
    });

    await expect(detectWorkflowConflict(draft)).resolves.toMatchObject({ canOverwrite: false });
  });

  test('drops the pull request of a branch that is gone, with nothing to save over', async () => {
    // Merged or closed outside the CMS: the reload takes the pull request off the store, so the
    // save starts a new one rather than failing on the missing branch
    fetchBranchHead.mockResolvedValue(undefined);

    await expect(detectWorkflowConflict(createDraft())).resolves.toBeUndefined();
    expect(reloadUnpublishedEntries).toHaveBeenCalledWith({ fresh: true });
    expect(getUnpublishedEntryByDraft).not.toHaveBeenCalled();
  });

  test('lets the save go ahead when the branch can’t be read', async () => {
    const error = new Error('Failed to send the request');
    const spy = vi.spyOn(console, 'error').mockReturnValue(undefined);

    fetchBranchHead.mockRejectedValue(error);

    await expect(detectWorkflowConflict(createDraft())).resolves.toBeUndefined();

    expect(spy).toHaveBeenCalledWith('Failed to check the workflow branch for changes.', error);
    spy.mockRestore();
  });

  test('reports nothing for a draft with nothing to overwrite', async () => {
    // A new entry has no branch yet, and neither has a pull request with no head on record
    await expect(detectWorkflowConflict(createDraft({ isNew: true }))).resolves.toBeUndefined();
    await expect(
      detectWorkflowConflict(createDraft({ originalEntry: undefined })),
    ).resolves.toBeUndefined();
    await expect(
      detectWorkflowConflict(
        createDraft({
          originalEntry: {
            id: 'posts/hello',
            locales: {},
            workflow: { pullRequest: { branch: 'cms/posts/hello' } },
          },
        }),
      ),
    ).resolves.toBeUndefined();

    expect(fetchBranchHead).not.toHaveBeenCalled();
    expect(detectEntryConflict).not.toHaveBeenCalled();
  });

  describe('first draft of a published entry', () => {
    const originalEntry = {
      id: 'posts/hello',
      slug: 'hello',
      locales: { _default: { content: { title: 'Hello' } } },
    };

    test('compares with the configured branch', async () => {
      const draft = createDraft({ originalEntry });
      const conflict = /** @type {any} */ ({ type: 'modified', canOverwrite: true });

      vi.mocked(detectEntryConflict).mockResolvedValue(conflict);

      await expect(detectWorkflowConflict(draft)).resolves.toBe(conflict);

      expect(detectEntryConflict).toHaveBeenCalledWith(draft);
      expect(fetchBranchHead).not.toHaveBeenCalled();
    });

    test('compares with a draft someone has started since, which the save goes onto', async () => {
      const current = {
        id: 'posts/hello',
        locales: { _default: { content: { title: 'Hello again' } } },
      };

      vi.mocked(detectEntryConflict).mockImplementation(async () => {
        // The repository check can be what lists the pull request
        getUnpublishedEntryByDraft.mockReturnValue(current);

        return undefined;
      });

      await expect(detectWorkflowConflict(createDraft({ originalEntry }))).resolves.toEqual({
        type: 'modified',
        entry: current,
        canOverwrite: true,
      });
    });

    test('reports nothing when that draft has the same content', async () => {
      vi.mocked(detectEntryConflict).mockResolvedValue({ type: 'modified', canOverwrite: true });
      getUnpublishedEntryByDraft.mockReturnValue({ ...originalEntry });

      await expect(detectWorkflowConflict(createDraft({ originalEntry }))).resolves.toBeUndefined();
    });
  });

  test('reports nothing without a backend that supports the workflow', async () => {
    backend.current = {};

    await expect(detectWorkflowConflict(createDraft())).resolves.toBeUndefined();
  });
});
