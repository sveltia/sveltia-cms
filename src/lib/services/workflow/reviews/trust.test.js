import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { buildReviewBody } from '$lib/services/workflow/reviews/records';
import {
  getReviewedCommit,
  hasNativeOpinion,
  readItem,
} from '$lib/services/workflow/reviews/trust';
import { createReviewItem } from '$lib/test/reviews';

vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn() }));

/** @type {any} */
const pullRequest = { number: 1, author: { login: 'author' } };
const by = { name: 'Alice', login: 'alice' };
const approval = buildReviewBody({ verdict: 'approved', commit: 'c', by });
const request = buildReviewBody({ verdict: 'changes_requested', commit: 'c', by });
/**
 * Read an item.
 * @param {Record<string, any>} props Properties of the item.
 * @returns {any} Item with its records.
 */
const read = (props) => readItem(createReviewItem('bot', props), pullRequest);

beforeEach(() => {
  vi.mocked(isAdditionsEnabled).mockReturnValue(true);
});

describe('readItem()', () => {
  test('takes the word of the bot account for who has reviewed', () => {
    const author = { ...by, via: 'bot' };

    expect(read({ body: approval, isBot: true })).toMatchObject({ verdict: 'approved', author });
    // The service may not tell bots from people
    expect(read({ body: approval })).toMatchObject({ verdict: 'approved', author });
  });

  test('takes nobody else’s', () => {
    const forged = { verdict: undefined, author: { login: 'bot' }, parsed: { review: undefined } };

    expect(read({ body: approval, isBot: false })).toMatchObject(forged);
    expect(read({ body: approval, author: undefined }).author).toBeUndefined();

    vi.mocked(isAdditionsEnabled).mockReturnValue(false);
    expect(read({ body: approval, isBot: true })).toMatchObject(forged);
  });

  test('reads no records or verdict of someone untrusted', () => {
    expect(read({ body: request, trusted: false, verdict: 'approved' })).toMatchObject({
      parsed: undefined,
      verdict: undefined,
    });
  });

  test('never changes a verdict the service holds', () => {
    expect(read({ body: approval, verdict: 'changes_requested' }).verdict).toBe(
      'changes_requested',
    );
    expect(read({ body: request, verdict: 'approved' }).verdict).toBe('approved');
    expect(read({ body: request, verdict: 'commented' }).verdict).toBe('changes_requested');
  });

  test('refuses an approval someone else has edited, but no change request', () => {
    expect(read({ body: approval, edited: true })).toMatchObject({
      verdict: undefined,
      isEditedApproval: true,
    });
    expect(read({ body: request, edited: true })).toMatchObject({
      verdict: 'changes_requested',
      isEditedApproval: false,
    });
  });

  test('ignores the review of a fork’s author', () => {
    const item = createReviewItem('author', { body: buildReviewBody({ verdict: 'commented' }) });

    expect(readItem(item, pullRequest).parsed?.review).toEqual({ verdict: 'commented' });
    expect(readItem(item, { ...pullRequest, fork: {} }).parsed?.review).toBeUndefined();
  });
});

describe('getReviewedCommit()', () => {
  test('takes the commit the service tells over the record', () => {
    expect(getReviewedCommit(read({ body: request, commitSHA: 'a' }))).toBe('a');
    expect(getReviewedCommit(read({ body: request }))).toBe('c');
    expect(getReviewedCommit(read({ body: 'Hi' }))).toBeUndefined();
  });
});

describe('hasNativeOpinion()', () => {
  test('tells an opinion from a comment', () => {
    expect(
      ['approved', 'changes_requested', 'commented', undefined].map((verdict) =>
        hasNativeOpinion(createReviewItem('a', { verdict })),
      ),
    ).toEqual([true, true, false, false]);
  });
});
