import { beforeEach, describe, expect, it, vi } from 'vitest';

import { goto } from '$lib/services/app/navigation';
import { recreateDraft } from '$lib/services/contents/draft/create';
import { goBackFromEntryEditor } from '$lib/services/contents/editor/back';
import { saveEntryDraftFlow } from '$lib/services/contents/editor/save';
import { createSaveControl } from '$lib/services/contents/editor/save-control.svelte';
import { prefs } from '$lib/services/user/prefs.svelte';

vi.mock('$lib/services/app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/services/contents/draft/create', () => ({ recreateDraft: vi.fn() }));
vi.mock('$lib/services/contents/editor/back', () => ({ goBackFromEntryEditor: vi.fn() }));
vi.mock('$lib/services/contents/editor/save', () => ({ saveEntryDraftFlow: vi.fn() }));
vi.mock('$lib/services/user/prefs.svelte', () => ({ prefs: {} }));

const savedEntry = /** @type {any} */ ({ slug: 'foo' });
const conflict = /** @type {any} */ ({ type: 'modified' });

describe('createSaveControl', () => {
  /** @type {any} */
  let entryDraft;
  /** @type {any} */
  let draft;
  const useWorkflow = vi.fn(() => false);
  /**
   * Create the state for the current draft.
   * @returns {import('./save-control.svelte').SaveControl} State.
   */
  const create = () => createSaveControl({ entryDraft, useWorkflow });

  /**
   * Make the next save resolve to the given outcome.
   * @param {any} outcome Outcome.
   */
  const resolveWith = (outcome) => {
    vi.mocked(saveEntryDraftFlow).mockResolvedValueOnce(outcome);
  };

  beforeEach(() => {
    draft = { collection: { name: 'posts' }, extraValues: { a: 1 } };
    entryDraft = { current: draft };
    delete prefs.closeOnSave;
  });

  it('should have nothing open initially', () => {
    const control = create();

    expect(control.saving).toBe(false);
    expect(control.publishing).toBe(false);
    expect(control.showValidationToast).toBe(false);
    expect(control.errorCount).toBe(0);
    expect(control.showReviewDialog).toBe(false);
    expect(control.reviewStage).toBeUndefined();
    expect(control.showConflictDialog).toBe(false);
    expect(control.conflict).toBeUndefined();
    expect(control.showErrorDialog).toBe(false);
    expect(control.errorMessage).toBe('');
  });

  it('should let the dialogs and the toast be opened and closed', () => {
    const control = create();

    control.showValidationToast = true;
    control.showReviewDialog = true;
    control.showConflictDialog = true;
    control.showErrorDialog = true;

    expect(control.showValidationToast).toBe(true);
    expect(control.showReviewDialog).toBe(true);
    expect(control.showConflictDialog).toBe(true);
    expect(control.showErrorDialog).toBe(true);
  });

  it.each([null, undefined, {}])('should not save without a draft or collection: %o', async (c) => {
    entryDraft.current = c;

    await expect(create().save()).resolves.toBe(false);
    expect(saveEntryDraftFlow).not.toHaveBeenCalled();
  });

  it('should pass the options and flag the save in progress', async () => {
    const control = create();
    const { save } = control;

    vi.mocked(saveEntryDraftFlow).mockImplementationOnce(async (args) => {
      expect(control.saving).toBe(true);
      expect(control.publishing).toBe(true);
      expect(args).toMatchObject({ skipCI: true, overwrite: false, publish: true, useWorkflow });
      expect(args.closeOnSave()).toBe(true);
      prefs.closeOnSave = false;
      expect(args.closeOnSave()).toBe(false);

      return { type: 'skipped' };
    });

    await expect(save({ skipCI: true, publish: true })).resolves.toBe(false);
    expect(control.saving).toBe(false);
    expect(control.publishing).toBe(false);
  });

  it('should reset the flags when the save throws', async () => {
    const control = create();

    vi.mocked(saveEntryDraftFlow).mockRejectedValueOnce(new Error('boom'));

    await expect(control.save({ publish: true })).rejects.toThrow('boom');
    expect(control.saving).toBe(false);
    expect(control.publishing).toBe(false);
  });

  it('should only report a save that leaves the editor alone', async () => {
    resolveWith({ type: 'saved', savedEntry });

    await expect(create().save()).resolves.toBe(true);
    expect(goto).not.toHaveBeenCalled();
    expect(goBackFromEntryEditor).not.toHaveBeenCalled();
    expect(recreateDraft).not.toHaveBeenCalled();
  });

  it('should replace the URL and then close the editor', async () => {
    resolveWith({ type: 'saved', savedEntry, path: '/path', next: 'close' });

    await create().save();

    expect(goto).toHaveBeenCalledWith('/path', { replaceState: true, notifyChange: false });
    expect(goBackFromEntryEditor).toHaveBeenCalledWith('posts');
    expect(entryDraft.current).toBeNull();
    expect(vi.mocked(goto).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(goBackFromEntryEditor).mock.invocationCallOrder[0],
    );
  });

  it('should reset the draft and show a status error', async () => {
    const control = create();

    resolveWith({ type: 'saved', savedEntry, statusError: '', next: 'reset' });
    await control.save();

    expect(control.showErrorDialog).toBe(true);
    expect(control.errorMessage).toBe('');
    expect(recreateDraft).toHaveBeenCalledWith({
      entryDraft,
      draft,
      originalEntry: savedEntry,
      extraValues: draft.extraValues,
    });
  });

  it('should report invalid fields', async () => {
    const control = create();

    resolveWith({ type: 'invalid', errorCount: 2, entryErrorMessages: ['No'] });

    await expect(control.save()).resolves.toBe(false);
    expect(control.errorCount).toBe(2);
    expect(control.entryErrorMessages).toEqual(['No']);
    expect(control.showValidationToast).toBe(true);
  });

  it('should report an error', async () => {
    const control = create();

    resolveWith({ type: 'error', message: 'Oops' });

    await expect(control.save()).resolves.toBe(false);
    expect(control.showErrorDialog).toBe(true);
    expect(control.errorMessage).toBe('Oops');
  });

  it('should repeat a conflicting save with the same options, overwriting', async () => {
    const control = create();

    resolveWith({ type: 'conflict', conflict });
    await control.save({ skipCI: true, publish: true });

    expect(control.showConflictDialog).toBe(true);
    expect(control.conflict).toEqual(conflict);

    resolveWith({ type: 'saved', savedEntry });

    await expect(control.overwrite()).resolves.toBe(true);
    expect(saveEntryDraftFlow).toHaveBeenLastCalledWith(
      expect.objectContaining({ skipCI: true, overwrite: true, publish: true }),
    );
  });

  it('should overwrite with the default options without a recorded conflict', async () => {
    resolveWith({ type: 'skipped' });
    await create().overwrite();

    expect(saveEntryDraftFlow).toHaveBeenCalledWith(
      expect.objectContaining({ skipCI: undefined, overwrite: true, publish: false }),
    );
  });

  it('should ignore an answer when no review has been asked for', () => {
    expect(() => create().settleReview(true)).not.toThrow();
  });

  it.each([true, false])('should wait for the review prompt answer: %s', async (answer) => {
    const control = create();
    /** @type {boolean | undefined} */
    let result;

    vi.mocked(saveEntryDraftFlow).mockImplementationOnce(async ({ askForReview }) => {
      result = await askForReview('pending_review', /** @type {any} */ ({ id: 'saved' }));

      return { type: 'skipped' };
    });

    const promise = control.save();

    expect(control.showReviewDialog).toBe(true);
    expect(control.reviewStage).toBe('pending_review');
    expect(control.reviewEntry).toEqual({ id: 'saved' });

    control.settleReview(answer);
    // A later answer, as given when the dialog closes, is ignored
    control.settleReview(false);
    await promise;

    expect(result).toBe(answer);
  });
});
