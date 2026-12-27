import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';

import ReviewActions from './review-actions.svelte';

const permissions = /** @type {any} */ ({
  canComment: true,
  canRequestChanges: true,
  canApprove: true,
});

describe('ReviewActions', () => {
  test('sends the verdict of the button, once there’s something to send', async () => {
    const draft = new ReviewDraft();
    const onSubmit = vi.fn();

    await render(ReviewActions, { draft, permissions, onSubmit });

    const comment = page.getByRole('button', { name: 'Comment', exact: true });

    await expect.element(comment).toBeDisabled();
    draft.summary = 'Fine';
    await comment.click();
    await page.getByRole('button', { name: 'Request Changes' }).click();
    await page.getByRole('button', { name: 'Approve' }).click();
    expect(onSubmit.mock.calls).toEqual([['commented'], ['changes_requested'], ['approved']]);
  });

  test('disables every button on request', async () => {
    await render(ReviewActions, {
      draft: new ReviewDraft(),
      permissions,
      disabled: true,
      onSubmit: vi.fn(),
    });

    await expect.element(page.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });
});
