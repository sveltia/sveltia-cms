import { expect, test } from 'vitest';

import {
  requestDrafts,
  resetReviews,
  reviewActivities,
  reviewNotice,
  reviewStates,
} from '$lib/services/workflow/reviews/state';

test('resetReviews() forgets everything', () => {
  reviewStates.current = { 1: { reviews: [], requestedReviewers: [] } };
  reviewActivities.current = { 1: { status: 'loading' } };
  reviewNotice.current = { key: 'x' };

  requestDrafts.set('cms/=changes/a', /** @type {any} */ ({}));
  resetReviews();
  expect(requestDrafts.size).toBe(0);

  expect(reviewStates.current).toEqual({});
  expect(reviewActivities.current).toEqual({});
  expect(reviewNotice.current).toBeUndefined();
});
