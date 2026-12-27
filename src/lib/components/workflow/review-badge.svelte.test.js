import { beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { user } from '$lib/services/user/account.svelte';
import { resetReviews } from '$lib/services/workflow/reviews/state';
import { createReview, setReviews } from '$lib/test/reviews';

import ReviewBadge from './review-badge.svelte';

const pullRequest = /** @type {any} */ ({ number: 1, headSHA: 'head1' });

describe('ReviewBadge', () => {
  beforeEach(() => {
    resetReviews();
    user.account = /** @type {any} */ ({ login: 'me' });
  });

  test('shows nothing without review data', async () => {
    const { container } = await render(ReviewBadge, { pullRequest });

    expect(container.querySelector('.review-badge')).toBeNull();
  });

  test('shows nothing for a pull request without a number', async () => {
    setReviews(1, [createReview('Ann', 'approved')]);

    const { container } = await render(ReviewBadge, {
      pullRequest: /** @type {any} */ ({ headSHA: 'head1' }),
    });

    expect(container.querySelector('.review-badge')).toBeNull();
  });

  test('names who has approved', async () => {
    setReviews(1, [createReview('Ann', 'approved')]);
    await render(ReviewBadge, { pullRequest });

    await expect.element(page.getByText(/Approved/)).toBeVisible();
    await expect.element(page.getByText('by \u2068Ann\u2069')).toBeVisible();
    await expect.element(page.getByText('(updated since)')).not.toBeInTheDocument();
  });

  test('says if an approval is of an earlier version', async () => {
    setReviews(1, [createReview('Ann', 'approved', { commitSHA: 'old' })]);
    await render(ReviewBadge, { pullRequest });

    await expect.element(page.getByText('(updated since)')).toBeVisible();
  });

  test('names who has requested changes, and says if there are more since', async () => {
    setReviews(1, [
      createReview('Ann', 'changes_requested', { commitSHA: 'old' }),
      createReview('Bob', 'changes_requested', { commitSHA: 'head1' }),
    ]);
    await render(ReviewBadge, { pullRequest });

    await expect.element(page.getByText(/Changes requested/)).toBeVisible();
    await expect.element(page.getByText('by \u2068Ann and Bob\u2069')).toBeVisible();
    await expect.element(page.getByText('(updated since)')).toBeVisible();
  });

  test('says the signed-in user is asked for a review', async () => {
    setReviews(1, [], [{ login: 'me', name: 'Me' }]);
    await render(ReviewBadge, { pullRequest });

    await expect.element(page.getByText(/Review requested/)).toBeVisible();
    await expect.element(page.getByText(/Approved/)).not.toBeInTheDocument();
  });
});
