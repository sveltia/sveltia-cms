import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createOutdatedCheck, getOpinions } from '$lib/services/workflow/reviews/opinions';
import { getReviewSubject } from '$lib/services/workflow/reviews/permissions';
import { createReviewItem } from '$lib/test/reviews';

vi.mock('$lib/services/workflow', () => ({ getUnpublishedEntryByBranch: vi.fn() }));
vi.mock('$lib/services/workflow/reviews/permissions', () => ({ getReviewSubject: vi.fn() }));

/** @type {any} */
const pullRequest = { number: 1, headSHA: 'head' };

/**
 * Create a review that has been read.
 * @param {string} login Username.
 * @param {string | undefined} verdict Verdict in force.
 * @param {Record<string, any>} [props] Properties of the item, and what has been read from it.
 * @returns {any} Item.
 */
const read = (login, verdict, { review, isEditedApproval = false, ...props } = {}) => {
  const item = createReviewItem(login, { verdict, ...props });

  return { item, verdict, author: item.author, parsed: { review, comments: [] }, isEditedApproval };
};

/**
 * Get the opinions as short strings.
 * @param {any[]} items Reviews.
 * @returns {string[]} Opinions.
 */
const summarize = (items) =>
  getOpinions(items, pullRequest).map(({ author, verdict }) => `${author?.login}:${verdict}`);

const date = new Date(1);

beforeEach(() => {
  vi.mocked(getReviewSubject).mockReturnValue(
    /** @type {any} */ ({ stage: 'pending_publish', stages: ['draft', 'pending_publish'] }),
  );
});

describe('getOpinions()', () => {
  test('keeps the latest opinion of each reviewer', () => {
    expect(
      summarize([
        read('a', 'approved', { date }),
        read('b', 'changes_requested', { date }),
        read('a', 'changes_requested', { date }),
        read('b', 'commented', { date }),
        read('c', 'approved', { date, trusted: false }),
      ]),
    ).toEqual(['a:changes_requested', 'b:changes_requested']);
  });

  test('drops the opinion before a review that is dismissed or doesn’t count', () => {
    const request = read('a', 'changes_requested', { date });

    [
      read('a', undefined, { dismissed: true }),
      read('a', 'approved', { date, nonBinding: true }),
      // A note of an approval that has been withdrawn on the service
      read('a', undefined, { review: { verdict: 'approved' } }),
    ].forEach((later) => {
      expect(summarize([request, later])).toEqual([]);
    });

    // Someone else’s edit doesn’t settle anything
    expect(summarize([request, read('a', undefined, { isEditedApproval: true })])).toEqual([
      'a:changes_requested',
    ]);
  });

  test('takes an undated opinion of the service as the latest', () => {
    const undated = read('a', 'changes_requested');

    expect(summarize([undated, read('a', 'approved', { date })])).toEqual(['a:changes_requested']);
    expect(summarize([read('a', 'approved'), read('a', 'changes_requested', { date })])).toEqual([
      'a:approved',
    ]);

    // The one recorded through the CMS says more
    const recorded = read('a', 'changes_requested', {
      date,
      review: { verdict: 'changes_requested' },
    });

    expect(getOpinions([undated, recorded], pullRequest)).toEqual([recorded]);
  });

  test('keeps the opinions given through the bot account apart', () => {
    const own = read('alice', 'changes_requested', { date });
    const posted = read('bot', 'approved', { date });

    posted.author = { name: 'Alice', login: 'alice', via: 'bot' };

    expect(getOpinions([own, posted], pullRequest)).toEqual([own, posted]);
  });
});

describe('createOutdatedCheck()', () => {
  /**
   * Check a review.
   * @param {any} item Review.
   * @param {any[]} [others] Other reviews.
   * @returns {boolean} Result.
   */
  const isOutdated = (item, others = []) =>
    createOutdatedCheck([item, ...others], pullRequest)(item);

  test('compares the commit reviewed with the current one', () => {
    expect(isOutdated(read('a', 'approved', { commitSHA: 'old' }))).toBe(true);
    expect(isOutdated(read('a', 'approved', { commitSHA: 'head' }))).toBe(false);
    expect(isOutdated(read('a', 'approved'))).toBe(false);
    expect(isOutdated(read('a', 'changes_requested', { commitSHA: 'old' }))).toBe(false);
    expect(isOutdated(read('a', 'changes_requested', { commitSHA: 'old', date }))).toBe(true);
  });

  test('takes the commit of an undated approval from the reviewer’s own note', () => {
    const approval = read('a', 'approved');

    /**
     * Create a note telling of an approval.
     * @param {string} login Username.
     * @param {string} commit Commit.
     * @returns {any} Item.
     */
    const note = (login, commit) =>
      read(login, undefined, { review: { verdict: 'approved', commit } });

    expect(isOutdated(approval, [note('a', 'old')])).toBe(true);
    expect(isOutdated(approval, [note('a', 'head')])).toBe(false);
    expect(isOutdated(approval, [note('b', 'old')])).toBe(false);
    expect(isOutdated(approval, [read('a', undefined, { isEditedApproval: true })])).toBe(true);
  });
});
