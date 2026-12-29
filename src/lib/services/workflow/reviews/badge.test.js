import { beforeEach, describe, expect, test, vi } from 'vitest';

import { resetReviews } from '$lib/services/workflow/reviews/state';
import { createReview, setReviews } from '$lib/test/reviews';

import { formatReviewerNames, getReviewWarning } from './badge';

vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((key, { values } = {}) => (values ? `${key}:${values.names}` : key)),
  locale: { current: 'en-US' },
}));

const pullRequest = /** @type {any} */ ({ number: 1, headSHA: 'head1' });

describe('formatReviewerNames', () => {
  test('lists the names', () => {
    expect(formatReviewerNames(['Ann', 'Bob'])).toBe('Ann and Bob');
  });

  test('stands in for a deleted account', () => {
    expect(formatReviewerNames([''])).toBe('workflow.review_badge.unknown_reviewer');
  });
});

describe('getReviewWarning', () => {
  beforeEach(() => {
    resetReviews();
  });

  test('is nothing without a pull request or a change request', () => {
    expect(getReviewWarning(undefined)).toBeUndefined();
    expect(getReviewWarning(pullRequest)).toBeUndefined();

    setReviews(1, [createReview('Ann', 'approved')]);

    expect(getReviewWarning(pullRequest)).toBeUndefined();
  });

  test('names who has requested changes', () => {
    setReviews(1, [createReview('Ann', 'changes_requested', { commitSHA: 'head1' })]);

    expect(getReviewWarning(pullRequest)).toBe('workflow.publish_changes_requested:Ann');
  });

  test('says if there have been changes since', () => {
    setReviews(1, [createReview('Ann', 'changes_requested', { commitSHA: 'old' })]);

    expect(getReviewWarning(pullRequest)).toBe('workflow.publish_changes_requested_updated:Ann');
  });

  test('says if every approval is of an earlier version', () => {
    setReviews(1, [
      createReview('Ann', 'approved', { commitSHA: 'old' }),
      createReview('Bob', 'approved', { commitSHA: 'older' }),
    ]);
    expect(getReviewWarning(pullRequest)).toBe('workflow.publish_approval_outdated:Ann and Bob');

    setReviews(1, [
      createReview('Ann', 'approved', { commitSHA: 'old' }),
      createReview('Bob', 'approved', { commitSHA: 'head1' }),
    ]);
    expect(getReviewWarning(pullRequest)).toBeUndefined();
  });
});
