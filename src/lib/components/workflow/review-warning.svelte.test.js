import { beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { resetReviews } from '$lib/services/workflow/reviews/state';
import { createReview, setReviews } from '$lib/test/reviews';

import ReviewWarning from './review-warning.svelte';

const pullRequest = /** @type {any} */ ({ number: 1, headSHA: 'head1' });

describe('ReviewWarning', () => {
  beforeEach(() => {
    resetReviews();
  });

  test('renders nothing without a change request', async () => {
    const { container } = await render(ReviewWarning, {});

    expect(container.textContent?.trim()).toBe('');
  });

  test('warns of a change request', async () => {
    setReviews(1, [createReview('Ann', 'changes_requested', { commitSHA: 'old' })]);
    await render(ReviewWarning, { pullRequest });

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('\u2068Ann\u2069 requested changes. More changes have been made since.');
  });

  test('warns of an approval of an earlier version', async () => {
    setReviews(1, [createReview('Ann', 'approved', { commitSHA: 'old' })]);
    await render(ReviewWarning, { pullRequest });

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(
        '\u2068Ann\u2069 approved an earlier version. More changes have been made since.',
      );
  });
});
