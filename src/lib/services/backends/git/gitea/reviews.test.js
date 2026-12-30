import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchPages } from '$lib/services/backends/git/gitea/api';
import { instance } from '$lib/services/backends/git/gitea/instance';
import { getRepositoryInfo } from '$lib/services/backends/git/gitea/repository';
import {
  addReviewComment,
  fetchReviewActivity,
  fetchReviewerCandidates,
  fetchReviewStates,
  replyToThread,
  resolveThread,
  setReviewerRequest,
  submitReview,
} from '$lib/services/backends/git/gitea/reviews';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { user } from '$lib/services/user/account.svelte';
import { isBotSession } from '$lib/services/workflow/reviews/session';

vi.mock('$lib/services/backends/git/gitea/api');
vi.mock('$lib/services/backends/git/gitea/instance', () => ({
  instance: { isForgejo: false, version: '' },
}));
vi.mock('$lib/services/backends/git/gitea/repository', () => ({
  getRepositoryInfo: vi.fn(),
  repository: { owner: 'owner', repo: 'repo', branch: 'main' },
}));
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/workflow/reviews/session', () => ({ isBotSession: vi.fn() }));
vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));

const REPO = '/repos/owner/repo';
const pullRequest = /** @type {any} */ ({ number: 1, headSHA: 'abc', author: { login: 'author' } });

/**
 * Create a user as returned by the REST API.
 * @param {string} login Login.
 * @param {object} [overrides] Properties to override.
 * @returns {any} User.
 */
const apiUser = (login, overrides = {}) => ({
  id: 1,
  login,
  full_name: '',
  avatar_url: `https://example.com/${login}.png`,
  ...overrides,
});

/**
 * Create a review as returned by the REST API.
 * @param {number} id Review ID.
 * @param {string} state State.
 * @param {string} login Reviewer.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Review.
 */
const apiReview = (id, state, login, overrides = {}) => ({
  id,
  state,
  user: apiUser(login),
  body: 'Text',
  commit_id: 'abc',
  submitted_at: `2026-01-0${(id % 9) + 1}T00:00:00Z`,
  html_url: `https://example.com/review/${id}`,
  dismissed: false,
  official: false,
  comments_count: 0,
  ...overrides,
});

/**
 * Create a comment as returned by the REST API.
 * @param {number} id Comment ID.
 * @param {string} login Author.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Comment.
 */
const apiComment = (id, login, overrides = {}) => ({
  id,
  user: apiUser(login),
  body: 'Comment',
  created_at: `2026-02-0${(id % 9) + 1}T00:00:00Z`,
  html_url: `https://example.com/comment/${id}`,
  ...overrides,
});

/**
 * Set the reviews listed.
 * @param {any[]} items Reviews.
 */
const mockReviews = (items) => {
  vi.mocked(fetchPages).mockResolvedValue({ items, complete: true });
};

/**
 * Answer the API requests.
 * @param {Record<string, any>} responses Response by path. An `Error` is thrown.
 */
const respond = (responses) => {
  vi.mocked(fetchAPI).mockImplementation(async (path) => {
    const response = responses[path] ?? [];

    if (response instanceof Error) {
      throw response;
    }

    return response;
  });
};

beforeEach(() => {
  // Drop the list of assignees cached by the previous test
  dataGeneration.current += 1;
  Object.assign(instance, { isForgejo: false, version: '28.0.0' });
  user.account = /** @type {any} */ ({ login: 'me' });
  vi.mocked(isBotSession).mockReturnValue(false);
  vi.mocked(getRepositoryInfo).mockResolvedValue({ permissions: { push: true } });
  mockReviews([]);
  respond({ [`${REPO}/assignees`]: [apiUser('writer'), apiUser('ghost', { id: -1 })] });
});

describe('fetchReviewStates', () => {
  test('skips pull requests without a number without any request', async () => {
    await expect(fetchReviewStates([/** @type {any} */ ({})])).resolves.toEqual(new Map());

    expect(fetchAPI).not.toHaveBeenCalled();
  });

  test('reads the reviews and leaves out the pull requests that fail', async () => {
    vi.mocked(fetchPages).mockImplementation(async (path) => {
      if (path === `${REPO}/pulls/2/reviews`) {
        throw new Error('Failed');
      }

      const items = [
        apiReview(3, 'COMMENT', 'stranger', { body: '' }),
        apiReview(2, 'REQUEST_CHANGES', 'writer', { dismissed: true, commit_id: '' }),
        apiReview(1, 'APPROVED', 'author', { body: undefined }),
        apiReview(4, 'PENDING', 'me'),
      ];

      return { items, complete: true };
    });

    const states = await fetchReviewStates([pullRequest, /** @type {any} */ ({ number: 2 })]);

    expect([...states.keys()]).toEqual([1]);
    expect(states.get(1)).toEqual({
      requestedReviewers: [],
      reviews: [
        {
          id: 'review-1',
          author: {
            login: 'author',
            name: 'author',
            avatarURL: 'https://example.com/author.png',
            id: 1,
          },
          trusted: true,
          body: '',
          verdict: 'approved',
          dismissed: false,
          nonBinding: true,
          commitSHA: 'abc',
          date: new Date('2026-01-02T00:00:00Z'),
          url: 'https://example.com/review/1',
        },
        expect.objectContaining({
          id: 'review-2',
          trusted: true,
          verdict: 'changes_requested',
          dismissed: true,
          commitSHA: undefined,
        }),
      ],
    });
  });

  test('trusts assignees, the author and the signed-in writer only', async () => {
    mockReviews([
      apiReview(1, 'APPROVED', 'writer'),
      apiReview(2, 'APPROVED', 'author'),
      apiReview(3, 'APPROVED', 'me'),
      apiReview(4, 'APPROVED', 'stranger', { official: true }),
      apiReview(5, 'APPROVED', 'ghost', { user: apiUser('ghost', { id: -1 }) }),
      apiReview(6, 'APPROVED', 'x', { user: null, submitted_at: undefined }),
      apiReview(7, 'APPROVED', 'y', { user: null, submitted_at: undefined }),
    ]);

    const { reviews } = /** @type {any} */ ((await fetchReviewStates([pullRequest])).get(1));
    const trust = Object.fromEntries(reviews.map((/** @type {any} */ r) => [r.id, r.trusted]));

    expect(trust).toEqual({
      'review-1': true,
      'review-2': true,
      'review-3': true,
      'review-4': false,
      'review-5': false,
      'review-6': false,
      'review-7': false,
    });
    expect(reviews.at(-1).author).toBeUndefined();
  });

  test('doesn’t trust the signed-in user who can’t push', async () => {
    vi.mocked(getRepositoryInfo).mockResolvedValue({});
    mockReviews([apiReview(1, 'APPROVED', 'me')]);

    const states = await fetchReviewStates([pullRequest]);

    expect(states.get(1)?.reviews[0].trusted).toBe(false);
  });

  test('falls back to the official flag without the assignee list', async () => {
    vi.mocked(getRepositoryInfo).mockRejectedValue(new Error('Failed'));
    respond({ [`${REPO}/assignees`]: new Error('Forbidden') });
    mockReviews([
      apiReview(1, 'APPROVED', 'writer', { official: true }),
      apiReview(2, 'COMMENT', 'writer'),
      apiReview(3, 'COMMENT', 'author'),
    ]);

    const states = await fetchReviewStates([pullRequest]);

    expect(states.get(1)?.reviews.map(({ trusted }) => trusted)).toEqual([true, false, true]);
  });

  test('fetches the assignees once per session', async () => {
    await fetchReviewStates([pullRequest]);
    await fetchReviewStates([pullRequest]);
    expect(fetchAPI).toHaveBeenCalledTimes(1);

    dataGeneration.current += 1;
    await fetchReviewStates([pullRequest]);
    expect(fetchAPI).toHaveBeenCalledTimes(2);
  });

  test('lists the users asked for a review who haven’t reviewed since', async () => {
    mockReviews([
      apiReview(1, 'REQUEST_REVIEW', 'writer', { submitted_at: '2026-01-01T00:00:00Z' }),
      apiReview(2, 'APPROVED', 'writer', { submitted_at: '2026-01-02T00:00:00Z' }),
      apiReview(3, 'APPROVED', 'me', { submitted_at: '2026-01-02T00:00:00Z' }),
      apiReview(4, 'REQUEST_REVIEW', 'me', { submitted_at: '2026-01-03T00:00:00Z' }),
      apiReview(5, 'REQUEST_REVIEW', 'other'),
      // A request for a team
      apiReview(6, 'REQUEST_REVIEW', 'team', { user: null }),
      apiReview(7, 'PENDING', 'other'),
    ]);

    const { requestedReviewers } = /** @type {any} */ (
      (await fetchReviewStates([pullRequest])).get(1)
    );

    expect(requestedReviewers.map((/** @type {any} */ { login }) => login)).toEqual([
      'me',
      'other',
    ]);
  });
});

describe('people who can’t write', () => {
  test('doesn’t take someone with the user’s name on Sveltia CMS Additions for them', async () => {
    mockReviews([apiReview(1, 'COMMENT', 'me')]);
    expect((await fetchReviewStates([pullRequest])).get(1)?.reviews[0].trusted).toBe(true);

    vi.mocked(isBotSession).mockReturnValue(true);
    expect((await fetchReviewStates([pullRequest])).get(1)?.reviews[0].trusted).toBe(false);
  });

  test('tells an approval the instance doesn’t count', async () => {
    mockReviews([
      apiReview(1, 'APPROVED', 'writer'),
      apiReview(2, 'APPROVED', 'writer', { official: true }),
      apiReview(3, 'REQUEST_CHANGES', 'writer'),
    ]);

    expect(
      (await fetchReviewStates([pullRequest])).get(1)?.reviews.map((r) => r.nonBinding),
    ).toEqual([true, false, false]);
  });
});

describe('visibility', () => {
  test.each([
    [{ private: false }, true],
    [{ private: false, internal: false, owner: { visibility: 'public' } }, true],
    [{ private: true }, false],
    [{ private: false, internal: true }, false],
    [{ private: false, owner: { visibility: 'limited' } }, false],
    [{}, undefined],
  ])('tells whether a repository with %o is public', async (info, isPublic) => {
    vi.mocked(getRepositoryInfo).mockResolvedValue(info);

    expect((await fetchReviewStates([pullRequest])).get(1)?.isPublic).toBe(isPublic);
    expect((await fetchReviewActivity(pullRequest)).isPublic).toBe(isPublic);
  });

  test('isn’t known without the repository information', async () => {
    vi.mocked(getRepositoryInfo).mockRejectedValue(new Error('Failed'));

    expect((await fetchReviewStates([pullRequest])).get(1)).toEqual({
      reviews: [],
      requestedReviewers: [],
    });
  });
});

describe('fetchReviewActivity', () => {
  /**
   * Create a comment on line 3 of a file.
   * @param {number} id Comment ID.
   * @param {object} overrides Properties to override.
   * @returns {any} Comment.
   */
  const inline = (id, overrides) =>
    apiComment(id, 'writer', { path: 'a.md', position: 3, original_position: 0, ...overrides });

  test('reads reviews, comments and threads', async () => {
    mockReviews([
      apiReview(1, 'COMMENT', 'writer', { body: '', comments_count: 2 }),
      apiReview(2, 'APPROVED', 'writer', { comments_count: 2 }),
      apiReview(3, 'PENDING', 'me', { comments_count: 1 }),
    ]);
    respond({
      [`${REPO}/assignees`]: [apiUser('writer', { full_name: 'The Writer' })],
      [`${REPO}/issues/1/comments`]: [
        apiComment(2, 'stranger', { body: undefined }),
        apiComment(1, 'writer'),
      ],
      [`${REPO}/pulls/1/reviews/1/comments`]: [
        inline(12, { created_at: '2026-03-02T00:00:00Z', resolver: apiUser('writer') }),
        inline(11, { created_at: '2026-03-01T00:00:00Z' }),
      ],
      [`${REPO}/pulls/1/reviews/2/comments`]: [
        // Same date as the one above, ordered by ID
        inline(14, {
          position: 0,
          original_position: 3,
          resolver: apiUser('writer'),
          body: undefined,
          created_at: '2026-03-03T00:00:00Z',
        }),
        inline(13, { created_at: '2026-03-03T00:00:00Z' }),
      ],
    });

    const activity = await fetchReviewActivity(pullRequest);

    expect(activity.reviews.map(({ id }) => id)).toEqual(['review-2']);
    expect(activity.requestedReviewers).toEqual([]);
    expect(activity.comments.map(({ id, trusted, body }) => [id, trusted, body])).toEqual([
      ['comment-1', true, 'Comment'],
      ['comment-2', false, ''],
    ]);
    expect(activity.threads).toEqual([
      expect.objectContaining({
        id: '11',
        path: 'a.md',
        line: 3,
        resolved: false,
        canReply: true,
        canResolve: true,
      }),
      expect.objectContaining({ id: '14', line: undefined, resolved: true }),
    ]);
    expect(activity.threads[0].comments.map(({ id }) => id)).toEqual([
      'comment-11',
      'comment-12',
      'comment-13',
    ]);
    expect(activity.threads[0].comments[0]).toEqual({
      id: 'comment-11',
      author: expect.objectContaining({ login: 'writer' }),
      trusted: true,
      body: 'Comment',
      date: new Date('2026-03-01T00:00:00Z'),
      url: 'https://example.com/comment/11',
    });
    expect(fetchAPI).not.toHaveBeenCalledWith(`${REPO}/pulls/1/reviews/3/comments`);
  });

  /**
   * Read a single thread with the given instance and user.
   * @param {boolean} isForgejo Whether the instance is Forgejo.
   * @param {string} version Version.
   * @returns {Promise<any>} Thread.
   */
  const readThread = async (isForgejo, version) => {
    Object.assign(instance, { isForgejo, version });
    mockReviews([apiReview(1, 'COMMENT', 'writer', { comments_count: 1 })]);
    respond({
      [`${REPO}/pulls/1/reviews/1/comments`]: [inline(1, { body: undefined })],
    });

    return (await fetchReviewActivity(pullRequest)).threads[0];
  };

  test.each([
    [false, '1.25.4', false, false],
    [false, '1.26.0', false, true],
    [false, '1.27.0+dev-954-g1f3981a301', true, true],
    [false, '1.3.0', false, false],
    [false, '1.30.0', true, true],
    [false, '28.0.0', true, true],
    [false, '', false, false],
    [true, '17.0.1+gitea-1.22.0', false, false],
    [true, '18.0.0', true, true],
  ])('tells what a thread allows (Forgejo %s, %s)', async (isForgejo, version, reply, resolve) => {
    await expect(readThread(isForgejo, version)).resolves.toMatchObject({
      canReply: reply,
      canResolve: resolve,
    });
  });

  test('lets the author resolve threads without push access', async () => {
    vi.mocked(getRepositoryInfo).mockResolvedValue({ permissions: {} });
    user.account = /** @type {any} */ ({ login: 'author' });

    await expect(readThread(false, '28.0.0')).resolves.toMatchObject({ canResolve: true });
  });

  test('doesn’t let others resolve threads', async () => {
    vi.mocked(getRepositoryInfo).mockRejectedValue(new Error('Failed'));

    await expect(readThread(false, '28.0.0')).resolves.toMatchObject({ canResolve: false });

    user.account = undefined;

    await expect(readThread(false, '28.0.0')).resolves.toMatchObject({ canResolve: false });
  });
});

describe('writes', () => {
  test.each([
    ['changes_requested', 'REQUEST_CHANGES'],
    ['commented', 'COMMENT'],
  ])('submits a %s review', async (verdict, event) => {
    await submitReview(pullRequest, { verdict: /** @type {any} */ (verdict), body: 'Body' });

    expect(fetchAPI).toHaveBeenCalledWith(`${REPO}/pulls/1/reviews`, {
      method: 'POST',
      body: { event, commit_id: 'abc', body: 'Body' },
    });
  });

  test('adds a general comment', async () => {
    await addReviewComment(pullRequest, 'Hello');

    expect(fetchAPI).toHaveBeenCalledWith(`${REPO}/issues/1/comments`, {
      method: 'POST',
      body: { body: 'Hello' },
    });
  });

  test('replies to a thread', async () => {
    await replyToThread(pullRequest, '11', 'Reply');

    expect(fetchAPI).toHaveBeenCalledWith(`${REPO}/pulls/1/comments/11/replies`, {
      method: 'POST',
      body: { body: 'Reply' },
    });
  });

  test.each([
    [true, 'resolve'],
    [false, 'unresolve'],
  ])('resolves or reopens a thread (%s)', async (resolved, path) => {
    await resolveThread(pullRequest, '11', resolved);

    expect(fetchAPI).toHaveBeenCalledWith(`${REPO}/pulls/comments/11/${path}`, {
      method: 'POST',
      responseType: 'text',
    });
  });

  test.each([
    [true, 'POST'],
    [false, 'DELETE'],
  ])('asks for a review or withdraws the request (%s)', async (requested, method) => {
    await setReviewerRequest(pullRequest, { login: 'writer', name: 'Writer' }, requested);

    expect(fetchAPI).toHaveBeenCalledWith(`${REPO}/pulls/1/requested_reviewers`, {
      method,
      responseType: 'text',
      body: { reviewers: ['writer'] },
    });
  });
});

describe('fetchReviewerCandidates', () => {
  /**
   * Create an API error.
   * @param {number} status Status.
   * @returns {Error} Error.
   */
  const apiError = (status) => new Error('Failed', { cause: { status } });

  test('lists the reviewers without the author', async () => {
    respond({
      [`${REPO}/reviewers`]: [apiUser('writer'), apiUser('author'), apiUser('x', { id: -1 })],
    });

    await expect(fetchReviewerCandidates(pullRequest)).resolves.toEqual([
      expect.objectContaining({ login: 'writer' }),
    ]);
  });

  test.each([403, 404])('falls back to the assignees on %i', async (status) => {
    respond({
      [`${REPO}/reviewers`]: apiError(status),
      [`${REPO}/assignees`]: [apiUser('writer'), apiUser('author')],
    });

    await expect(fetchReviewerCandidates(pullRequest)).resolves.toEqual([
      expect.objectContaining({ login: 'writer' }),
    ]);
  });

  test('passes on other errors', async () => {
    respond({ [`${REPO}/reviewers`]: apiError(500) });

    await expect(fetchReviewerCandidates(pullRequest)).rejects.toThrow('Failed');
  });
});

describe('reusing the reviews on a reload', () => {
  const settled = /** @type {any} */ ({
    ...pullRequest,
    updatedDate: new Date('2026-01-01T00:00:00Z'),
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockReviews([apiReview(1, 'APPROVED', 'writer')]);
  });

  /**
   * Read the states, and count the listings of reviews made so far.
   * @param {any} [request] Pull request.
   * @returns {Promise<number>} Count.
   */
  const read = async (request = settled) => {
    await fetchReviewStates([request]);

    return vi.mocked(fetchPages).mock.calls.length;
  };

  test('lists them once while the commit and the date stay the same', async () => {
    expect(await read()).toBe(1);
    expect(await read()).toBe(1);
    expect(await read({ ...settled, headSHA: 'def' })).toBe(2);
    expect(await read({ ...settled, updatedDate: new Date('2026-01-01T00:00:01Z') })).toBe(3);
  });

  test('works out whom to trust each time', async () => {
    const first = await fetchReviewStates([settled]);

    expect(first.get(1)?.reviews[0].trusted).toBe(true);
    vi.mocked(getRepositoryInfo).mockResolvedValue({ permissions: {}, private: true });

    const second = await fetchReviewStates([settled]);

    expect(second.get(1)?.isPublic).toBe(false);
    expect(fetchPages).toHaveBeenCalledOnce();
  });

  test.each([
    ['submitting a review', () => submitReview(settled, { verdict: 'commented', body: 'x' })],
    ['asking for a review', () => setReviewerRequest(settled, { login: 'a' }, true)],
    ['withdrawing a request', () => setReviewerRequest(settled, { login: 'a' }, false)],
    ['reading the activity', () => fetchReviewActivity(settled)],
  ])('lists them again after %s', async (_, change) => {
    await read();
    await change();

    const listed = vi.mocked(fetchPages).mock.calls.length;

    expect(await read()).toBe(listed + 1);
  });

  test('lists them again after a change that failed', async () => {
    await read();
    respond({ [`${REPO}/pulls/1/reviews`]: new Error('Failed') });
    await expect(submitReview(settled, { verdict: 'commented', body: 'x' })).rejects.toThrow();

    expect(await read()).toBe(2);
  });
});
