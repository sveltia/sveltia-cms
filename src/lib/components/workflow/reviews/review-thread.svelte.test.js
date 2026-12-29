import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { resolveThread } from '$lib/services/workflow/operations';
import { createItem } from '$lib/test/review-ui';

import ReviewThread from './review-thread.svelte';

vi.mock('$lib/services/workflow/operations', () => ({
  replyToThread: vi.fn(),
  resolveThread: vi.fn(),
}));

describe('ReviewThread', () => {
  test('shows where the thread is, and resolves it', async () => {
    const pullRequest = /** @type {any} */ ({ number: 7 });

    const thread = /** @type {any} */ ({
      id: 't1',
      path: 'a.md',
      resolved: false,
      canReply: true,
      canResolve: true,
      comments: [createItem('t1c', { text: 'Typo' })],
    });

    await render(ReviewThread, { pullRequest, thread, canComment: true });

    await expect.element(page.getByText('a.md')).toBeVisible();
    await expect.element(page.getByRole('textbox', { name: 'Your reply' })).toBeVisible();
    await page.getByRole('button', { name: 'Resolve' }).click();
    expect(resolveThread).toHaveBeenCalledWith(pullRequest, 't1', true);
  });
});
