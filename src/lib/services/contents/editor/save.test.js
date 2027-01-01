import { beforeEach, describe, expect, test, vi } from 'vitest';

import { saveProgress } from '$lib/services/backends/commit-progress';
import { cmsConfig } from '$lib/services/config';
import { duplicateDraft } from '$lib/services/contents/draft/create/duplicate';
import { saveEntry } from '$lib/services/contents/draft/save';
import { validateDraft } from '$lib/services/contents/draft/validate';
import { moveChat } from '$lib/services/contents/editor/assistant/storage';
import { awaitPendingFieldUpdates } from '$lib/services/contents/editor/pending';
import { duplicateEntryDraft, saveEntryDraftFlow } from '$lib/services/contents/editor/save';
import { env } from '$lib/services/user/env.svelte';
import { getUnpublishedEntryById } from '$lib/services/workflow';
import { publishWorkflowEntry, updateWorkflowStatus } from '$lib/services/workflow/operations';

vi.mock('$lib/services/contents/draft/create/duplicate', () => ({ duplicateDraft: vi.fn() }));
vi.mock('$lib/services/contents/draft/save', () => ({ saveEntry: vi.fn() }));
vi.mock('$lib/services/contents/draft/validate', () => ({ validateDraft: vi.fn() }));
vi.mock('$lib/services/contents/draft/validate/reveal', () => ({
  countEntryInvalidFields: vi.fn(() => 3),
  getEntryErrorMessages: vi.fn(() => ['No']),
}));
vi.mock('$lib/services/contents/editor/assistant/storage', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  moveChat: vi.fn(async () => {}),
}));
vi.mock('$lib/services/contents/editor/pending', () => ({
  awaitPendingFieldUpdates: vi.fn(async () => {}),
}));
vi.mock('$lib/services/workflow', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getUnpublishedEntryById: vi.fn(),
}));
vi.mock('$lib/services/workflow/operations', () => ({
  publishWorkflowEntry: vi.fn(),
  updateWorkflowStatus: vi.fn(),
}));
vi.mock('$lib/services/workflow/errors', () => ({
  getWorkflowErrorMessage: vi.fn((ex, fallback) => `${fallback}: ${ex.message}`),
}));

/**
 * Create a draft and the state holding it.
 * @param {Record<string, any>} [props] Draft properties.
 * @returns {any} Entry draft state.
 */
const createState = (props = {}) => ({
  current: {
    isNew: false,
    collection: { name: 'posts' },
    collectionName: 'posts',
    validities: {},
    ...props,
  },
  modified: true,
});

/**
 * Get the default arguments.
 * @param {any} entryDraft Entry draft state.
 * @returns {any} Arguments.
 */
const getArgs = (entryDraft) => ({
  entryDraft,
  useWorkflow: vi.fn(() => false),
  askForReview: vi.fn(async () => true),
  closeOnSave: vi.fn(() => true),
});

describe('saveEntryDraftFlow()', () => {
  beforeEach(() => {
    vi.mocked(validateDraft).mockResolvedValue(/** @type {any} */ ({ valid: true }));
    // The entry just saved is in the store, still in the drafting stage
    vi.mocked(getUnpublishedEntryById).mockReturnValue(
      /** @type {any} */ ({ workflow: { status: 'draft' } }),
    );
  });

  test('saves the draft and closes the editor', async () => {
    // An existing entry keeps its AI Assistant chat where it is
    const entryDraft = createState({ originalEntry: { subPath: 'hello' } });
    const savedEntry = { subPath: 'hello' };

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ (savedEntry));

    expect(await saveEntryDraftFlow({ ...getArgs(entryDraft), skipCI: true })).toEqual({
      type: 'saved',
      savedEntry,
      statusError: undefined,
      path: undefined,
      next: 'close',
    });
    expect(awaitPendingFieldUpdates).toHaveBeenCalled();
    expect(moveChat).not.toHaveBeenCalled();
    expect(saveEntry).toHaveBeenCalledWith({
      draft: entryDraft.current,
      skipCI: true,
      overwrite: false,
      publish: false,
    });
  });

  test('reports the files to prepare while saving, and clears the report afterwards', async () => {
    const files = { 'blob:1': {}, 'blob:2': {}, 'blob:3': {} };
    /** @type {any} */
    let reported;

    vi.mocked(saveEntry).mockImplementation(async () => {
      reported = saveProgress.current;

      return /** @type {any} */ ({});
    });

    await saveEntryDraftFlow(getArgs(createState({ files })));

    expect(reported).toMatchObject({ phase: 'preparing', done: 0, total: 3 });
    expect(saveProgress.current).toBeUndefined();
  });

  test('clears the progress when the save fails', async () => {
    vi.mocked(saveEntry).mockImplementation(async () => {
      throw new Error('Failed');
    });

    await saveEntryDraftFlow(getArgs(createState({ files: { 'blob:1': {}, 'blob:2': {} } })));

    expect(saveProgress.current).toBeUndefined();
  });

  test('resets the draft when the editor stays open', async () => {
    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({}));

    expect(
      await saveEntryDraftFlow({ ...getArgs(createState()), closeOnSave: vi.fn(() => false) }),
    ).toMatchObject({ type: 'saved', next: 'reset' });
  });

  test('keeps a singleton open unless singletons are all there is', async () => {
    const singletons = { name: '_singletons', files: [{ name: 'team' }] };
    const args = getArgs(createState({ collection: singletons, collectionName: '_singletons' }));

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({}));

    try {
      // Closing the editor would land on the posts, which have nothing to do with the singleton
      cmsConfig.current = /** @type {any} */ ({
        collections: [{ name: 'posts', folder: 'content/posts', fields: [] }],
      });
      expect(await saveEntryDraftFlow(args)).toMatchObject({ type: 'saved', next: 'reset' });

      // A small screen goes back to the collection list, which lists the singletons
      env.isSmallScreen = true;
      expect(await saveEntryDraftFlow(args)).toMatchObject({ type: 'saved', next: 'close' });
      env.isSmallScreen = false;

      // Closing it goes back to the singleton list
      cmsConfig.current = /** @type {any} */ ({ collections: [] });
      expect(await saveEntryDraftFlow(args)).toMatchObject({ type: 'saved', next: 'close' });
    } finally {
      cmsConfig.current = undefined;
      env.isSmallScreen = false;
    }
  });

  test('closes a singleton with the `admin` option, which has a list of its own', async () => {
    const singletons = { name: '_singletons', files: [{ name: 'site' }] };

    const args = getArgs(
      createState({
        collection: singletons,
        collectionName: '_singletons',
        collectionFile: { name: 'site', admin: true },
      }),
    );

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({}));

    try {
      cmsConfig.current = /** @type {any} */ ({
        collections: [{ name: 'posts', folder: 'content/posts', fields: [] }],
      });
      expect(await saveEntryDraftFlow(args)).toMatchObject({ type: 'saved', next: 'close' });
    } finally {
      cmsConfig.current = undefined;
    }
  });

  test('moves the AI Assistant chat along with an entry whose path has changed', async () => {
    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ subPath: 'hi' }));
    await saveEntryDraftFlow(getArgs(createState({ originalEntry: { subPath: 'hello' } })));
    expect(moveChat).toHaveBeenCalledExactlyOnceWith(['posts', 'hello'], ['posts', 'hi']);
  });

  test('gives the path of a new entry, and moves its AI Assistant chat to it', async () => {
    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ subPath: 'a b/c' }));

    expect(await saveEntryDraftFlow(getArgs(createState({ isNew: true, id: 'd1' })))).toMatchObject(
      { path: '/collections/posts/entries/a%20b/c' },
    );
    expect(moveChat).toHaveBeenCalledWith(['posts', '?_draft=d1'], ['posts', 'a b/c']);
    expect(
      await saveEntryDraftFlow(
        getArgs(createState({ isNew: true, collectionFile: { name: 'about' } })),
      ),
    ).toMatchObject({ path: '/collections/posts/entries/about' });
  });

  test('skips an unchanged entry or a closed draft', async () => {
    const entryDraft = createState();

    entryDraft.modified = false;
    expect(await saveEntryDraftFlow(getArgs(entryDraft))).toEqual({ type: 'skipped' });

    const closed = createState();

    vi.mocked(awaitPendingFieldUpdates).mockImplementationOnce(async () => {
      closed.current = null;
    });
    expect(await saveEntryDraftFlow(getArgs(closed))).toEqual({ type: 'skipped' });
    expect(saveEntry).not.toHaveBeenCalled();
  });

  test('leaves the editor alone when another draft has been opened during the save', async () => {
    const entryDraft = createState();
    const savedEntry = {};

    vi.mocked(saveEntry).mockImplementation(async () => {
      entryDraft.current = {};

      return /** @type {any} */ (savedEntry);
    });

    expect(await saveEntryDraftFlow(getArgs(entryDraft))).toEqual({ type: 'saved', savedEntry });
  });

  test('sends a draft for review when the user agrees', async () => {
    const savedEntry = { workflow: { status: 'draft' } };
    const args = { ...getArgs(createState()), useWorkflow: vi.fn(() => true) };

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ (savedEntry));

    expect(await saveEntryDraftFlow(args)).toMatchObject({ type: 'saved', next: 'close' });
    expect(args.askForReview).toHaveBeenCalled();
    expect(updateWorkflowStatus).toHaveBeenCalledWith(savedEntry, 'pending_review');
  });

  test('offers the next configured stage', async () => {
    const savedEntry = { workflow: { status: 'draft' } };
    const args = { ...getArgs(createState()), useWorkflow: vi.fn(() => true) };

    cmsConfig.current = /** @type {any} */ ({
      publish_mode: { type: 'editorial_workflow', stages: ['draft', 'pending_publish'] },
    });
    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ (savedEntry));

    try {
      await saveEntryDraftFlow(args);
      expect(args.askForReview).toHaveBeenCalledWith(
        'pending_publish',
        expect.objectContaining({ workflow: expect.anything() }),
      );
      expect(updateWorkflowStatus).toHaveBeenCalledWith(savedEntry, 'pending_publish');

      // Preview Workflow has no stage to move on to
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'preview' });
      args.askForReview.mockClear();
      await saveEntryDraftFlow(args);
      expect(args.askForReview).not.toHaveBeenCalled();
    } finally {
      cmsConfig.current = undefined;
    }
  });

  test('publishes an entry with a pull request after saving it', async () => {
    const savedEntry = { id: 'a', workflow: { status: 'draft' } };
    const args = { ...getArgs(createState()), useWorkflow: vi.fn(() => true), publish: true };

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ (savedEntry));
    // As changed by the `prePublish` hooks
    vi.mocked(publishWorkflowEntry).mockResolvedValue(
      /** @type {any} */ ({ ...savedEntry, slug: 'hooked' }),
    );

    // The editor is reset to the published entry, without the pull request
    expect(await saveEntryDraftFlow(args)).toMatchObject({
      type: 'saved',
      savedEntry: { id: 'a', slug: 'hooked' },
      statusError: undefined,
      next: 'close',
    });
    expect(saveEntry).toHaveBeenCalledWith(expect.objectContaining({ publish: true }));
    expect(publishWorkflowEntry).toHaveBeenCalledWith(savedEntry);
    expect(args.askForReview).not.toHaveBeenCalled();
  });

  test('publishes an entry without a pull request with the save alone', async () => {
    const args = { ...getArgs(createState()), publish: true };

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ id: 'a' }));

    expect(await saveEntryDraftFlow(args)).toMatchObject({ type: 'saved', next: 'close' });
    expect(publishWorkflowEntry).not.toHaveBeenCalled();
  });

  test('keeps the draft saved when publishing it fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const savedEntry = {
      id: 'a',
      workflow: { status: 'draft', pullRequest: { branch: 'cms/posts/a' } },
    };

    const entryDraft = createState();

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ (savedEntry));
    vi.mocked(publishWorkflowEntry).mockRejectedValue(new Error('boom'));

    expect(
      await saveEntryDraftFlow({
        ...getArgs(entryDraft),
        useWorkflow: vi.fn(() => true),
        publish: true,
      }),
    ).toMatchObject({
      type: 'saved',
      savedEntry,
      statusError: 'workflow.publishing_entry_failed: boom',
      next: 'reset',
    });
    expect(error).toHaveBeenCalled();

    // A failure after the hooks have been committed resets the editor to the entry as it is now
    const committed = { id: 'a', slug: 'hooked', workflow: { status: 'draft' } };

    vi.mocked(publishWorkflowEntry).mockRejectedValueOnce(
      Object.assign(new Error('Refused'), { committedEntry: committed }),
    );
    expect(
      await saveEntryDraftFlow({
        ...getArgs(entryDraft),
        useWorkflow: vi.fn(() => true),
        publish: true,
      }),
    ).toMatchObject({ savedEntry: committed, next: 'reset' });

    // Publishing goes ahead even if the editor has been closed meanwhile
    vi.mocked(publishWorkflowEntry).mockImplementation(async (entry) => {
      entryDraft.current = /** @type {any} */ ({});

      return entry;
    });
    expect(
      await saveEntryDraftFlow({
        ...getArgs(entryDraft),
        useWorkflow: vi.fn(() => true),
        publish: true,
      }),
    ).toEqual({ type: 'saved', savedEntry: { id: 'a' }, statusError: undefined });
  });

  test('doesn’t offer review when it doesn’t apply', async () => {
    const args = getArgs(createState());

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ workflow: { status: 'draft' } }));
    await saveEntryDraftFlow(args);
    vi.mocked(saveEntry).mockResolvedValue(
      /** @type {any} */ ({ workflow: { status: 'pending_review' } }),
    );
    await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) });
    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({}));
    await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) });
    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ workflow: { status: 'draft' } }));
    vi.mocked(validateDraft).mockResolvedValue(/** @type {any} */ ({ valid: false }));
    await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) });
    expect(args.askForReview).not.toHaveBeenCalled();

    args.askForReview.mockResolvedValue(false);
    vi.mocked(validateDraft).mockResolvedValue(/** @type {any} */ ({ valid: true }));
    await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) });
    expect(args.askForReview).toHaveBeenCalled();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('doesn’t offer review while a companion file is incomplete', async () => {
    /** @type {any} */
    const companion = { validities: {}, originalEntry: {} };

    const args = getArgs(
      createState({ activeFile: '', companionFiles: [{ name: 'validity', draft: companion }] }),
    );

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ workflow: { status: 'draft' } }));
    vi.mocked(validateDraft).mockImplementation(
      async ({ draft }) => /** @type {any} */ ({ valid: draft !== companion }),
    );
    await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) });
    expect(args.askForReview).not.toHaveBeenCalled();

    vi.mocked(validateDraft).mockResolvedValue(/** @type {any} */ ({ valid: true }));
    await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) });
    expect(args.askForReview).toHaveBeenCalled();
  });

  test.each([
    ['has left the board', undefined],
    ['has been moved on', { workflow: { status: 'pending_review' } }],
  ])('doesn’t offer review once the entry %s', async (_name, current) => {
    const args = getArgs(createState());

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ workflow: { status: 'draft' } }));
    vi.mocked(getUnpublishedEntryById).mockReturnValue(/** @type {any} */ (current));
    await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) });

    expect(args.askForReview).not.toHaveBeenCalled();
  });

  test('doesn’t offer review if another draft has been opened while validating', async () => {
    const entryDraft = createState();
    const args = getArgs(entryDraft);

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ workflow: { status: 'draft' } }));
    vi.mocked(validateDraft).mockImplementation(async () => {
      entryDraft.current = {};

      return /** @type {any} */ ({ valid: true });
    });
    await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) });

    expect(args.askForReview).not.toHaveBeenCalled();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('reports the entry as saved when validating it for review fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const args = getArgs(createState());

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ workflow: { status: 'draft' } }));
    vi.mocked(validateDraft).mockRejectedValue(new Error('boom'));

    expect(await saveEntryDraftFlow({ ...args, useWorkflow: vi.fn(() => true) })).toMatchObject({
      type: 'saved',
      statusError: undefined,
    });
    expect(args.askForReview).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
  });

  test('keeps the editor open when the status change fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ ({ workflow: { status: 'draft' } }));
    vi.mocked(updateWorkflowStatus).mockRejectedValue(new Error('boom'));

    expect(
      await saveEntryDraftFlow({ ...getArgs(createState()), useWorkflow: vi.fn(() => true) }),
    ).toMatchObject({
      type: 'saved',
      statusError: 'workflow.status_change_failed: boom',
      next: 'reset',
    });
    expect(error).toHaveBeenCalled();
  });

  test('reports a failed status change after another draft has been opened', async () => {
    const entryDraft = createState();
    const savedEntry = { workflow: { status: 'draft' } };

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(saveEntry).mockResolvedValue(/** @type {any} */ (savedEntry));
    vi.mocked(updateWorkflowStatus).mockImplementation(async () => {
      entryDraft.current = {};
      throw new Error('boom');
    });

    expect(
      await saveEntryDraftFlow({ ...getArgs(entryDraft), useWorkflow: vi.fn(() => true) }),
    ).toEqual({
      type: 'saved',
      savedEntry,
      statusError: 'workflow.status_change_failed: boom',
    });
  });

  test('counts the invalid fields', async () => {
    vi.mocked(saveEntry).mockRejectedValue(new Error('validation_failed'));

    expect(await saveEntryDraftFlow(getArgs(createState()))).toEqual({
      type: 'invalid',
      errorCount: 3,
      entryErrorMessages: ['No'],
    });
  });

  test('reports a conflict, or an error once another draft has been opened', async () => {
    const conflict = { type: 'modified' };
    const entryDraft = createState();

    vi.mocked(saveEntry).mockRejectedValue(new Error('save_conflict', { cause: conflict }));
    expect(await saveEntryDraftFlow(getArgs(entryDraft))).toEqual({ type: 'conflict', conflict });

    vi.mocked(saveEntry).mockImplementation(async () => {
      entryDraft.current = {};
      throw new Error('save_conflict', { cause: conflict });
    });
    expect(await saveEntryDraftFlow(getArgs(entryDraft))).toEqual({ type: 'error', message: '' });
  });

  test('skips the save when the user cancels the commit', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(saveEntry).mockRejectedValue(new Error('commit_cancelled'));
    expect(await saveEntryDraftFlow(getArgs(createState()))).toEqual({ type: 'skipped' });
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  test('reports other errors, logging unexpected ones', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(saveEntry).mockRejectedValue(
      new Error('saving_failed', { cause: new Error('Forbidden') }),
    );
    expect(await saveEntryDraftFlow(getArgs(createState()))).toEqual({
      type: 'error',
      message: 'Forbidden',
    });
    expect(error).not.toHaveBeenCalled();

    vi.mocked(saveEntry).mockRejectedValue(new TypeError('oops'));
    expect(await saveEntryDraftFlow(getArgs(createState()))).toEqual({
      type: 'error',
      message: '',
    });
    expect(error).toHaveBeenCalled();
  });
});

describe('duplicateEntryDraft()', () => {
  test('gives the path of the duplicate', async () => {
    vi.mocked(duplicateDraft).mockResolvedValue(/** @type {any} */ ({ id: 'abc' }));
    expect(await duplicateEntryDraft(createState())).toEqual({
      path: '/collections/posts/new',
      state: { draftId: 'abc' },
    });
  });

  test('keeps the default template from being applied to the duplicate', async () => {
    vi.mocked(duplicateDraft).mockResolvedValue(/** @type {any} */ ({ id: 'abc', templateId: '' }));
    expect((await duplicateEntryDraft(createState()))?.path).toBe(
      '/collections/posts/new?_template=',
    );
  });

  test('gives nothing when the duplicate isn’t in place', async () => {
    vi.mocked(duplicateDraft).mockResolvedValue(undefined);
    expect(await duplicateEntryDraft(createState())).toBeUndefined();
  });
});
