import { beforeEach, describe, expect, test, vi } from 'vitest';

import { UPDATE_TOAST_DEFAULT_STATE } from '$lib/services/app/update-toast';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';
import { recreateDraft } from '$lib/services/contents/draft/create';
import { goBackFromEntryEditor } from '$lib/services/contents/editor/back';
import { allUnpublishedEntries } from '$lib/services/workflow';
import {
  closeWorkflowEntryEditor,
  handleEntryAlreadyPublished,
  runWorkflowEditorAction,
} from '$lib/services/workflow/editor';
import { ENTRY_ALREADY_PUBLISHED } from '$lib/services/workflow/open-authoring';

vi.mock('$lib/services/contents/draft/create', () => ({ recreateDraft: vi.fn() }));
vi.mock('$lib/services/contents/editor/back', () => ({ goBackFromEntryEditor: vi.fn() }));
vi.mock('$lib/services/workflow/errors', () => ({
  getWorkflowErrorMessage: vi.fn((ex, fallback) => `${fallback}: ${ex.message}`),
}));

const BRANCH = 'cms/contributor/repo/posts/hello';

/**
 * Create an editor’s draft state with a draft of the entry on the given branch open in it.
 * @param {string} [branch] Workflow branch of the entry being edited.
 * @returns {any} Draft state.
 */
const createEntryDraft = (branch = BRANCH) => ({
  current: { originalEntry: { workflow: { pullRequest: { branch } } } },
});

describe('workflow/editor', () => {
  beforeEach(() => {
    contentUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE };
  });

  describe('closeWorkflowEntryEditor', () => {
    test('closes the draft of the entry and goes back to its collection', () => {
      const entryDraft = createEntryDraft();

      closeWorkflowEntryEditor({ entryDraft, branch: BRANCH, collectionName: 'posts' });

      expect(entryDraft.current).toBeNull();
      expect(goBackFromEntryEditor).toHaveBeenCalledWith('posts');
    });

    test('leaves another entry’s draft alone', () => {
      const entryDraft = createEntryDraft('cms/contributor/repo/posts/world');
      const draft = entryDraft.current;

      closeWorkflowEntryEditor({ entryDraft, branch: BRANCH, collectionName: 'posts' });

      expect(entryDraft.current).toBe(draft);
      expect(goBackFromEntryEditor).not.toHaveBeenCalled();
    });

    test('does nothing once the editor has closed', () => {
      const entryDraft = /** @type {any} */ ({ current: null });

      closeWorkflowEntryEditor({ entryDraft, branch: BRANCH, collectionName: 'posts' });

      expect(goBackFromEntryEditor).not.toHaveBeenCalled();
    });
  });

  describe('handleEntryAlreadyPublished', () => {
    test('closes the editor and says the entry has been published', () => {
      const entryDraft = createEntryDraft();

      expect(
        handleEntryAlreadyPublished(new Error(ENTRY_ALREADY_PUBLISHED), {
          entryDraft,
          branch: BRANCH,
          collectionName: 'posts',
        }),
      ).toBe(true);

      expect(entryDraft.current).toBeNull();
      expect(goBackFromEntryEditor).toHaveBeenCalledWith('posts');
      expect(contentUpdatesToast.current).toEqual({
        ...UPDATE_TOAST_DEFAULT_STATE,
        alreadyPublished: true,
      });
    });

    test('keeps the editor open on unsaved changes, which would otherwise be lost', () => {
      const entryDraft = { ...createEntryDraft(), modified: true };
      const draft = entryDraft.current;

      expect(
        handleEntryAlreadyPublished(new Error(ENTRY_ALREADY_PUBLISHED), {
          entryDraft,
          branch: BRANCH,
          collectionName: 'posts',
        }),
      ).toBe(true);

      expect(entryDraft.current).toBe(draft);
      expect(goBackFromEntryEditor).not.toHaveBeenCalled();
      expect(contentUpdatesToast.current.alreadyPublished).toBe(true);
    });

    test('leaves any other error to the caller', () => {
      const entryDraft = createEntryDraft();

      expect(
        handleEntryAlreadyPublished(new Error('Boom'), {
          entryDraft,
          branch: BRANCH,
          collectionName: 'posts',
        }),
      ).toBe(false);

      expect(entryDraft.current).not.toBeNull();
      expect(goBackFromEntryEditor).not.toHaveBeenCalled();
      expect(contentUpdatesToast.current.alreadyPublished).toBe(false);
    });
  });

  describe('runWorkflowEditorAction', () => {
    /**
     * Validate a complete draft.
     * @returns {Promise<boolean>} `true`.
     */
    const passes = async () => true;
    /**
     * Validate an incomplete draft.
     * @returns {Promise<boolean>} `false`.
     */
    const fails = async () => false;

    const entry = /** @type {any} */ ({
      id: 'posts/hello',
      workflow: { collectionName: 'posts', status: 'draft', pullRequest: { branch: BRANCH } },
    });

    beforeEach(() => {
      allUnpublishedEntries.current = [entry];
    });

    test('refuses the action when the draft hasn’t passed the validation', async () => {
      const action = vi.fn();

      await expect(
        runWorkflowEditorAction({
          entry,
          entryDraft: createEntryDraft(),
          validate: fails,
          action,
          failure: 'workflow.publishing_entry_failed',
        }),
      ).resolves.toEqual({ blocked: true, errorMessage: undefined });
      expect(action).not.toHaveBeenCalled();
    });

    test('runs the action, leaving the editor open by default', async () => {
      const entryDraft = createEntryDraft();
      const action = vi.fn(async () => {});

      await expect(
        runWorkflowEditorAction({
          entry,
          entryDraft,
          validate: passes,
          action,
          failure: 'workflow.status_change_failed',
        }),
      ).resolves.toEqual({ blocked: false, errorMessage: undefined });
      expect(action).toHaveBeenCalledOnce();
      expect(entryDraft.current).not.toBeNull();
      expect(goBackFromEntryEditor).not.toHaveBeenCalled();
    });

    test('gives the action the entry as it is in the store once validated', async () => {
      const updated = { ...entry, commitAuthor: 'someone' };
      const action = vi.fn(async () => {});

      await runWorkflowEditorAction({
        entry,
        entryDraft: createEntryDraft(),
        /**
         * Replace the entry in the store while validating.
         * @returns {Promise<boolean>} `true`.
         */
        validate: async () => {
          allUnpublishedEntries.current = [updated];

          return true;
        },
        action,
        failure: 'workflow.status_change_failed',
      });

      expect(action).toHaveBeenCalledExactlyOnceWith(updated);
    });

    test.each([
      [
        'another draft has been opened',
        (/** @type {any} */ entryDraft) => {
          entryDraft.current = createEntryDraft().current;
        },
      ],
      [
        'the editor has been closed',
        (/** @type {any} */ entryDraft) => {
          entryDraft.current = null;
        },
      ],
      [
        'the entry has left the board',
        () => {
          allUnpublishedEntries.current = [];
        },
      ],
      [
        'the entry has changed stage',
        () => {
          allUnpublishedEntries.current = [
            { ...entry, workflow: { ...entry.workflow, status: 'pending_publish' } },
          ];
        },
      ],
    ])('drops the action if %s while validating', async (_name, change) => {
      const entryDraft = createEntryDraft();
      const action = vi.fn();

      await expect(
        runWorkflowEditorAction({
          entry,
          entryDraft,
          /**
           * Make the change while validating.
           * @returns {Promise<boolean>} `false`.
           */
          validate: async () => {
            change(entryDraft);

            return false;
          },
          action,
          failure: 'workflow.status_change_failed',
        }),
      ).resolves.toEqual({ blocked: false, skipped: true, errorMessage: undefined });
      expect(action).not.toHaveBeenCalled();
    });

    test('drops the action if it has become outdated otherwise', async () => {
      const action = vi.fn();

      await expect(
        runWorkflowEditorAction({
          entry,
          entryDraft: createEntryDraft(),
          validate: passes,
          action,
          /**
           * Say that the action is outdated.
           * @returns {boolean} `true`.
           */
          isStale: () => true,
          failure: 'workflow.status_change_failed',
        }),
      ).resolves.toMatchObject({ skipped: true });
      expect(action).not.toHaveBeenCalled();
    });

    test('reports a validation that fails', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const action = vi.fn();

      try {
        await expect(
          runWorkflowEditorAction({
            entry,
            entryDraft: createEntryDraft(),
            /**
             * Fail to validate.
             * @throws {Error} Always.
             */
            validate: async () => {
              throw new Error('Boom');
            },
            action,
            failure: 'workflow.status_change_failed',
          }),
        ).resolves.toEqual({
          blocked: false,
          errorMessage: 'workflow.status_change_failed: Boom',
        });
        expect(action).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
      }
    });

    test('closes the editor once the action has succeeded, if asked', async () => {
      // The entry leaves the board once published, so its details are read up front
      const leavingEntry = structuredClone(entry);
      const entryDraft = createEntryDraft();

      await runWorkflowEditorAction({
        entry: leavingEntry,
        entryDraft,
        validate: passes,
        action: vi.fn(async () => {
          leavingEntry.workflow = undefined;
        }),
        failure: 'workflow.publishing_entry_failed',
        closeOnSuccess: true,
      });

      expect(entryDraft.current).toBeNull();
      expect(goBackFromEntryEditor).toHaveBeenCalledWith('posts');
    });

    test('logs a failure and returns its message, leaving the editor open', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const entryDraft = createEntryDraft();
      const ex = new Error('Boom');

      try {
        await expect(
          runWorkflowEditorAction({
            entry,
            entryDraft,
            validate: passes,
            action: vi.fn(async () => {
              throw ex;
            }),
            failure: 'workflow.publishing_entry_failed',
            closeOnSuccess: true,
          }),
        ).resolves.toEqual({
          blocked: false,
          errorMessage: 'workflow.publishing_entry_failed: Boom',
        });
        expect(error).toHaveBeenCalledWith(ex);
        expect(entryDraft.current).not.toBeNull();
        expect(goBackFromEntryEditor).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
      }
    });

    test('reports an already published entry as a failure unless asked to handle it', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});

      try {
        const { errorMessage } = await runWorkflowEditorAction({
          entry,
          entryDraft: createEntryDraft(),
          validate: passes,
          action: vi.fn(async () => {
            throw new Error(ENTRY_ALREADY_PUBLISHED);
          }),
          failure: 'workflow.publishing_entry_failed',
        });

        expect(errorMessage).toBe(`workflow.publishing_entry_failed: ${ENTRY_ALREADY_PUBLISHED}`);
        expect(contentUpdatesToast.current.alreadyPublished).toBe(false);
      } finally {
        error.mockRestore();
      }
    });

    test('closes the editor on an entry published since it was opened, if asked', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const entryDraft = createEntryDraft();

      try {
        await expect(
          runWorkflowEditorAction({
            entry,
            entryDraft,
            validate: passes,
            action: vi.fn(async () => {
              throw new Error(ENTRY_ALREADY_PUBLISHED);
            }),
            failure: 'workflow.status_change_failed',
            handleAlreadyPublished: true,
          }),
        ).resolves.toEqual({ blocked: false, errorMessage: undefined });
        expect(error).not.toHaveBeenCalled();
        expect(entryDraft.current).toBeNull();
        expect(goBackFromEntryEditor).toHaveBeenCalledWith('posts');
        expect(contentUpdatesToast.current.alreadyPublished).toBe(true);
      } finally {
        error.mockRestore();
      }
    });

    describe('when the action fails after committing a change', () => {
      const committed = /** @type {any} */ ({ ...entry, commitAuthor: 'hook' });

      /**
       * Run an action that commits a change to the entry and then fails.
       * @param {any} entryDraft Draft state.
       * @param {() => void} [beforeFailure] Function called after the commit.
       */
      const runFailingAction = async (entryDraft, beforeFailure = () => {}) => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
          await expect(
            runWorkflowEditorAction({
              entry,
              entryDraft,
              validate: passes,
              /**
               * Commit a change and fail.
               */
              action: async () => {
                beforeFailure();
                throw Object.assign(new Error('Refused'), { committedEntry: committed });
              },
              failure: 'workflow.publishing_entry_failed',
              closeOnSuccess: true,
            }),
          ).resolves.toEqual({
            blocked: false,
            errorMessage: 'workflow.publishing_entry_failed: Refused',
          });
        } finally {
          error.mockRestore();
        }
      };

      test('resets the draft to the entry as committed', async () => {
        const entryDraft = createEntryDraft();
        const draft = entryDraft.current;

        draft.extraValues = { _default: {} };
        await runFailingAction(entryDraft);

        expect(recreateDraft).toHaveBeenCalledExactlyOnceWith({
          entryDraft,
          draft,
          originalEntry: committed,
          extraValues: draft.extraValues,
        });
      });

      test('keeps unsaved changes', async () => {
        await runFailingAction({ ...createEntryDraft(), modified: true });

        expect(recreateDraft).not.toHaveBeenCalled();
      });

      test('leaves a draft opened since alone', async () => {
        const entryDraft = createEntryDraft();

        await runFailingAction(entryDraft, () => {
          entryDraft.current = createEntryDraft('cms/posts/other').current;
        });

        expect(recreateDraft).not.toHaveBeenCalled();
      });
    });
  });
});
