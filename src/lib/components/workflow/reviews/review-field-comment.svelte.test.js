import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { resolveComment } from '$lib/services/workflow/operations';
import { createItem } from '$lib/test/review-ui';

import ReviewFieldComment from './review-field-comment.svelte';

vi.mock('$lib/services/workflow/operations', () => ({
  replyToComment: vi.fn(),
  resolveComment: vi.fn(),
}));

describe('ReviewFieldComment', () => {
  test('jumps to the field, and resolves the comment', async () => {
    const pullRequest = /** @type {any} */ ({ number: 7 });

    const comment = /** @type {any} */ ({
      ...createItem('c1', { text: 'Too short' }),
      label: 'Title',
      resolved: false,
      replies: [],
    });

    const onSelect = vi.fn();

    await render(ReviewFieldComment, { pullRequest, comment, canComment: true, onSelect });

    await page.getByRole('button', { name: 'Go to \u2068Title\u2069' }).click();
    expect(onSelect).toHaveBeenCalled();
    await page.getByRole('button', { name: 'Resolve' }).click();
    expect(resolveComment).toHaveBeenCalledWith(pullRequest, comment, true);
  });
});
