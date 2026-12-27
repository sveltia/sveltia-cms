import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { backend } from '$lib/services/backends';
import { isBotSession } from '$lib/services/workflow/reviews/session';
import { resetReviews, reviewStates } from '$lib/services/workflow/reviews/state';

import ReviewVisibilityNote from './review-visibility-note.svelte';

vi.mock('$lib/services/workflow/reviews/session', () => ({ isBotSession: vi.fn() }));
vi.mock('$lib/services/backends', () => ({
  backend: { current: { repository: { label: 'GitHub' } } },
}));

const pullRequest = /** @type {any} */ ({ number: 7 });

describe('ReviewVisibilityNote', () => {
  beforeEach(() => {
    resetReviews();
  });

  test('says who can read the comments', async () => {
    await render(ReviewVisibilityNote, { pullRequest });
    await expect
      .element(page.getByText(/^Comments are posted on .*GitHub.*If the repository is public/))
      .toBeVisible();

    reviewStates.current = { 7: { reviews: [], requestedReviewers: [], isPublic: true } };
    await expect.element(page.getByText(/GitHub.*, where anyone can read them\./)).toBeVisible();

    reviewStates.current = { 7: { reviews: [], requestedReviewers: [], isPublic: false } };
    await expect
      .element(page.getByText(/GitHub.*, where anyone with access to the repository can read them/))
      .toBeVisible();
  });

  test('tells a user who posts through a shared account that they’re named', async () => {
    const { unmount } = await render(ReviewVisibilityNote, { pullRequest });
    const text = page.getByText(/Your reviews include your name and username\./);

    await expect.element(text).not.toBeInTheDocument();
    vi.mocked(isBotSession).mockReturnValue(true);
    await unmount();
    await render(ReviewVisibilityNote, { pullRequest });
    await expect.element(text).toBeVisible();
  });

  test('doesn’t fail without a backend', async () => {
    /** @type {any} */ (backend).current = undefined;

    await render(ReviewVisibilityNote, { pullRequest });

    await expect.element(page.getByText(/^Comments are posted on/)).toBeVisible();
  });
});
