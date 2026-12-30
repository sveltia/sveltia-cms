import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getCommentKey, ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';

import ReviewPendingComment from './review-pending-comment.svelte';

describe('ReviewPendingComment', () => {
  test('writes a comment, then lets it be edited and removed', async () => {
    const draft = new ReviewDraft();
    const target = { path: 'a.md', label: 'Title', locale: '_default', field: 'title' };
    const commentKey = getCommentKey(target);

    draft.edit(target);
    await render(ReviewPendingComment, { draft, commentKey, label: 'Comment on Title' });

    const box = page.getByRole('textbox', { name: 'Comment on Title' });

    await box.fill('Too long');
    await page.getByRole('button', { name: 'Add' }).click();
    await expect.element(page.getByText('Pending')).toBeVisible();
    expect(draft.pendingComments).toEqual([expect.objectContaining({ body: 'Too long' })]);
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect.element(box).toHaveValue('Too long');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // The parent takes the component away along with the comment, so it isn’t removed for real
    const remove = vi.spyOn(draft, 'remove').mockImplementation(() => undefined);

    await page.getByRole('button', { name: 'Remove' }).click();
    expect(remove).toHaveBeenCalledWith(commentKey);
  });
});

describe('ReviewPendingComment on a companion file', () => {
  test('edits its own comment', async () => {
    const draft = new ReviewDraft();
    const target = { path: 'seo.yaml', label: 'SEO › Title', locale: '_default', field: 'title' };
    const commentKey = getCommentKey({ ...target, file: 'seo' });

    draft.edit({ ...target, file: 'seo' });
    draft.comments[commentKey].text = 'Shorter';
    draft.save(commentKey);
    await render(ReviewPendingComment, { draft, commentKey, label: 'Comment on Title' });
    await page.getByRole('button', { name: 'Edit' }).click();

    await expect
      .element(page.getByRole('textbox', { name: 'Comment on Title' }))
      .toHaveValue('Shorter');
    expect(Object.keys(draft.comments)).toEqual([commentKey]);
  });
});
