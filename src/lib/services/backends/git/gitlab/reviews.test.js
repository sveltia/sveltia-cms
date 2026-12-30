import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { getMergeRequestPath } from '$lib/services/backends/git/gitlab/merge-requests';
import { getProjectId, repository } from '$lib/services/backends/git/gitlab/repository';
import {
  addReviewComment,
  fetchReviewActivity,
  fetchReviewerCandidates,
  fetchReviewStates,
  neutralizeQuickActions,
  replyToThread,
  resolveThread,
  setReviewerRequest,
  submitReview,
  withdrawApproval,
} from '$lib/services/backends/git/gitlab/reviews';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { dataGeneration } from '$lib/services/backends/git/shared/head';

vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn() }));
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/backends/git/gitlab/repository', () => ({
  repository: { repoURL: 'https://gitlab.example.com/group/project' },
  getProjectId: vi.fn(() => 'group%2Fproject'),
}));
vi.mock('$lib/services/backends/git/gitlab/merge-requests', () => ({
  getMergeRequestPath: vi.fn((number) => `/mr/${number}`),
}));

const RECORD = '<!-- sveltia-cms:review {"v":1} -->';

/**
 * Make a user as the GraphQL API returns it.
 * @param {string} username Username.
 * @param {number} [id] ID.
 * @param {object} [overrides] Properties to override.
 * @returns {any} User.
 */
const user = (username, id = 1, overrides = {}) => ({
  id: `gid://gitlab/User/${id}`,
  username,
  name: username.toUpperCase(),
  avatarUrl: `/uploads/${username}.png`,
  ...overrides,
});

/**
 * Make a reviewer.
 * @param {string} username Username.
 * @param {string} reviewState State.
 * @returns {any} Reviewer.
 */
const reviewer = (username, reviewState) => ({
  ...user(username),
  mergeRequestInteraction: { reviewState },
});

/**
 * Make a note.
 * @param {number} id ID.
 * @param {string} body Body.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Note.
 */
const note = (id, body, overrides = {}) => ({
  id: `gid://gitlab/Note/${id}`,
  body,
  url: `https://gitlab.example.com/note/${id}`,
  createdAt: '2026-01-01T00:00:00Z',
  system: false,
  internal: false,
  maxAccessLevelOfAuthor: 'Developer',
  author: user('alice'),
  ...overrides,
});

/**
 * Make a discussion.
 * @param {string} id ID.
 * @param {any[]} notes Notes.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Discussion.
 */
const discussion = (id, notes, overrides = {}) => ({
  id: `gid://gitlab/Discussion/${id}`,
  resolvable: false,
  resolved: false,
  userPermissions: { resolveNote: true },
  notes: { nodes: notes },
  ...overrides,
});

/**
 * Make a page of discussions.
 * @param {any[]} nodes Discussions.
 * @param {object} [pageInfo] Page info.
 * @param {object} [mergeRequest] Merge request properties.
 * @returns {any} Response data.
 */
const activityPage = (nodes, pageInfo = { hasPreviousPage: false }, mergeRequest = {}) => ({
  project: {
    mergeRequest: {
      author: { username: 'owner' },
      discussions: { pageInfo, nodes },
      ...mergeRequest,
    },
  },
});

const pr = /** @type {any} */ ({ number: 5, author: { login: 'owner' } });

describe('GitLab reviews', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getProjectId).mockReturnValue('group%2Fproject');
    vi.mocked(getMergeRequestPath).mockImplementation((number) => `/mr/${number}`);
    Object.assign(repository, { repoURL: 'https://gitlab.example.com/group/project' });
    vi.mocked(fetchAPI).mockResolvedValue({});
    vi.mocked(fetchGraphQL).mockResolvedValue({});
  });

  describe('fetchReviewStates', () => {
    test('reads native verdicts, review notes and awaited reviewers', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: {
          mergeRequests: {
            nodes: [
              {
                iid: '1',
                author: { username: 'owner' },
                approvedBy: { nodes: [user('bob', 2)] },
                reviewers: {
                  nodes: [
                    reviewer('carol', 'REQUESTED_CHANGES'),
                    reviewer('dave', 'REQUESTED_CHANGES'),
                    reviewer('erin', 'UNREVIEWED'),
                    reviewer('frank', 'APPROVED'),
                  ],
                },
                notes: {
                  nodes: [
                    note(1, `${RECORD}\nFix it`, { author: user('dave') }),
                    note(2, 'Just a comment'),
                    note(3, RECORD, { system: true }),
                    note(4, RECORD, { internal: true }),
                    note(5, RECORD, {
                      maxAccessLevelOfAuthor: 'Reporter',
                      author: user('stranger'),
                    }),
                    note(6, RECORD, {
                      maxAccessLevelOfAuthor: null,
                      author: user('owner', 3, { name: '', avatarUrl: null }),
                    }),
                    note(7, RECORD, { maxAccessLevelOfAuthor: null, author: null }),
                  ],
                },
              },
            ],
          },
        },
      });

      const states = await fetchReviewStates(
        /** @type {any} */ ([{ number: 1 }, { number: undefined }]),
      );

      const state = states.get(1);

      expect(state?.reviews.map(({ id, verdict, trusted }) => [id, verdict, trusted])).toEqual([
        ['approval-bob', 'approved', true],
        ['changes-carol', 'changes_requested', true],
        ['changes-dave', 'changes_requested', true],
        ['1', undefined, true],
        ['5', undefined, false],
        ['6', undefined, true],
        ['7', undefined, false],
      ]);
      expect(state?.reviews[0]).toEqual({
        id: 'approval-bob',
        verdict: 'approved',
        trusted: true,
        body: '',
        author: {
          login: 'bob',
          name: 'BOB',
          avatarURL: 'https://gitlab.example.com/uploads/bob.png',
          id: 2,
        },
      });
      expect(state?.reviews[5].author).toEqual({
        login: 'owner',
        name: 'owner',
        avatarURL: undefined,
        id: 3,
      });
      expect(state?.requestedReviewers.map(({ login }) => login)).toEqual(['erin']);
      expect(fetchGraphQL).toHaveBeenCalledExactlyOnceWith(expect.any(String), { iids: ['1'] });
    });

    test('reads every note, or none if some can’t be read', async () => {
      const notes = {
        nodes: [note(2, RECORD, { author: { ...user('bot'), bot: true } })],
        pageInfo: { hasPreviousPage: true, startCursor: 'x' },
      };

      const states = { project: { mergeRequests: { nodes: [{ iid: '5', notes }] } } };

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(states)
        .mockResolvedValueOnce({
          project: { mergeRequest: { notes: { nodes: [note(1, RECORD)] } } },
        });

      const reviews = (await fetchReviewStates([pr])).get(5)?.reviews;

      expect(reviews?.map(({ id, isBot }) => [id, isBot])).toEqual([
        ['1', false],
        ['2', true],
      ]);
      expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.any(String), { iid: '5', cursor: 'x' });

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(states)
        .mockRejectedValueOnce(new Error('Failed'));
      expect((await fetchReviewStates([pr])).size).toBe(0);
    });

    test('leaves out the approvals of the author and of the bot', async () => {
      const nodes = [user('owner'), { ...user('bot'), bot: true }, user('bob')];
      const mergeRequest = { iid: '5', author: { username: 'owner' }, approvedBy: { nodes } };

      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { mergeRequests: { nodes: [mergeRequest] } },
      });

      /**
       * Get who has approved.
       * @returns {Promise<any>} Usernames.
       */
      const getApprovers = async () =>
        (await fetchReviewStates([pr])).get(5)?.reviews.map(({ author }) => author?.login);

      expect(await getApprovers()).toEqual(['bot', 'bob']);
      vi.mocked(isAdditionsEnabled).mockReturnValue(true);
      expect(await getApprovers()).toEqual(['bob']);
    });

    test('tells what someone other than the author has edited', async () => {
      const lastEditedBy = { username: 'alice' };

      const notes = {
        nodes: [
          note(1, RECORD),
          note(2, RECORD, { lastEditedBy }),
          note(3, RECORD, { lastEditedBy: { username: 'mallory' } }),
          note(4, RECORD, { lastEditedBy, author: { ...user('alice'), bot: true } }),
        ],
      };

      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { mergeRequests: { nodes: [{ iid: '5', notes }] } },
      });

      const reviews = (await fetchReviewStates([pr])).get(5)?.reviews;

      expect(reviews?.map(({ edited }) => edited)).toEqual([false, false, true, true]);
    });

    test('asks in small chunks and leaves out those that can’t be read', async () => {
      vi.mocked(fetchGraphQL).mockImplementation(async (_query, variables) => {
        const { iids } = /** @type {{ iids: string[] }} */ (variables);

        if (iids.includes('21')) {
          throw new Error('Failed');
        }

        return { project: { mergeRequests: { nodes: [{ iid: iids[0] }] } } };
      });

      const states = await fetchReviewStates(
        Array.from({ length: 41 }, (_, i) => /** @type {any} */ ({ number: i + 1 })),
      );

      expect([...states.keys()].sort((a, b) => a - b)).toEqual([1, 41]);
      expect(states.get(1)).toEqual({ reviews: [], requestedReviewers: [] });
    });

    test.each([
      ['public', true],
      ['internal', false],
      ['private', false],
      [undefined, undefined],
    ])('tells whether a project with the visibility %s is public', async (visibility, isPublic) => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        project: { visibility, mergeRequests: { nodes: [{ iid: '5' }] } },
      });
      expect((await fetchReviewStates([pr])).get(5)?.isPublic).toBe(isPublic);

      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        project: { ...activityPage([]).project, visibility },
      });
      expect((await fetchReviewActivity(pr)).isPublic).toBe(isPublic);
    });

    test('copes with a missing project', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce(/** @type {any} */ (undefined));

      await expect(fetchReviewStates(/** @type {any} */ ([{ number: 1 }]))).resolves.toEqual(
        new Map(),
      );
    });
  });

  describe('fetchReviewActivity', () => {
    test('sorts discussions into reviews, comments and threads', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue(
        activityPage(
          [
            discussion('system', [note(1, 'assigned', { system: true })]),
            discussion('comment', [note(2, 'Hello')]),
            discussion('review', [note(3, RECORD)]),
            discussion('replied', [note(4, RECORD), note(5, 'Thanks')], {
              resolvable: true,
              resolved: true,
              userPermissions: { resolveNote: false },
            }),
            discussion(
              'diff',
              [
                note(6, 'Line', {
                  position: { filePath: 'a.md', newPath: 'b.md', newLine: 3 },
                }),
              ],
              { resolvable: true },
            ),
            discussion('file', [note(7, 'Old', { position: { filePath: 'c.md' } })]),
            discussion('talk', [note(8, 'One'), note(9, 'Two')]),
          ],
          { hasNextPage: false },
          { approvedBy: { nodes: [user('bob')] } },
        ),
      );

      const { reviews, comments, threads, requestedReviewers } = await fetchReviewActivity(pr);

      expect(reviews.map(({ id }) => id)).toEqual(['approval-bob', '3', '4']);
      expect(comments.map(({ id }) => id)).toEqual(['2']);
      expect(requestedReviewers).toEqual([]);
      expect(
        threads.map(({ comments: notes, ...thread }) => ({
          ...thread,
          notes: notes.map(({ id }) => id),
        })),
      ).toEqual([
        {
          id: 'replied',
          path: undefined,
          line: undefined,
          resolved: true,
          canReply: true,
          canResolve: false,
          notes: ['5'],
        },
        {
          id: 'diff',
          path: 'b.md',
          line: 3,
          resolved: false,
          canReply: true,
          canResolve: true,
          notes: ['6'],
        },
        {
          id: 'file',
          path: 'c.md',
          line: undefined,
          resolved: false,
          canReply: true,
          canResolve: false,
          notes: ['7'],
        },
        {
          id: 'talk',
          path: undefined,
          line: undefined,
          resolved: false,
          canReply: true,
          canResolve: false,
          notes: ['8', '9'],
        },
      ]);
    });

    test('reads every page', async () => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(
          activityPage([discussion('a', [note(1, 'A')])], {
            hasPreviousPage: true,
            startCursor: 'x',
          }),
        )
        .mockResolvedValueOnce(activityPage([discussion('b', [note(2, 'B')])]));

      const { comments } = await fetchReviewActivity(pr);

      expect(comments.map(({ id }) => id)).toEqual(['2', '1']);
      expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.any(String), { iid: '5', cursor: 'x' });
    });

    test('stops after the page limit', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue(
        activityPage([], { hasPreviousPage: true, startCursor: 'x' }),
      );

      await fetchReviewActivity(pr);

      expect(fetchGraphQL).toHaveBeenCalledTimes(20);
    });

    test('fails when the merge request can’t be read', async () => {
      await expect(fetchReviewActivity(pr)).rejects.toThrow('couldn’t be loaded');
    });
  });

  describe('neutralizeQuickActions', () => {
    test('breaks every line starting with a slash', () => {
      expect(neutralizeQuickActions('/merge\n\r/close\r\n a /b\n```\n/x\n```')).toBe(
        '\u200B/merge\n\r\u200B/close\r\n a /b\n```\n\u200B/x\n```',
      );
    });
  });

  describe('writing', () => {
    test('adds a comment', async () => {
      await addReviewComment(pr, '/close');

      expect(fetchAPI).toHaveBeenCalledExactlyOnceWith('/mr/5/notes', {
        method: 'POST',
        body: { body: '\u200B/close' },
      });
    });

    test('replies to a thread', async () => {
      await replyToThread(pr, 'abc', 'Hi');

      expect(fetchAPI).toHaveBeenCalledExactlyOnceWith('/mr/5/discussions/abc/notes', {
        method: 'POST',
        body: { body: 'Hi' },
      });
    });

    test('resolves a thread', async () => {
      await resolveThread(pr, 'abc', false);

      expect(fetchAPI).toHaveBeenCalledExactlyOnceWith('/mr/5/discussions/abc', {
        method: 'PUT',
        body: { resolved: false },
      });
    });

    test('withdraws an approval only if given', async () => {
      await withdrawApproval(pr);

      expect(fetchAPI).toHaveBeenCalledExactlyOnceWith('/mr/5/approvals');
    });
  });

  describe('submitReview', () => {
    test('only posts a note for a comment', async () => {
      await submitReview(pr, { verdict: 'commented', body: 'Note' });

      expect(fetchAPI).toHaveBeenCalledExactlyOnceWith('/mr/5/notes', expect.anything());
      expect(fetchGraphQL).not.toHaveBeenCalled();
    });

    test('withdraws the approval, posts and requests changes', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce({ user_has_approved: true });

      await submitReview(pr, { verdict: 'changes_requested', body: 'No' });

      expect(vi.mocked(fetchAPI).mock.calls.map(([path]) => path)).toEqual([
        '/mr/5/approvals',
        '/mr/5/unapprove',
        '/mr/5/notes',
      ]);
      expect(fetchGraphQL).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('mergeRequestRequestChanges'),
        { iid: '5' },
      );
    });

    test('ignores a failure to request changes natively', async () => {
      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Unknown mutation'));

      await expect(
        submitReview(pr, { verdict: 'changes_requested', body: 'No' }),
      ).resolves.toBeUndefined();
    });
  });

  describe('fetchReviewerCandidates', () => {
    test('lists active writers other than the author', async () => {
      /**
       * Make a member.
       * @param {number} id ID.
       * @param {string} username Username.
       * @param {object} [overrides] Properties to override.
       * @returns {any} Member.
       */
      const member = (id, username, overrides = {}) => ({
        id,
        username,
        name: username.toUpperCase(),
        state: 'active',
        access_level: 30,
        avatar_url: 'https://x/a.png',
        ...overrides,
      });

      vi.mocked(fetchAPI).mockResolvedValue([
        member(1, 'owner'),
        member(2, 'bob'),
        member(2, 'bob'),
        member(3, 'guest', { access_level: 20 }),
        member(4, 'gone', { state: 'blocked' }),
        member(5, 'eve', { name: '', avatar_url: null, access_level: 50 }),
      ]);

      await expect(fetchReviewerCandidates(pr)).resolves.toEqual([
        { login: 'bob', name: 'BOB', avatarURL: 'https://x/a.png', id: 2 },
        { login: 'eve', name: 'eve', avatarURL: undefined, id: 5 },
      ]);
      expect(fetchAPI).toHaveBeenCalledWith('/projects/group%2Fproject/members/all?per_page=100');
    });
  });

  describe('setReviewerRequest', () => {
    const bob = { login: 'bob', name: 'Bob', id: 2 };

    /**
     * Mock the current reviewers.
     * @param {number[]} ids IDs.
     * @param {boolean} [multiple] Whether more than one is allowed.
     */
    const mockReviewers = (ids, multiple = true) => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: {
          mergeRequest: {
            allowsMultipleReviewers: multiple,
            reviewers: { nodes: ids.map((id) => ({ id: `gid://gitlab/User/${id}` })) },
          },
        },
      });
    };

    /**
     * Mock the reviewers GitLab saves.
     * @param {number[]} ids IDs.
     */
    const mockSaved = (ids) => {
      vi.mocked(fetchAPI).mockResolvedValue({ reviewers: ids.map((id) => ({ id })) });
    };

    test('adds a reviewer, keeping the others', async () => {
      mockReviewers([1]);
      mockSaved([1, 2]);

      await setReviewerRequest(pr, bob, true);

      expect(fetchAPI).toHaveBeenCalledExactlyOnceWith('/mr/5', {
        method: 'PUT',
        body: { reviewer_ids: [1, 2] },
      });
    });

    test('removes the last reviewer', async () => {
      mockReviewers([2]);
      mockSaved([]);

      await setReviewerRequest(pr, bob, false);

      expect(fetchAPI).toHaveBeenCalledWith('/mr/5', {
        method: 'PUT',
        body: { reviewer_ids: [0] },
      });
    });

    test('keeps the others when removing one', async () => {
      mockReviewers([1, 2]);
      mockSaved([1]);

      await setReviewerRequest(pr, bob, false);

      expect(fetchAPI).toHaveBeenCalledWith('/mr/5', {
        method: 'PUT',
        body: { reviewer_ids: [1] },
      });
    });

    test.each([
      [true, [2]],
      [false, [1]],
    ])('does nothing when already %s', async (requested, ids) => {
      mockReviewers(ids);

      await setReviewerRequest(pr, bob, requested);

      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('refuses to displace the only reviewer', async () => {
      mockReviewers([1], false);

      await expect(setReviewerRequest(pr, bob, true)).rejects.toThrow('only have one reviewer');
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('adds the only reviewer', async () => {
      mockReviewers([], false);
      mockSaved([2]);

      await expect(setReviewerRequest(pr, bob, true)).resolves.toBeUndefined();
    });

    test.each([
      ['the user wasn’t added', true, [1], [1]],
      ['someone was dropped', true, [1], [2]],
      ['the user wasn’t removed', false, [2], [2]],
    ])('fails when %s', async (_label, requested, current, saved) => {
      mockReviewers(current);
      mockSaved(saved);

      await expect(setReviewerRequest(pr, bob, requested)).rejects.toThrow('didn’t change');
    });

    test('fails when the response has no reviewers', async () => {
      mockReviewers([]);

      await expect(setReviewerRequest(pr, bob, true)).rejects.toThrow('didn’t change');
    });

    test('fails without a user ID or merge request', async () => {
      mockReviewers([]);

      await expect(setReviewerRequest(pr, { login: 'x', name: 'x' }, true)).rejects.toThrow(
        'couldn’t be changed',
      );

      vi.mocked(fetchGraphQL).mockResolvedValue({});

      await expect(setReviewerRequest(pr, bob, true)).rejects.toThrow('couldn’t be changed');
    });
  });
});

describe('reusing the earlier notes on a reload', () => {
  /** @type {{ updatedAt: string, startCursor: string }} */
  let latest;

  beforeEach(() => {
    vi.resetAllMocks();
    dataGeneration.current += 1;
    latest = { updatedAt: '2026-01-01T00:00:00Z', startCursor: 'x' };
    vi.mocked(fetchAPI).mockResolvedValue({});
    vi.mocked(fetchGraphQL).mockImplementation(async (query, variables) => {
      if (/** @type {any} */ (variables)?.iids) {
        const { updatedAt, startCursor } = latest;
        const notes = { nodes: [], pageInfo: { hasPreviousPage: true, startCursor } };

        return { project: { mergeRequests: { nodes: [{ iid: '5', updatedAt, notes }] } } };
      }

      return /** @type {any} */ (variables)?.cursor
        ? { project: { mergeRequest: { notes: { nodes: [note(1, RECORD)] } } } }
        : activityPage([]);
    });
  });

  /**
   * Read the states.
   * @returns {Promise<number>} Number of readings of earlier notes so far.
   */
  const read = async () => {
    const states = await fetchReviewStates([pr]);

    expect(states.get(5)?.reviews.map(({ id }) => id)).toEqual(['1']);

    return vi.mocked(fetchGraphQL).mock.calls.filter(([, v]) => /** @type {any} */ (v)?.cursor)
      .length;
  };

  test('reads them once until the merge request or its latest notes change', async () => {
    expect(await read()).toBe(1);
    expect(await read()).toBe(1);
    latest.updatedAt = '2026-01-01T00:05:00Z';
    expect(await read()).toBe(2);
    latest.startCursor = 'y';
    expect(await read()).toBe(3);
  });

  test('reads them each time for a merge request updated a moment ago', async () => {
    latest.updatedAt = new Date().toISOString();

    expect(await read()).toBe(1);
    expect(await read()).toBe(2);
  });

  test.each([
    ['adding a comment', () => addReviewComment(pr, 'x')],
    ['submitting a review', () => submitReview(pr, { verdict: 'commented', body: 'x' })],
    ['withdrawing an approval', () => withdrawApproval(pr)],
    ['replying', () => replyToThread(pr, '1', 'x')],
    ['resolving a thread', () => resolveThread(pr, '1', true)],
    ['reading the activity', () => fetchReviewActivity(pr)],
    ['changing the reviewers', () => setReviewerRequest(pr, { id: 2 }, true).catch(() => {})],
  ])('reads them again after %s', async (_, change) => {
    await read();
    await change();

    expect(await read()).toBe(2);
  });
});
