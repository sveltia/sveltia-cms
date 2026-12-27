import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import {
  addReviewComment,
  fetchReviewActivity,
  fetchReviewerCandidates,
  fetchReviewStates,
  replyToThread,
  resolveThread,
  setReviewerRequest,
  submitReview,
} from '$lib/services/backends/git/github/reviews';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { isBotSession } from '$lib/services/workflow/reviews/session';

vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn() }));
vi.mock('$lib/services/backends/git/github/repository', () => ({
  repository: { owner: 'owner', repo: 'repo', branch: 'main' },
}));
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/workflow/reviews/session', () => ({ isBotSession: vi.fn() }));

/**
 * Create a pull request as the CMS holds it.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Pull request.
 */
const createPullRequest = (overrides = {}) => ({
  number: 1,
  headSHA: 'abc',
  author: { login: 'writer' },
  ...overrides,
});

/**
 * Create the author of a review or comment as the GraphQL API returns it.
 * @param {string} login Login.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Author.
 */
const createAuthor = (login, overrides = {}) => ({
  __typename: 'User',
  login,
  avatarUrl: `https://example.com/${login}.png`,
  ...overrides,
});

/**
 * Create a review or comment node.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Node.
 */
const createItem = (overrides = {}) => ({
  id: 'R_1',
  body: 'Text',
  url: 'https://example.com/r',
  authorAssociation: 'NONE',
  author: createAuthor('someone'),
  ...overrides,
});

describe('GitHub reviews', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(isAdditionsEnabled).mockReturnValue(false);
    vi.mocked(isBotSession).mockReturnValue(false);
    dataGeneration.current += 1;
    vi.mocked(fetchAPI).mockResolvedValue({});
    vi.mocked(fetchGraphQL).mockResolvedValue({});
  });

  describe('fetchReviewStates', () => {
    test('trusts the verdict of an app installed on the repository', async () => {
      const author = createAuthor('app', { __typename: 'Bot' });

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          pr_0: {
            author: createAuthor('writer'),
            reviews: {
              nodes: [
                createItem({ id: 'a', author, state: 'APPROVED', body: '' }),
                createItem({ id: 'b', author, state: 'COMMENTED' }),
                createItem({ id: 'c', author: createAuthor('app'), state: 'APPROVED' }),
                createItem({ id: 'd', author, state: 'DISMISSED' }),
              ],
            },
          },
        },
      });

      const states = await fetchReviewStates([createPullRequest()]);

      expect(
        states.get(1)?.reviews.map(({ id, trusted, dismissed }) => [id, trusted, dismissed]),
      ).toEqual([
        ['a', true, undefined],
        ['b', false, undefined],
        ['c', false, undefined],
        ['d', true, true],
      ]);
    });

    test('trusts what the CMS has posted through a bot with Sveltia CMS Additions', async () => {
      const body = '<!-- sveltia-cms:review {} -->';
      const bot = createAuthor('cms-bot', { __typename: 'Bot' });
      const other = createAuthor('other-app', { __typename: 'Bot' });
      const actions = createAuthor('github-actions', { __typename: 'Bot' });

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          pr_0: {
            author: createAuthor('writer'),
            reviews: {
              nodes: [
                createItem({ id: 'record', author: bot, body }),
                createItem({ id: 'plain', author: bot }),
                createItem({ id: 'empty', author: bot, body: undefined }),
                createItem({ id: 'user', author: createAuthor('cms-bot'), body }),
                createItem({ id: 'ghost', author: null, body }),
                createItem({ id: 'other', author: other, body }),
                createItem({ id: 'actions', author: actions, body }),
              ].map((node) => ({ ...node, authorCanPushToRepository: false })),
            },
          },
        },
      });

      /**
       * Read which of the reviews are trusted.
       * @returns {Promise<string[] | undefined>} Review IDs.
       */
      const getTrusted = async () =>
        (await fetchReviewStates([createPullRequest()]))
          .get(1)
          ?.reviews.filter(({ trusted }) => trusted)
          .map(({ id }) => id);

      expect(await getTrusted()).toEqual([]);
      vi.mocked(isAdditionsEnabled).mockReturnValue(true);
      expect(await getTrusted()).toEqual(['record', 'other']);

      // A user who posts through the bot can ask who it is
      vi.mocked(isBotSession).mockReturnValue(true);
      expect(await getTrusted()).toEqual(['record', 'other']);

      const { getMockImplementation } = vi.mocked(fetchGraphQL);
      const read = /** @type {any} */ (getMockImplementation());

      dataGeneration.current += 1;
      vi.mocked(fetchGraphQL).mockImplementation(async (query, ...args) =>
        query.includes('viewer { login }')
          ? { viewer: { login: 'cms-bot[bot]' } }
          : read(query, ...args),
      );
      expect(await getTrusted()).toEqual(['record']);
      expect(await getTrusted()).toEqual(['record']);
      expect(
        vi.mocked(fetchGraphQL).mock.calls.filter(([query]) => query.includes('query { viewer')),
      ).toHaveLength(2);
    });

    test('doesn’t trust the review of a collaborator who can only read', async () => {
      const nodes = [true, false].map((authorCanPushToRepository) =>
        createItem({
          state: 'APPROVED',
          authorAssociation: 'COLLABORATOR',
          authorCanPushToRepository,
        }),
      );

      vi.mocked(fetchGraphQL).mockResolvedValue({ repository: { pr_0: { reviews: { nodes } } } });

      const states = await fetchReviewStates([createPullRequest()]);

      expect(states.get(1)?.reviews.map(({ trusted }) => trusted)).toEqual([true, false]);
    });

    test('reads every review, or none if some can’t be read', async () => {
      const pageInfo = { hasPreviousPage: true, startCursor: 'x' };
      const reviews = { nodes: [createItem({ id: 'b' })], pageInfo };
      const node = { reviews, comments: { nodes: [] } };

      const earlier = {
        repository: { pullRequest: { reviews: { nodes: [createItem({ id: 'a' })] } } },
      };

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({ repository: { pr_0: node } })
        .mockResolvedValueOnce(earlier);

      const states = await fetchReviewStates([createPullRequest()]);

      expect(states.get(1)?.reviews.map(({ id }) => id)).toEqual(['a', 'b']);
      expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.any(String), { number: 1, cursor: 'x' });

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({ repository: { pr_0: node } })
        .mockRejectedValueOnce(new Error('Failed'));
      expect((await fetchReviewStates([createPullRequest()])).size).toBe(0);

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({ repository: { pullRequest: node } })
        .mockResolvedValueOnce(earlier);
      expect((await fetchReviewActivity(createPullRequest())).reviews).toHaveLength(2);
    });

    test('tells what someone other than the author has edited', async () => {
      const author = createAuthor('alice');
      const bot = createAuthor('alice', { __typename: 'Bot' });

      const nodes = [
        createItem({ author, editor: null }),
        createItem({ author, editor: author }),
        createItem({ author, editor: createAuthor('mallory') }),
        createItem({ author, editor: bot }),
        createItem({ author: bot, editor: bot }),
        createItem({ author: null, editor: author }),
      ];

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: { pullRequest: { comments: { nodes } } },
      });

      const { comments } = await fetchReviewActivity(createPullRequest());

      expect(comments.map(({ edited }) => edited)).toEqual([false, false, true, true, true, true]);
    });

    test('doesn’t trust a review record in a comment', async () => {
      const authorAssociation = 'MEMBER';

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          pullRequest: {
            comments: {
              nodes: [
                createItem({ authorAssociation, body: 'x <!--\nsveltia-cms:review {} -->' }),
                createItem({ authorAssociation, body: '<!-- sveltia-cms:reply {} -->' }),
              ],
            },
          },
        },
      });

      const { comments } = await fetchReviewActivity(createPullRequest());

      expect(comments.map(({ trusted }) => trusted)).toEqual([false, true]);
    });

    test('reads the verdicts and requested reviewers of each pull request', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          pr_0: {
            author: createAuthor('writer'),
            reviews: {
              nodes: [
                createItem({
                  id: 'a',
                  state: 'APPROVED',
                  authorAssociation: 'COLLABORATOR',
                  author: createAuthor('editor', { name: 'Editor' }),
                  submittedAt: '2026-01-01T00:00:00Z',
                  commit: { oid: 'abc' },
                }),
                createItem({ id: 'b', state: 'COMMENTED', body: '  ' }),
                createItem({ id: 'c', state: 'COMMENTED', author: null, body: null }),
                createItem({ id: 'd', state: 'COMMENTED', author: createAuthor('writer') }),
                createItem({ id: 'e', state: 'CHANGES_REQUESTED' }),
                createItem({
                  id: 'f',
                  state: 'COMMENTED',
                  // A bot sharing the author’s login isn’t the author
                  author: createAuthor('writer', { __typename: 'Bot' }),
                }),
              ],
            },
            reviewRequests: {
              nodes: [
                { requestedReviewer: { login: 'boss', name: '', avatarUrl: 'u' } },
                { requestedReviewer: {} },
                { requestedReviewer: null },
              ],
            },
          },
          pr_1: null,
        },
      });

      const states = await fetchReviewStates([
        createPullRequest({ number: 3 }),
        createPullRequest({ number: undefined }),
        createPullRequest({ number: 4 }),
      ]);

      expect([...states.keys()]).toEqual([3]);

      const { reviews, requestedReviewers } = /** @type {any} */ (states.get(3));

      expect(reviews.map((/** @type {any} */ r) => [r.id, r.verdict, r.trusted])).toEqual([
        ['a', 'approved', true],
        ['d', 'commented', true],
        ['e', 'changes_requested', false],
        ['f', 'commented', false],
      ]);
      expect(reviews[0]).toEqual({
        id: 'a',
        author: { login: 'editor', name: 'Editor', avatarURL: 'https://example.com/editor.png' },
        trusted: true,
        isBot: false,
        edited: false,
        body: 'Text',
        verdict: 'approved',
        commitSHA: 'abc',
        date: new Date('2026-01-01T00:00:00Z'),
        url: 'https://example.com/r',
      });
      expect(requestedReviewers).toEqual([{ login: 'boss', name: 'boss', avatarURL: 'u' }]);

      const [query] = vi.mocked(fetchGraphQL).mock.calls[0];

      expect(query).toContain('pr_0: pullRequest(number: 3)');
      expect(query).toContain('pr_1: pullRequest(number: 4)');
    });

    test('copes with an author that’s gone and empty lists', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          pr_0: {
            author: null,
            reviews: { nodes: [createItem({ state: 'APPROVED', author: null, body: null })] },
            reviewRequests: null,
          },
          pr_1: { reviews: {} },
        },
      });

      const states = await fetchReviewStates([
        createPullRequest(),
        createPullRequest({ number: 2 }),
      ]);

      expect(states.get(1)?.reviews[0]).toEqual(
        expect.objectContaining({ author: undefined, trusted: false, body: '', date: undefined }),
      );
      expect(states.get(1)?.requestedReviewers).toEqual([]);
      expect(states.get(2)).toEqual({ reviews: [], requestedReviewers: [] });
    });

    test.each([
      [{ repository: { isPrivate: false } }, true],
      [{ repository: { isPrivate: true } }, false],
      [{}, undefined],
    ])('tells whether a repository with %o is public', async (extra, isPublic) => {
      const node = { reviews: { nodes: [] }, comments: { nodes: [] }, ...extra };

      vi.mocked(fetchGraphQL).mockResolvedValueOnce({ repository: { pr_0: node } });
      expect((await fetchReviewStates([createPullRequest()])).get(1)?.isPublic).toBe(isPublic);

      vi.mocked(fetchGraphQL).mockResolvedValueOnce({ repository: { pullRequest: node } });
      expect((await fetchReviewActivity(createPullRequest())).isPublic).toBe(isPublic);
    });

    test('sends nothing without a pull request', async () => {
      await expect(fetchReviewStates([])).resolves.toEqual(new Map());
      expect(fetchGraphQL).not.toHaveBeenCalled();
    });

    test('keeps what could be read when a pull request can’t be', async () => {
      vi.mocked(fetchGraphQL).mockRejectedValue(
        new Error('Server responded with an error', {
          cause: {
            errors: [{ path: ['repository', 'pr_1'] }],
            data: { repository: { pr_0: { reviews: { nodes: [] } }, pr_1: null } },
          },
        }),
      );

      const states = await fetchReviewStates([
        createPullRequest(),
        createPullRequest({ number: 2 }),
      ]);

      expect([...states.keys()]).toEqual([1]);
    });

    test('throws when nothing could be read', async () => {
      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Failed', { cause: { status: 500 } }));

      await expect(fetchReviewStates([createPullRequest()])).rejects.toThrow('Failed');
    });
  });

  describe('fetchReviewActivity', () => {
    test('reads the reviews, comments and threads', async () => {
      const comment = createItem({ state: 'SUBMITTED', createdAt: '2026-01-02T00:00:00Z' });

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          pullRequest: {
            author: createAuthor('writer'),
            reviews: { nodes: [] },
            reviewRequests: { nodes: [] },
            comments: { nodes: [createItem({ id: 'C_1', createdAt: '2026-01-01T00:00:00Z' })] },
            reviewThreads: {
              nodes: [
                {
                  id: 'T_1',
                  isResolved: false,
                  path: 'content/a.md',
                  line: 2,
                  viewerCanReply: true,
                  viewerCanResolve: true,
                  viewerCanUnresolve: false,
                  comments: { nodes: [comment, createItem({ state: 'PENDING' })] },
                },
                {
                  id: 'T_2',
                  isResolved: true,
                  path: 'content/b.md',
                  line: null,
                  viewerCanReply: false,
                  viewerCanResolve: true,
                  viewerCanUnresolve: false,
                  comments: { nodes: [comment] },
                },
                { id: 'T_3', comments: { nodes: [createItem({ state: 'PENDING' })] } },
                { id: 'T_4' },
              ],
            },
          },
        },
      });

      const activity = await fetchReviewActivity(createPullRequest());

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('reviewThreads'), {
        number: 1,
      });
      expect(activity.comments).toEqual([
        expect.objectContaining({ id: 'C_1', date: new Date('2026-01-01T00:00:00Z') }),
      ]);
      expect(activity.threads).toEqual([
        {
          id: 'T_1',
          path: 'content/a.md',
          line: 2,
          resolved: false,
          canReply: true,
          canResolve: true,
          comments: [expect.objectContaining({ body: 'Text' })],
        },
        {
          id: 'T_2',
          path: 'content/b.md',
          line: undefined,
          resolved: true,
          canReply: false,
          canResolve: false,
          comments: [expect.objectContaining({ body: 'Text' })],
        },
      ]);
    });

    test('copes with missing threads', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: { pullRequest: { comments: { nodes: [] } } },
      });

      await expect(fetchReviewActivity(createPullRequest())).resolves.toEqual({
        reviews: [],
        comments: [],
        threads: [],
        requestedReviewers: [],
      });
    });
  });

  describe('submitReview', () => {
    test.each([
      /** @type {const} */ (['changes_requested', 'REQUEST_CHANGES']),
      /** @type {const} */ (['commented', 'COMMENT']),
    ])('submits a %s review for the head commit', async (verdict, event) => {
      await submitReview(createPullRequest(), { verdict, body: 'Text' });

      expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls/1/reviews', {
        method: 'POST',
        body: { event, commit_id: 'abc', body: 'Text' },
      });
    });
  });

  test('adds a general comment', async () => {
    await addReviewComment(createPullRequest(), 'Text');

    expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/issues/1/comments', {
      method: 'POST',
      body: { body: 'Text' },
    });
  });

  test('replies to a thread', async () => {
    await replyToThread(createPullRequest(), 'T_1', 'Text');

    expect(fetchGraphQL).toHaveBeenCalledWith(
      expect.stringContaining('addPullRequestReviewThreadReply'),
      { threadId: 'T_1', body: 'Text' },
    );
  });

  test.each([
    [true, ' resolveReviewThread('],
    [false, ' unresolveReviewThread('],
  ])('sets a thread resolved: %s', async (resolved, mutation) => {
    await resolveThread(createPullRequest(), 'T_1', resolved);

    expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining(mutation), {
      threadId: 'T_1',
    });
  });

  test('lists the users who can review, apart from the author', async () => {
    const page = Array.from({ length: 100 }, (_v, id) => ({
      login: `user${id}`,
      avatar_url: 'u',
      id,
    }));

    vi.mocked(fetchAPI)
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce([{ login: 'writer', id: 100 }]);

    const users = await fetchReviewerCandidates(createPullRequest());

    expect(users).toHaveLength(100);
    expect(users[0]).toEqual({ login: 'user0', name: 'user0', avatarURL: 'u', id: 0 });
    expect(fetchAPI).toHaveBeenLastCalledWith('/repos/owner/repo/assignees?per_page=100&page=2');
  });

  test('lists everyone when the author is unknown', async () => {
    vi.mocked(fetchAPI).mockResolvedValue([{ login: 'writer', id: 1 }]);

    await expect(
      fetchReviewerCandidates(createPullRequest({ author: undefined })),
    ).resolves.toHaveLength(1);
  });

  test.each([
    [true, 'POST'],
    [false, 'DELETE'],
  ])('sets a review request: %s', async (requested, method) => {
    await setReviewerRequest(createPullRequest(), { login: 'boss', name: 'Boss' }, requested);

    expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls/1/requested_reviewers', {
      method,
      body: { reviewers: ['boss'] },
    });
  });
});
