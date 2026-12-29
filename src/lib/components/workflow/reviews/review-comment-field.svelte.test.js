import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';

import ReviewCommentField from './review-comment-field.svelte';

describe('ReviewCommentField', () => {
  test('starts a comment, and takes the focus back once it’s gone', async () => {
    const draft = new ReviewDraft();

    // `target` is also a mount option, so the props are given as such
    await render(ReviewCommentField, {
      props: {
        draft,
        target: { path: 'a.md', label: 'Title', locale: '_default', field: 'title' },
        buttonLabel: 'Comment',
        buttonName: 'Comment on Title',
        textLabel: 'Your comment',
      },
    });

    const button = page.getByRole('button', { name: 'Comment on Title' });

    await button.click();
    await expect.element(page.getByRole('textbox', { name: 'Your comment' })).toHaveFocus();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(button).toHaveFocus();
  });
});
