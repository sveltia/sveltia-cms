import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { user } from '$lib/services/user/account.svelte';
import { getUnpublishedEntryByBranch } from '$lib/services/workflow';
import { getReviewSubject } from '$lib/services/workflow/reviews/permissions';
import { buildReviewBody } from '$lib/services/workflow/reviews/records';
import { resetReviews, reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';
import { getRequestedReviewers, getReviewSummary } from '$lib/services/workflow/reviews/summary';
import { getReviewTimeline, getUnresolvedCount } from '$lib/services/workflow/reviews/timeline';
import { createReviewItem, loadActivity } from '$lib/test/reviews';

vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((_key, { values }) => `${values.name} via ${values.login}`),
}));
vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn() }));
vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));
vi.mock('$lib/services/workflow', () => ({ getUnpublishedEntryByBranch: vi.fn() }));
vi.mock('$lib/services/workflow/reviews/permissions', () => ({ getReviewSubject: vi.fn() }));

const mockUser = /** @type {{ account: any }} */ (user);
/** @type {any} */
const pullRequest = { number: 1, headSHA: 'head', author: { login: 'author' } };

beforeEach(() => {
  resetReviews();
  mockUser.account = { login: 'Me' };
  vi.mocked(isAdditionsEnabled).mockReturnValue(false);
  vi.mocked(getReviewSubject).mockReturnValue(
    /** @type {any} */ ({ stage: 'pending_publish', stages: ['draft', 'pending_publish'] }),
  );
});

describe('getReviewSummary()', () => {
  test('is empty without data or a number', () => {
    const empty = {
      changesRequestedBy: [],
      approvedBy: [],
      updatedSince: false,
      reviewRequested: false,
    };

    expect(getReviewSummary(pullRequest)).toEqual(empty);
    expect(getReviewSummary({ ...pullRequest, number: undefined })).toEqual(empty);
  });

  test('reads the state, and the activity once loaded', () => {
    reviewStates.current = {
      1: {
        reviews: [createReviewItem('a', { verdict: 'approved' })],
        requestedReviewers: [{ login: 'me', name: 'Me' }],
      },
    };

    expect(getReviewSummary(pullRequest)).toMatchObject({
      verdict: 'approved',
      approvedBy: ['A'],
      reviewRequested: true,
    });

    // The username on Sveltia CMS Additions says nothing about the Git service
    vi.mocked(isAdditionsEnabled).mockReturnValue(true);
    expect(getReviewSummary(pullRequest).reviewRequested).toBe(false);
    vi.mocked(isAdditionsEnabled).mockReturnValue(false);

    loadActivity({
      reviews: [createReviewItem('b', { verdict: 'changes_requested', commitSHA: 'old', date: 1 })],
    });
    reviewActivities.current[1].activity?.reviews.forEach((r) => {
      r.date = new Date(1);
    });
    mockUser.account = undefined;

    expect(getReviewSummary(pullRequest)).toEqual({
      verdict: 'changes_requested',
      changesRequestedBy: ['B'],
      approvedBy: [],
      updatedSince: true,
      reviewRequested: false,
    });
  });

  test('counts each reviewer’s latest verdict, not comments or dismissed reviews', () => {
    loadActivity({
      reviews: [
        createReviewItem('1', { login: 'a', verdict: 'approved', date: new Date(2) }),
        createReviewItem('2', { login: 'a', verdict: 'changes_requested', date: new Date(3) }),
        createReviewItem('3', { login: 'a', verdict: 'commented', date: new Date(4) }),
        createReviewItem('4', { login: 'b', verdict: 'changes_requested', date: new Date(1) }),
        createReviewItem('5', { login: 'b', verdict: 'approved', date: new Date(5) }),
        createReviewItem('6', { login: 'c', verdict: 'changes_requested', dismissed: true }),
        { ...createReviewItem('7', { verdict: 'approved' }), author: undefined },
      ],
    });

    expect(getReviewSummary(pullRequest)).toMatchObject({
      changesRequestedBy: ['A'],
      approvedBy: ['', 'B'],
      updatedSince: false,
    });
  });

  test('takes an undated approval as the latest', () => {
    loadActivity({
      reviews: [
        createReviewItem('1', { login: 'a', verdict: 'approved' }),
        createReviewItem('2', { login: 'a', verdict: 'changes_requested', date: new Date(3) }),
      ],
    });

    expect(getReviewSummary(pullRequest)).toMatchObject({ verdict: 'approved', approvedBy: ['A'] });
  });

  test('counts an undated change request of the service, unless the CMS has recorded one', () => {
    const native = createReviewItem('changes-a', { login: 'a', verdict: 'changes_requested' });

    loadActivity({ reviews: [native] });
    expect(getReviewSummary(pullRequest)).toMatchObject({
      changesRequestedBy: ['A'],
      updatedSince: false,
    });

    // Other records of the same user don’t replace it
    loadActivity({
      reviews: [native],
      comments: [
        createReviewItem('c', { login: 'a', body: buildReviewBody({ verdict: 'commented' }) }),
      ],
    });
    expect(getReviewSummary(pullRequest).changesRequestedBy).toEqual(['A']);

    loadActivity({
      reviews: [{ ...native, commitSHA: 'old' }],
      comments: [
        createReviewItem('c', {
          login: 'a',
          date: new Date(1),
          body: buildReviewBody({ verdict: 'changes_requested', commit: 'old' }),
        }),
      ],
    });
    expect(getReviewSummary(pullRequest)).toMatchObject({
      changesRequestedBy: ['A'],
      updatedSince: true,
    });
  });

  test('ignores the records and verdicts of untrusted items and of a fork’s author', () => {
    const body = buildReviewBody({ verdict: 'changes_requested', commit: 'head' });

    loadActivity({
      reviews: [
        createReviewItem('a', { trusted: false, body, verdict: 'commented' }),
        createReviewItem('author', { body, verdict: 'commented' }),
      ],
    });

    expect(getReviewSummary({ ...pullRequest, fork: {} }).verdict).toBeUndefined();
    expect(getReviewSummary(pullRequest).changesRequestedBy).toEqual(['AUTHOR']);
  });

  test('ignores the service’s verdict of someone who can’t write to the repository', () => {
    reviewStates.current = {
      1: {
        reviews: [
          createReviewItem('a', {
            trusted: false,
            verdict: 'changes_requested',
            date: new Date(1),
          }),
          createReviewItem('b', { trusted: false, verdict: 'approved', date: new Date(2) }),
        ],
        requestedReviewers: [],
      },
    };

    expect(getReviewSummary(pullRequest)).toMatchObject({
      changesRequestedBy: [],
      approvedBy: [],
    });
    expect(getReviewSummary(pullRequest).verdict).toBeUndefined();
  });

  test('doesn’t bring back the opinion a dismissed review had replaced', () => {
    loadActivity({
      reviews: [
        createReviewItem('1', { login: 'a', verdict: 'changes_requested', date: new Date(1) }),
        createReviewItem('2', { login: 'a', dismissed: true, date: new Date(2) }),
        createReviewItem('3', { login: 'b', dismissed: true, date: new Date(1) }),
        createReviewItem('4', { login: 'b', verdict: 'changes_requested', date: new Date(2) }),
      ],
    });

    expect(getReviewSummary(pullRequest).changesRequestedBy).toEqual(['B']);
  });

  test('counts an approval only the CMS has recorded until the entry is taken back', () => {
    const body = buildReviewBody({ verdict: 'approved', by: { name: 'Jane', login: 'jane' } });
    const entry = /** @type {any} */ ({ workflow: {} });
    const recorded = createReviewItem('bot', { body, verdict: 'commented' });
    const stages = ['draft', 'pending_review', 'pending_publish'];

    vi.mocked(isAdditionsEnabled).mockReturnValue(true);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValueOnce(entry);
    vi.mocked(getReviewSubject).mockReturnValue(
      /** @type {any} */ ({ stage: 'pending_review', stages }),
    );
    loadActivity({ reviews: [recorded] });

    expect(getReviewSummary(pullRequest).approvedBy).toEqual([]);
    expect(getReviewSubject).toHaveBeenLastCalledWith(entry);
    // The files of the Asset Library and change sets have no entry
    expect(getReviewSummary(pullRequest).approvedBy).toEqual([]);
    expect(getReviewSubject).toHaveBeenLastCalledWith(pullRequest);

    // One the service holds is withdrawn there
    loadActivity({ reviews: [{ ...recorded, verdict: 'approved' }] });
    expect(getReviewSummary(pullRequest).approvedBy).toEqual(['Jane via bot']);

    // There is no ready stage to be taken back from
    vi.mocked(getReviewSubject).mockReturnValue(
      /** @type {any} */ ({ stage: 'pending_review', stages: stages.slice(0, 2) }),
    );
    loadActivity({ reviews: [recorded] });
    expect(getReviewSummary(pullRequest).approvedBy).toEqual(['Jane via bot']);
  });

  test('doesn’t count an approval only the CMS has recorded for another commit', () => {
    const by = { name: 'Jane', login: 'jane' };

    vi.mocked(isAdditionsEnabled).mockReturnValue(true);
    loadActivity({
      reviews: [
        createReviewItem('1', {
          body: buildReviewBody({ verdict: 'approved', commit: 'old', by }),
        }),
        createReviewItem('2', {
          body: buildReviewBody({
            verdict: 'approved',
            commit: 'head',
            by: { name: 'Bob', login: 'bob' },
          }),
        }),
      ],
    });

    expect(getReviewSummary(pullRequest).approvedBy).toEqual(['Bob via 2']);
  });

  test('doesn’t bring back a change request once GitLab has withdrawn the approval after it', () => {
    const comments = [
      createReviewItem('n1', {
        login: 'a',
        body: buildReviewBody({ verdict: 'changes_requested' }),
        date: new Date(1),
      }),
      createReviewItem('n2', {
        login: 'a',
        body: buildReviewBody({ verdict: 'approved' }),
        date: new Date(2),
      }),
    ];

    // The approval on the service has no date, and the note tells of it
    loadActivity({
      reviews: [createReviewItem('approval', { login: 'a', verdict: 'approved' })],
      comments,
    });
    expect(getReviewSummary(pullRequest)).toMatchObject({
      verdict: 'approved',
      approvedBy: ['A'],
      changesRequestedBy: [],
    });

    loadActivity({ comments });
    expect(getReviewSummary(pullRequest).verdict).toBeUndefined();
  });

  test('takes a recorded change request over the service’s verdict', () => {
    loadActivity({
      reviews: [
        createReviewItem('a', {
          body: buildReviewBody({ verdict: 'changes_requested', commit: 'old' }),
          verdict: 'commented',
          commitSHA: 'old',
        }),
      ],
    });

    expect(getReviewSummary(pullRequest)).toMatchObject({
      verdict: 'changes_requested',
      updatedSince: true,
    });
  });

  test('counts a recorded approval for a bot review only', () => {
    const body = buildReviewBody({ verdict: 'approved', by: { name: 'Jane', login: 'jane' } });

    loadActivity({ reviews: [createReviewItem('bot', { body, verdict: 'commented' })] });
    expect(getReviewSummary(pullRequest).verdict).toBeUndefined();

    vi.mocked(isAdditionsEnabled).mockReturnValue(true);
    expect(getReviewSummary(pullRequest)).toMatchObject({ approvedBy: ['Jane via bot'] });
  });

  test('reads a review record kept in a comment or a thread', () => {
    const body = buildReviewBody({ verdict: 'changes_requested' });

    loadActivity({
      comments: [createReviewItem('a', { body }), createReviewItem('b', { body: 'Hi' })],
      threads: [
        {
          id: 't',
          comments: [createReviewItem('c', { body }), createReviewItem('d', { body: 'Reply' })],
        },
      ],
    });

    expect(getReviewSummary(pullRequest).changesRequestedBy).toEqual(['A', 'C']);
    // Without a commit known, it isn’t known to be updated
    expect(getReviewSummary(pullRequest).updatedSince).toBe(false);
  });
});

describe('getReviewSummary() with forged or outdated reviews', () => {
  const by = { name: 'Alice Smith', login: 'alice' };

  const request = createReviewItem('1', {
    login: 'alice',
    verdict: 'changes_requested',
    date: new Date(1),
  });

  /**
   * Create a review posted in Alice’s name.
   * @param {Record<string, any>} [props] Properties.
   * @param {string} [commit] Commit.
   * @returns {any} Item.
   */
  const signed = (props, commit = 'head') =>
    createReviewItem('2', {
      login: 'mallory',
      body: buildReviewBody({ verdict: 'approved', commit, by }),
      date: new Date(2),
      ...props,
    });

  beforeEach(() => {
    vi.mocked(isAdditionsEnabled).mockReturnValue(true);
  });

  test('ignores the name given by someone who isn’t the bot', () => {
    loadActivity({ comments: [signed({ isBot: false })] });
    expect(getReviewSummary(pullRequest)).toMatchObject({ approvedBy: [] });
    expect(getReviewTimeline(pullRequest)).toMatchObject([{ author: { login: 'mallory' } }]);

    // Nor without knowing who it is
    loadActivity({ comments: [{ ...signed(), author: undefined }] });
    expect(getReviewSummary(pullRequest)).toMatchObject({ approvedBy: [] });
  });

  test('never replaces or withdraws the opinion of a user with the same username', () => {
    [signed({ isBot: true }), signed({ isBot: true }, 'old'), signed()].forEach((forged) => {
      loadActivity({ reviews: [request], comments: [forged] });
      expect(getReviewSummary(pullRequest)).toMatchObject({
        verdict: 'changes_requested',
        changesRequestedBy: ['ALICE'],
      });
    });
  });

  test('never takes a record over the verdict and commit the service holds', () => {
    const approved = buildReviewBody({ verdict: 'approved', commit: 'head' });
    const commented = buildReviewBody({ verdict: 'commented' });

    loadActivity({
      reviews: [
        createReviewItem('a', { verdict: 'approved', commitSHA: 'old', body: `Fine. ${approved}` }),
      ],
    });
    expect(getReviewSummary(pullRequest)).toMatchObject({ approvedBy: ['A'], updatedSince: true });

    [commented, approved].forEach((record) => {
      loadActivity({ reviews: [{ ...request, body: `No. ${record}` }] });
      expect(getReviewSummary(pullRequest).verdict).toBe('changes_requested');
    });
  });

  test('ignores an approval in what someone else has edited, but no change request', () => {
    const edited = { isBot: true, edited: true };

    loadActivity({ comments: [signed(edited)] });
    expect(getReviewSummary(pullRequest).verdict).toBeUndefined();
    expect(getReviewTimeline(pullRequest)).toMatchObject([{ type: 'comment' }]);

    const comments = [{ id: 'abcd1234', path: 'a.md', field: 'title', label: 'Title', body: 'Hm' }];
    const commented = buildReviewBody({ verdict: 'approved', commit: 'head', comments, by });

    loadActivity({ comments: [signed({ ...edited, body: commented })] });
    expect(getUnresolvedCount(pullRequest)).toBe(1);

    const body = buildReviewBody({ verdict: 'changes_requested', commit: 'head', by });

    loadActivity({ comments: [signed({ ...edited, body })] });
    expect(getReviewSummary(pullRequest).verdict).toBe('changes_requested');

    // The edit doesn’t settle an earlier change request either
    loadActivity({
      comments: [signed({ id: '1', isBot: true, body, date: new Date(1) }), signed(edited)],
    });
    expect(getReviewSummary(pullRequest).verdict).toBe('changes_requested');
  });

  test('takes an approval on GitLab for an outdated one if its note has been edited', () => {
    const note = createReviewItem('n', {
      login: 'alice',
      body: buildReviewBody({ verdict: 'approved', commit: 'head' }),
    });

    const approval = createReviewItem('a', {
      login: 'alice',
      verdict: 'approved',
      date: undefined,
    });

    loadActivity({ reviews: [approval, note] });
    expect(getReviewSummary(pullRequest)).toMatchObject({ updatedSince: false });

    loadActivity({ reviews: [approval, { ...note, edited: true }] });
    expect(getReviewSummary(pullRequest)).toMatchObject({
      verdict: 'approved',
      updatedSince: true,
    });
  });

  test('doesn’t count an approval the service doesn’t', () => {
    const approval = createReviewItem('2', {
      login: 'alice',
      verdict: 'approved',
      nonBinding: true,
    });

    loadActivity({ reviews: [approval] });
    expect(getReviewSummary(pullRequest).verdict).toBeUndefined();

    // It still settles the change request before it
    loadActivity({ reviews: [request, { ...approval, date: new Date(2) }] });
    expect(getReviewSummary(pullRequest).verdict).toBeUndefined();
  });

  test('names those who have approved the current commit, if any', () => {
    const old = createReviewItem('a', { verdict: 'approved', commitSHA: 'old' });

    loadActivity({ reviews: [old] });
    expect(getReviewSummary(pullRequest)).toMatchObject({ approvedBy: ['A'], updatedSince: true });

    loadActivity({
      reviews: [old, createReviewItem('b', { verdict: 'approved', commitSHA: 'head' })],
    });
    expect(getReviewSummary(pullRequest)).toMatchObject({ approvedBy: ['B'], updatedSince: false });
  });

  test('takes the commit of a GitLab approval from the note the CMS has left', () => {
    const approval = createReviewItem('approval', { login: 'a', verdict: 'approved' });

    /**
     * Create the note.
     * @param {string} commit Commit.
     * @returns {any} Item.
     */
    const note = (commit) =>
      createReviewItem('n', {
        login: 'a',
        body: buildReviewBody({ verdict: 'approved', commit }),
        date: new Date(1),
      });

    loadActivity({ reviews: [approval, note('old')] });
    expect(getReviewSummary(pullRequest)).toMatchObject({ approvedBy: ['A'], updatedSince: true });
    loadActivity({ reviews: [approval, note('head')] });
    expect(getReviewSummary(pullRequest).updatedSince).toBe(false);
  });
});

describe('getRequestedReviewers()', () => {
  test('leaves out who has reviewed the current commit through the CMS', () => {
    const users = ['a', 'b', 'c', 'd', 'e'].map((login) => ({ login, name: login }));
    const current = buildReviewBody({ verdict: 'commented', commit: 'head' });

    loadActivity({
      requestedReviewers: users,
      reviews: [
        createReviewItem('1', { login: 'A', body: current }),
        createReviewItem('2', {
          login: 'b',
          body: buildReviewBody({ verdict: 'commented', commit: 'old' }),
        }),
        createReviewItem('3', { login: 'c', verdict: 'commented' }),
        createReviewItem('4', { login: 'd', body: current, dismissed: true }),
        createReviewItem('5', {
          login: 'e',
          body: buildReviewBody({
            verdict: 'commented',
            commit: 'head',
            by: { name: 'x', login: 'x' },
          }),
        }),
        { ...createReviewItem('6', { body: current }), author: undefined },
      ],
    });
    vi.mocked(isAdditionsEnabled).mockReturnValue(true);

    expect(getRequestedReviewers(pullRequest).map(({ login }) => login)).toEqual([
      'b',
      'c',
      'd',
      'e',
    ]);
    expect(getRequestedReviewers({ ...pullRequest, headSHA: undefined })).toHaveLength(5);
    expect(getRequestedReviewers({ ...pullRequest, number: undefined })).toEqual([]);

    mockUser.account = { login: 'a' };
    expect(getReviewSummary(pullRequest).reviewRequested).toBe(false);
  });
});
