import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAllItems, getReviewItems, getStored } from '$lib/services/workflow/reviews/items';
import { buildReviewBody } from '$lib/services/workflow/reviews/records';
import { resetReviews } from '$lib/services/workflow/reviews/state';
import { createReviewItem, loadActivity, setReviews } from '$lib/test/reviews';

vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn() }));

/** @type {any} */
const pullRequest = { number: 1 };
/**
 * Get the IDs of items.
 * @param {any[]} reads Items.
 * @returns {string[]} IDs.
 */
const getIds = (reads) => reads.map(({ item }) => item.id);

beforeEach(() => {
  resetReviews();
});

describe('getAllItems() and getReviewItems()', () => {
  test('list what is stored once each, oldest first', () => {
    const body = buildReviewBody({ verdict: 'commented' });
    const shared = createReviewItem('b', { body, date: new Date(2) });

    loadActivity({
      reviews: [createReviewItem('c', { date: new Date(3) })],
      comments: [createReviewItem('a', { date: new Date(1) }), shared],
      threads: [{ id: 't', comments: [shared, createReviewItem('d')] }],
    });

    expect(getIds(getAllItems(pullRequest))).toEqual(['d', 'a', 'b', 'c']);
    // A comment is one only with a review record
    expect(getIds(getReviewItems(pullRequest))).toEqual(['b', 'c']);
  });

  test('use the state until the activity is loaded', () => {
    expect(getAllItems(pullRequest)).toEqual([]);
    expect(getReviewItems(pullRequest)).toEqual([]);
    setReviews(1, [createReviewItem('a')]);
    expect(getIds(getReviewItems(pullRequest))).toEqual(['a']);
    expect(getStored({ ...pullRequest, number: undefined })).toEqual({});
  });
});
