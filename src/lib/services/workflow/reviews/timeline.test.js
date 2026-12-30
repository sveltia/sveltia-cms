import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import {
  buildReplyBody,
  buildResolveBody,
  buildReviewBody,
} from '$lib/services/workflow/reviews/records';
import { resetReviews } from '$lib/services/workflow/reviews/state';
import { getReviewTimeline, getUnresolvedCount } from '$lib/services/workflow/reviews/timeline';
import { createReviewItem, loadActivity } from '$lib/test/reviews';

vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn() }));

/** @type {any} */
const pullRequest = { number: 1, headSHA: 'head', author: { login: 'author' } };

/**
 * Create a thread.
 * @param {string} id ID.
 * @param {any[]} comments Comments.
 * @param {boolean} [resolved] Resolved.
 * @returns {any} Thread.
 */
const thread = (id, comments, resolved = false) => ({
  id,
  resolved,
  canReply: true,
  canResolve: true,
  comments,
});

/**
 * Create a field comment.
 * @param {string} id ID.
 * @returns {any} Comment.
 */
const fieldComment = (id) => ({ id, path: 'p.md', label: 'Title', body: `Fix ${id}` });

beforeEach(() => {
  resetReviews();
  vi.mocked(isAdditionsEnabled).mockReturnValue(false);
});

describe('getReviewTimeline() and getUnresolvedCount()', () => {
  test('marks what someone without write access has said', () => {
    loadActivity({
      comments: [
        createReviewItem('a', { body: 'Hi', trusted: false }),
        createReviewItem('b', { body: 'Hi' }),
        { ...createReviewItem('c', { body: 'Hi', trusted: false }), author: undefined },
      ],
    });
    expect(getReviewTimeline(pullRequest)).toMatchObject([
      { outsider: true },
      { outsider: false },
      { outsider: false },
    ]);
  });

  test('is empty until the activity is read', () => {
    expect(getReviewTimeline(pullRequest)).toEqual([]);
    expect(getUnresolvedCount(pullRequest)).toBe(0);
    expect(getUnresolvedCount(undefined)).toBe(0);
  });

  test('lists reviews, comments and threads with replies and resolutions', () => {
    loadActivity({
      reviews: [
        createReviewItem('r', {
          verdict: 'commented',
          body: buildReviewBody({
            verdict: 'changes_requested',
            commit: 'old',
            summary: 'Please fix',
            comments: [fieldComment('c1'), fieldComment('c2'), fieldComment('c3')],
          }),
          date: new Date(2),
          url: 'u',
        }),
        // A container of line comments
        createReviewItem('empty', { verdict: 'commented', date: new Date(2) }),
        createReviewItem('dismissed', { verdict: 'commented', dismissed: true, date: new Date(3) }),
      ],
      comments: [
        createReviewItem('reply', { body: buildReplyBody('c1', 'Done'), date: new Date(4) }),
        createReviewItem('resolve', {
          body: buildResolveBody('c2', 'Title', true),
          date: new Date(5),
        }),
        createReviewItem('resolve2', {
          body: buildResolveBody('c3', 'Title', true),
          date: new Date(6),
        }),
        createReviewItem('reopen', {
          body: buildResolveBody('c3', 'Title', false),
          date: new Date(7),
        }),
        createReviewItem('unknown', {
          body: buildResolveBody('zz', 'Title', true),
          date: new Date(8),
        }),
        createReviewItem('lost', { body: buildReplyBody('zz', 'Huh'), date: new Date(9) }),
        createReviewItem('outsider', {
          trusted: false,
          body: buildResolveBody('c1', 'Title', true),
          date: new Date(10),
        }),
        createReviewItem('blank', { body: '', date: new Date(11) }),
        createReviewItem('plain', { body: 'Undated' }),
        // The same ID claimed again
        createReviewItem('dup', {
          body: buildReviewBody({ verdict: 'commented', comments: [fieldComment('c1')] }),
          date: new Date(12),
        }),
      ],
      threads: [
        {
          ...thread('t1', [createReviewItem('tc', { body: 'Line', date: new Date(1) })]),
          path: 'p.md',
        },
        thread('t2', [createReviewItem('tc2', { body: 'x' })], true),
      ],
    });

    const timeline = getReviewTimeline(pullRequest);

    expect(timeline.map(({ type, id }) => `${type}:${id}`)).toEqual([
      'comment:plain',
      'thread:t2',
      'thread:t1',
      'review:r',
      'review:dismissed',
      'comment:lost',
      'comment:outsider',
    ]);

    const review = /** @type {any} */ (timeline[3]);

    expect(review).toMatchObject({
      verdict: 'changes_requested',
      outdated: true,
      dismissed: false,
      text: 'Please fix',
      url: 'u',
      author: { login: 'r', name: 'R' },
    });
    expect(review.fieldComments).toMatchObject([
      { id: 'c1', body: 'Fix c1', resolved: false, replies: [{ id: 'reply', text: 'Done' }] },
      { id: 'c2', resolved: true, replies: [] },
      { id: 'c3', resolved: false },
    ]);
    expect(/** @type {any} */ (timeline[6]).text).toBe('Resolved: Title');
    // Two field comments and one thread
    expect(getUnresolvedCount(pullRequest)).toBe(3);
  });

  test('takes the commit of a native GitLab approval from the CMS’s note', () => {
    loadActivity({
      reviews: [createReviewItem('native', { login: 'jane', verdict: 'approved' })],
      comments: [
        createReviewItem('note', {
          login: 'jane',
          body: buildReviewBody({ verdict: 'approved', commit: 'old', summary: '', comments: [] }),
          date: new Date(1),
        }),
      ],
    });

    expect(getReviewTimeline(pullRequest)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'native', verdict: 'approved', outdated: true }),
      ]),
    );
  });

  test('shows a review by someone who can’t write to the repository as a comment', () => {
    loadActivity({
      reviews: [
        createReviewItem('a', {
          trusted: false,
          verdict: 'approved',
          body: 'LGTM',
          date: new Date(1),
        }),
        createReviewItem('b', { trusted: false, verdict: 'approved', date: new Date(2) }),
        createReviewItem('c', {
          trusted: false,
          verdict: 'changes_requested',
          body: 'No',
          date: new Date(3),
        }),
      ],
    });

    const timeline = getReviewTimeline(pullRequest);

    expect(timeline).toMatchObject([
      { type: 'comment', id: 'a', text: 'LGTM' },
      { type: 'comment', id: 'c', text: 'No' },
    ]);
    timeline.forEach((entry) => {
      expect(entry).not.toHaveProperty('verdict');
    });
  });

  test('doesn’t let the author of a fork’s pull request take over a field comment', () => {
    loadActivity({
      reviews: [
        createReviewItem('a', {
          body: buildReviewBody({ verdict: 'changes_requested', comments: [fieldComment('c1')] }),
          date: new Date(2),
        }),
      ],
      comments: [
        createReviewItem('fake', {
          login: 'author',
          body: buildReviewBody({
            verdict: 'commented',
            comments: [{ ...fieldComment('c1'), body: 'Nothing to fix' }],
          }),
          date: new Date(1),
        }),
      ],
    });

    const timeline = /** @type {any[]} */ (getReviewTimeline({ ...pullRequest, fork: {} }));

    expect(timeline).toMatchObject([
      { type: 'comment', id: 'fake' },
      { type: 'review', id: 'a', fieldComments: [{ id: 'c1', body: 'Fix c1' }] },
    ]);
    expect(timeline[0].text).toContain('Nothing to fix');
  });

  test('lets the author of a fork’s pull request reply to and resolve field comments', () => {
    loadActivity({
      reviews: [
        createReviewItem('a', {
          body: buildReviewBody({
            verdict: 'changes_requested',
            comments: [{ id: 'c1', path: 'a.md', label: 'Title', body: 'Fix' }],
          }),
          date: new Date(1),
        }),
      ],
      comments: [
        createReviewItem('r1', {
          login: 'author',
          body: buildReplyBody('c1', 'Done'),
          date: new Date(2),
        }),
        createReviewItem('r2', {
          login: 'author',
          body: buildResolveBody('c1', 'Title', true),
          date: new Date(3),
        }),
      ],
    });

    const forked = { ...pullRequest, fork: {} };
    const timeline = /** @type {any[]} */ (getReviewTimeline(forked));

    expect(timeline).toHaveLength(1);
    expect(timeline[0].fieldComments[0]).toMatchObject({
      resolved: true,
      replies: [{ text: 'Done' }],
    });
    expect(getUnresolvedCount(forked)).toBe(0);
  });

  test('reads the records of comments that have become threads', () => {
    loadActivity({
      threads: [
        // A CMS review someone has replied to
        thread('review', [
          createReviewItem('r', {
            body: buildReviewBody({
              verdict: 'changes_requested',
              comments: [fieldComment('c1'), fieldComment('c2')],
            }),
            date: new Date(1),
          }),
          createReviewItem('r2', { body: 'Why?', date: new Date(2) }),
        ]),
        // A CMS reply someone has replied to
        thread('reply', [
          createReviewItem('a', { body: buildReplyBody('c1', 'Done'), date: new Date(3) }),
          createReviewItem('b', { body: 'Thanks', date: new Date(4) }),
          createReviewItem('c', { body: buildResolveBody('c2', 'Title', true), date: new Date(5) }),
        ]),
        // A CMS resolve record someone has replied to
        thread('resolve', [
          createReviewItem('d', { body: buildResolveBody('c1', 'Title', true), date: new Date(6) }),
          createReviewItem('e', { body: 'OK', date: new Date(7) }),
        ]),
        // A review record later in a thread, and a reply in the middle of one
        thread('mixed', [
          createReviewItem('f', { body: 'Line', date: new Date(8) }),
          createReviewItem('g', { body: buildReplyBody('c2', 'Fixed'), date: new Date(9) }),
          createReviewItem('h', {
            body: buildReviewBody({ verdict: 'commented', summary: 'Sum' }),
            date: new Date(10),
          }),
        ]),
        // Nothing but a resolve record
        thread('gone', [createReviewItem('i', { body: buildResolveBody('zz', 'x', true) })]),
      ],
    });

    const timeline = getReviewTimeline(pullRequest);

    expect(timeline.map(({ type, id }) => `${type}:${id}`)).toEqual([
      'review:r',
      'thread:review',
      'thread:resolve',
      'thread:mixed',
      'review:h',
    ]);
    expect(/** @type {any} */ (timeline[0]).fieldComments).toMatchObject([
      {
        id: 'c1',
        resolved: true,
        replies: [
          { id: 'a', text: 'Done' },
          { id: 'b', text: 'Thanks' },
        ],
      },
      { id: 'c2', resolved: true, replies: [{ id: 'g', text: 'Fixed' }] },
    ]);
    expect(/** @type {any} */ (timeline[1]).comments).toMatchObject([{ id: 'r2' }]);
    expect(/** @type {any} */ (timeline[2]).comments).toMatchObject([{ id: 'e' }]);
    expect(/** @type {any} */ (timeline[3]).comments).toMatchObject([{ id: 'f' }]);
    expect(getUnresolvedCount(pullRequest)).toBe(3);
  });

  test('shows a bot review with who posted it, and nothing outdated without a commit', () => {
    vi.mocked(isAdditionsEnabled).mockReturnValue(true);

    loadActivity({
      reviews: [
        createReviewItem('bot', {
          body: buildReviewBody({ verdict: 'approved', by: { name: 'Jane', login: 'jane' } }),
          verdict: 'commented',
        }),
      ],
    });

    expect(getReviewTimeline(pullRequest)).toMatchObject([
      { author: { name: 'Jane', login: 'jane', via: 'bot' }, outdated: false, text: '' },
    ]);
  });
});
