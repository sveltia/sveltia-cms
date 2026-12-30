import { describe, expect, test, vi } from 'vitest';

import { getCommentKey, ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';

const permissions = /** @type {any} */ ({
  canComment: true,
  canRequestChanges: true,
  canApprove: true,
});

const target = { path: 'a.md', locale: 'en', field: 'title', label: 'Title' };
const key = getCommentKey(target);

describe('workflow/reviews/draft', () => {
  test('keys a comment by locale and field', () => {
    expect(key).toBe('en title');
    expect(getCommentKey()).toBe('');
    expect(getCommentKey({ locale: 'en' })).toBe('');
    // The comments on the files of a change set are kept apart
    expect(getCommentKey({ path: 'a.md' })).toBe('a.md');
    // So are those on the fields of a companion file and the main file
    expect(getCommentKey({ ...target, file: '' })).toBe(key);
    expect(getCommentKey({ ...target, file: 'seo' })).toBe('seo>en title');
  });

  test('leaves the companion file name out of the comment', () => {
    const draft = new ReviewDraft();

    draft.edit({ ...target, file: 'seo' });
    draft.comments['seo>en title'].text = 'Shorter';
    expect(draft.pendingComments).toEqual([
      { ...target, id: draft.comments['seo>en title'].id, body: 'Shorter' },
    ]);
  });

  test('writes, edits and removes comments', () => {
    const draft = new ReviewDraft();

    draft.edit(target);
    expect(draft.comments[key]).toMatchObject({ ...target, body: '', text: '' });
    expect(draft.dirty).toBe(false);

    // An empty text isn’t added
    draft.save(key);
    expect(draft.comments[key].text).toBe('');

    draft.comments[key].text = ' Fix this ';
    expect(draft.dirty).toBe(true);
    expect(draft.pendingComments).toEqual([
      { ...target, id: draft.comments[key].id, body: 'Fix this' },
    ]);

    draft.save(key);
    expect(draft.comments[key]).toMatchObject({ body: 'Fix this' });
    expect(draft.comments[key].text).toBeUndefined();
    expect(draft.pendingComments).toHaveLength(1);

    draft.edit(target);
    expect(draft.comments[key].text).toBe('Fix this');
    draft.comments[key].text = 'Other';
    draft.edit(target);
    expect(draft.comments[key].text).toBe('Other');
    draft.cancel(key);
    expect(draft.comments[key].text).toBeUndefined();
    expect(draft.comments[key].body).toBe('Fix this');

    draft.remove(key);
    expect(draft.comments[key]).toBeUndefined();

    // Cancelling a new comment removes it
    draft.edit(target);
    draft.cancel(key);
    expect(draft.comments[key]).toBeUndefined();
  });

  test('tells which comments have no field on screen', () => {
    const draft = new ReviewDraft();

    draft.edit(target);
    draft.edit({ path: 'b.md', label: 'Whole entry' });
    expect(draft.hiddenCommentKeys).toEqual([key, 'b.md']);

    const remove = draft.addField(key);

    expect(draft.hiddenCommentKeys).toEqual(['b.md']);
    remove();
    expect(draft.hiddenCommentKeys).toEqual([key, 'b.md']);
  });

  test('tells what can be sent', () => {
    const draft = new ReviewDraft();

    expect(draft.canSubmit('approved', permissions)).toBe(true);
    expect(draft.canSubmit('commented', permissions)).toBe(false);
    expect(draft.canSubmit('changes_requested', permissions)).toBe(false);
    expect(draft.canSubmit('approved', { ...permissions, canApprove: false })).toBe(false);

    draft.summary = 'Text';
    expect(draft.canSubmit('commented', permissions)).toBe(true);

    draft.summary = '';
    draft.edit(target);
    draft.comments[key].text = 'A';
    expect(draft.canSubmit('changes_requested', permissions)).toBe(true);

    draft.submitting = true;
    expect(draft.canSubmit('approved', permissions)).toBe(false);
    draft.submitting = false;
    draft.submitted = true;
    expect(draft.canSubmit('approved', permissions)).toBe(false);
    expect(draft.dirty).toBe(false);
  });

  test('sends the review', async () => {
    const draft = new ReviewDraft();
    const send = vi.fn();

    draft.summary = ' Good ';
    draft.error = 'Old';

    await expect(draft.submit('commented', send, () => '')).resolves.toBe(true);
    expect(send).toHaveBeenCalledWith({ verdict: 'commented', summary: 'Good', comments: [] });
    expect(draft.submitted).toBe(true);
    expect(draft.submitting).toBe(false);
    expect(draft.error).toBe('');
  });

  test('keeps the text after a failure, unless the review has been sent', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const draft = new ReviewDraft();

    draft.summary = 'Good';

    await expect(
      draft.submit('commented', vi.fn().mockRejectedValue(new Error('x')), () => 'Failed'),
    ).resolves.toBe(false);
    expect(draft.error).toBe('Failed');
    expect(draft.summary).toBe('Good');
    expect(draft.submitted).toBe(false);

    await draft.submit(
      'changes_requested',
      vi.fn().mockRejectedValue(new Error('x', { cause: { reviewSubmitted: true } })),
      () => 'Moved',
    );
    expect(draft.submitted).toBe(true);
    consoleError.mockRestore();
  });
});
