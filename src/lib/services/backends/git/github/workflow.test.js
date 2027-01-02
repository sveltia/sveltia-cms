import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { mergeRefusedPullRequest } from '$lib/services/backends/git/github/auto-merge';
import { commitChanges } from '$lib/services/backends/git/github/commits';
import { repository } from '$lib/services/backends/git/github/repository';
import githubWorkflow, {
  approve,
  createBranch,
  discard,
  fetchMergeState,
  fetchPullRequests,
  fetchUnchangedPaths,
  parseForkPullRequest,
  parsePullRequest,
  publish,
  savePullRequest,
  updateStatus,
  withdrawApproval,
} from '$lib/services/backends/git/github/workflow';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { cmsConfig } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createMockForkPullRequest } from '$lib/test/factories';
import { PATH_STATES, UNCHANGED_PATHS } from '$lib/test/path-states';

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);
vi.mock('$lib/services/backends/git/github/auto-merge');
vi.mock('$lib/services/backends/git/github/commits');
vi.mock('$lib/services/backends/git/github/blobs');
vi.mock('$lib/services/backends/git/github/repository', () => ({
  repository: { owner: 'owner', repo: 'repo', branch: 'main' },
}));
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));

/**
 * Create a raw pull request node as returned by the GraphQL API.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Node.
 */
const createNode = (overrides = {}) => ({
  id: 'PR_1',
  number: 1,
  title: 'Create Post “hello”',
  url: 'https://github.com/owner/repo/pull/1',
  isDraft: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
  headRefName: 'cms/posts/hello',
  baseRefName: 'main',
  headRefOid: 'abc123',
  author: {
    login: 'me',
    name: 'Me',
    email: 'me@example.com',
    databaseId: 123,
    avatarUrl: 'https://example.com/a.png',
  },
  labels: { nodes: [{ name: 'sveltia-cms/draft' }] },
  files: { nodes: [{ path: 'content/posts/hello.md', changeType: 'ADDED' }] },
  ...overrides,
});

/**
 * Stub the state read across the workflow service: the site configuration, and the Open Authoring
 * state that decides which of the two flows a call takes.
 * @param {object} [args] Arguments.
 * @param {object | null} [args.backend] Backend configuration, or `null` for no configuration at
 * all. It can’t be `undefined`, which the parameter default would replace.
 * @param {{ owner: string, repo: string }} [args.fork] Fork the contributor writes to, which turns
 * the Open Authoring flow on.
 */
const mockStores = ({ backend = { name: 'github' }, fork = undefined } = {}) => {
  forkedRepository.current = /** @type {any} */ (fork);
  cmsConfig.current = /** @type {any} */ (backend ? { backend } : undefined);
};

describe('GitHub Editorial Workflow service', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockStores();
    vi.mocked(fetchAPI).mockResolvedValue({});
    vi.mocked(fetchGraphQL).mockResolvedValue({});
  });

  test('exports the expected service structure', () => {
    expect(githubWorkflow).toEqual({
      fetchPullRequests: expect.any(Function),
      savePullRequest: expect.any(Function),
      updateStatus: expect.any(Function),
      approve: expect.any(Function),
      withdrawApproval: expect.any(Function),
      fetchBranchHead: expect.any(Function),
      fetchMergeState: expect.any(Function),
      fetchUnchangedPaths: expect.any(Function),
      fetchPullRequestCommits: expect.any(Function),
      publish: expect.any(Function),
      discard: expect.any(Function),
      createBranch: expect.any(Function),
      openRequest: expect.any(Function),
      deleteBranch: expect.any(Function),
      fetchReviewStates: expect.any(Function),
      fetchReviewActivity: expect.any(Function),
      submitReview: expect.any(Function),
      addReviewComment: expect.any(Function),
      replyToThread: expect.any(Function),
      resolveThread: expect.any(Function),
      fetchReviewerCandidates: expect.any(Function),
      setReviewerRequest: expect.any(Function),
    });
  });

  describe('parsePullRequest', () => {
    test('ignores a pull request from a fork', () => {
      // An Open Authoring contribution that a maintainer labelled by hand is left to
      // `parseForkPullRequest`, which treats it as untrusted, rather than taken for the CMS’s own
      expect(parsePullRequest(createNode({ isCrossRepository: true }))).toBeUndefined();
    });

    test('ignores a pull request to a branch other than the configured one', () => {
      // One whose base branch was changed on GitHub after the CMS opened it, or one labelled by
      // hand. Listing it would move the label on someone else’s request, and publish the entry
      // into that other branch
      expect(parsePullRequest(createNode({ baseRefName: 'develop' }))).toBeUndefined();
    });

    test('keeps the description as it is', () => {
      const body = 'Automatically generated\n\n<!-- sveltia-cms:deletion-group=group-1 -->';

      expect(parsePullRequest(createNode({ body }))?.description).toBe(body);
      // The API gives an empty description as `null`
      expect(parsePullRequest(createNode({ body: null }))?.description).toBe('');
    });

    test('parses a CMS-managed pull request', () => {
      const result = parsePullRequest(createNode());

      expect(result).toEqual({
        number: 1,
        nodeId: 'PR_1',
        title: 'Create Post “hello”',
        url: 'https://github.com/owner/repo/pull/1',
        branch: 'cms/posts/hello',
        headSHA: 'abc123',
        status: 'draft',
        createdDate: new Date('2026-01-01T00:00:00Z'),
        updatedDate: new Date('2026-01-02T00:00:00Z'),
        author: { name: 'Me', email: 'me@example.com', id: 123, login: 'me' },
        files: [
          {
            path: 'content/posts/hello.md',
            sha: '',
            size: 0,
            deleted: false,
            renamed: false,
          },
        ],
        description: '',
      });
    });

    test('returns undefined without a CMS label', () => {
      expect(
        parsePullRequest(createNode({ labels: { nodes: [{ name: 'bug' }] } })),
      ).toBeUndefined();
    });

    test('picks up a pull request created with Netlify/Decap CMS', () => {
      const result = parsePullRequest(
        createNode({ labels: { nodes: [{ name: 'decap-cms/pending_review' }] } }),
      );

      expect(result?.status).toBe('pending_review');
    });

    test('flags the change types that need a follow-up REST request', () => {
      const files = parsePullRequest(
        createNode({
          files: {
            nodes: [
              { path: 'content/posts/hello.md', changeType: 'MODIFIED' },
              { path: 'content/posts/old.md', changeType: 'DELETED' },
              { path: 'content/posts/renamed.md', changeType: 'RENAMED' },
            ],
          },
        }),
      )?.files;

      expect(files?.map(({ deleted, renamed }) => ({ deleted, renamed }))).toEqual([
        { deleted: false, renamed: false },
        { deleted: true, renamed: false },
        { deleted: false, renamed: true },
      ]);
    });

    test('handles a pull request with no changed file', () => {
      expect(parsePullRequest(createNode({ files: null }))?.files).toEqual([]);
    });

    test('handles a missing author and a bot author without a name', () => {
      expect(parsePullRequest(createNode({ author: null }))?.author).toBeUndefined();

      expect(parsePullRequest(createNode({ author: { login: 'bot' } }))?.author).toEqual({
        name: 'bot',
        email: '',
        id: undefined,
        login: 'bot',
      });
    });
  });

  describe('fetchPullRequests', () => {
    test('returns only the CMS-managed pull requests with their file contents', async () => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            pullRequests: {
              nodes: [createNode(), createNode({ labels: { nodes: [{ name: 'bug' }] } })],
            },
          },
        })
        .mockResolvedValueOnce({
          repository: { file_0: { oid: 'sha1', byteSize: 7, isBinary: false, text: '# Hello' } },
        });

      const result = await fetchPullRequests();

      expect(result).toHaveLength(1);
      expect(result[0].files[0].text).toBe('# Hello');
      // The paths come from the pull request query itself, so no REST request is needed
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('asks the API to match the status labels, including the legacy ones', async () => {
      await fetchPullRequests();

      const [query] = vi.mocked(fetchGraphQL).mock.calls[0];

      // The cap has to apply to the CMS’s own pull requests, not to the whole repository
      expect(query).toContain('labels: ["sveltia-cms/draft"');
      expect(query).toContain('"decap-cms/pending_deletion"]');
      expect(query).toContain('first: 100');
    });

    test('falls back to the REST API only for a pull request with a renamed file', async () => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            pullRequests: {
              nodes: [
                createNode({
                  files: {
                    nodes: [{ path: 'content/posts/renamed.md', changeType: 'RENAMED' }],
                  },
                }),
              ],
            },
          },
        })
        .mockResolvedValueOnce({
          repository: { file_0: { oid: 'sha1', byteSize: 7, isBinary: false, text: '# Hello' } },
        });

      vi.mocked(fetchAPI).mockResolvedValue([
        {
          filename: 'content/posts/renamed.md',
          status: 'renamed',
          previous_filename: 'content/posts/hello.md',
        },
      ]);

      const result = await fetchPullRequests();

      expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls/1/files?per_page=100');
      expect(result[0].files[0].previousPath).toBe('content/posts/hello.md');
    });

    test('handles an empty response', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({});
      await expect(fetchPullRequests()).resolves.toEqual([]);
    });
  });

  describe('createBranch', () => {
    /**
     * Mock the base query that supplies the repository node ID and the configured branch head.
     */
    const mockBase = () => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        fork: { id: 'R_1' },
        base: { ref: { target: { oid: 'abc' } } },
      });
    };

    test('creates the reference with a mutation, which never returns a failed HTTP status', async () => {
      mockBase();
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({ createRef: { ref: { name: 'x' } } });

      await expect(createBranch('cms/posts/hello')).resolves.toEqual({ headOid: 'abc' });

      expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.stringContaining('createRef'), {
        input: {
          repositoryId: 'R_1',
          name: 'refs/heads/cms/posts/hello',
          oid: 'abc',
        },
      });
    });

    // A GraphQL error comes back as a rejection carrying the message, not as a resolved response
    // with an `errors` key
    const alreadyExists = new Error('Server responded with an error', {
      cause: {
        status: 200,
        message: 'A ref named "refs/heads/cms/posts/hello" already exists in the repository.',
      },
    });

    /**
     * Mock the base query, then the open pull requests from an existing branch.
     * @param {any[]} nodes Pull request nodes.
     */
    const mockExisting = (nodes) => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({ fork: { id: 'R_1' }, base: { ref: { target: { oid: 'abc' } } } })
        .mockRejectedValueOnce(alreadyExists)
        .mockResolvedValueOnce({ repository: { pullRequests: { nodes } } });
    };

    test('resets an existing reference that has no open pull request', async () => {
      mockExisting([]);
      vi.mocked(fetchAPI).mockResolvedValueOnce({});

      // The branch is left behind by an earlier pull request for the same entry — one merged
      // without deleting the branch, or closed on GitHub rather than discarded in the CMS. Starting
      // from it as it stands would carry that work into the new pull request, so it starts over
      // from the configured branch instead, and the head is known like a fresh branch’s
      await expect(createBranch('cms/posts/hello')).resolves.toEqual({ headOid: 'abc' });

      expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.stringContaining('pullRequests'), {
        owner: 'owner',
        repo: 'repo',
        branch: 'cms/posts/hello',
      });
      expect(fetchAPI).toHaveBeenLastCalledWith(
        '/repos/owner/repo/git/refs/heads/cms/posts/hello',
        {
          method: 'PATCH',
          body: { sha: 'abc', force: true },
        },
      );
    });

    test('refuses to reuse an existing reference that has an open pull request', async () => {
      // The board doesn’t show the pull request — its label is gone, it’s beyond the number
      // fetched, or it was never the CMS’s — so whatever else the branch holds would be merged
      // along with the entry without anyone having seen it. The save is refused instead
      mockExisting([createNode({ number: 7 })]);

      await expect(createBranch('cms/posts/hello')).rejects.toThrow(
        'The workflow branch is in use by another pull request.',
      );

      // The branch is left alone
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('names the pull request the branch is in use by', async () => {
      mockExisting([createNode({ number: 7 })]);

      const error = await createBranch('cms/posts/hello').catch((ex) => ex);

      expect(error.cause.message).toBe('workflow.branch_in_use:{"number":"#7"}');
    });

    test('refuses to reuse an existing reference with a pull request to another branch', async () => {
      // Someone’s request to another branch isn’t the entry’s, and neither is the branch the CMS’s
      // to wipe, nor to commit onto: their work would go out with the entry
      mockExisting([createNode({ baseRefName: 'develop' })]);

      await expect(createBranch('cms/posts/hello')).rejects.toThrow(
        'The workflow branch is in use by another pull request.',
      );

      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('encodes the name of the reference it resets', async () => {
      mockExisting([]);
      vi.mocked(fetchAPI).mockResolvedValueOnce({});

      await createBranch('cms/posts/c#-tips');

      // Left as is, `#` would start a fragment, and the request would force-reset `cms/posts/c`,
      // another entry’s branch, instead
      expect(fetchAPI).toHaveBeenLastCalledWith(
        '/repos/owner/repo/git/refs/heads/cms/posts/c%23-tips',
        {
          method: 'PATCH',
          body: { sha: 'abc', force: true },
        },
      );
    });

    test('resets an existing reference whose only open pull request comes from a fork', async () => {
      // A contributor’s fork can have a branch of the same name, but its pull request isn’t this
      // branch’s
      mockExisting([createNode({ isCrossRepository: true })]);
      vi.mocked(fetchAPI).mockResolvedValueOnce({});

      await expect(createBranch('cms/posts/hello')).resolves.toEqual({ headOid: 'abc' });
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/owner/repo/git/refs/heads/cms/posts/hello',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    test('refuses an existing reference whose own pull request comes after ones from forks', async () => {
      // Open Authoring contributors editing the same entry use the same branch name, so their pull
      // requests can come first; the lookup has to reach past them rather than reset the branch
      mockExisting([
        createNode({ id: 'PR_2', number: 2, isCrossRepository: true }),
        createNode({ id: 'PR_3', number: 3, isCrossRepository: true }),
        createNode(),
      ]);

      await expect(createBranch('cms/posts/hello')).rejects.toThrow(
        'The workflow branch is in use by another pull request.',
      );

      expect(fetchGraphQL).toHaveBeenLastCalledWith(
        expect.stringContaining('first: 100'),
        expect.anything(),
      );
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('resets an existing reference when the repository can’t be read back', async () => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({ fork: { id: 'R_1' }, base: { ref: { target: { oid: 'abc' } } } })
        .mockRejectedValueOnce(alreadyExists)
        .mockResolvedValueOnce({ repository: null });
      vi.mocked(fetchAPI).mockResolvedValueOnce({});

      await expect(createBranch('cms/posts/hello')).resolves.toEqual({ headOid: 'abc' });
    });

    test('keeps an existing reference with Open Authoring', async () => {
      mockStores({ fork: { owner: 'contributor', repo: 'repo' } });
      mockBase();
      vi.mocked(fetchGraphQL).mockRejectedValueOnce(alreadyExists);

      // A draft is a branch without a pull request, so a leftover can’t be told from a live one
      await expect(createBranch('cms/posts/hello')).resolves.toEqual({});

      // The base query and the mutation, but no pull request lookup
      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('rethrows any other mutation error', async () => {
      mockBase();
      vi.mocked(fetchGraphQL).mockRejectedValueOnce(
        new Error('Server responded with an error', {
          cause: { status: 200, message: 'Resource not accessible by integration' },
        }),
      );

      await expect(createBranch('cms/posts/hello')).rejects.toThrow('Failed to create the branch.');
    });

    test('doesn’t retry a refused mutation without Open Authoring', async () => {
      // The fork is the configured repository itself, so there is no other copy to start from
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          fork: { id: 'R_1', ref: { name: 'main' }, defaultBranchRef: { name: 'main' } },
          base: { ref: { target: { oid: 'abc' } } },
        })
        .mockRejectedValueOnce(
          new Error('Server responded with an error', {
            cause: {
              status: 200,
              message: 'user does not have the correct permissions to execute `CreateRef`',
            },
          }),
        );

      await expect(createBranch('cms/posts/hello')).rejects.toThrow('Failed to create the branch.');
      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('rethrows an error that carries no cause', async () => {
      mockBase();
      vi.mocked(fetchGraphQL).mockRejectedValueOnce(new Error('Failed to send the request'));

      await expect(createBranch('cms/posts/hello')).rejects.toThrow('Failed to create the branch.');
    });

    test('reports a missing repository or configured branch', async () => {
      // The fork the branch goes in
      vi.mocked(fetchGraphQL).mockResolvedValue({ fork: null, base: {} });
      await expect(createBranch('cms/posts/hello')).rejects.toThrow('Failed to create the branch.');

      // The configured repository the branch starts from
      vi.mocked(fetchGraphQL).mockResolvedValue({ fork: { id: 'R_1' }, base: null });
      await expect(createBranch('cms/posts/hello')).rejects.toThrow('Failed to create the branch.');

      vi.mocked(fetchGraphQL).mockResolvedValue({ fork: { id: 'R_1' }, base: { ref: null } });
      await expect(createBranch('cms/posts/hello')).rejects.toThrow('Failed to create the branch.');

      expect(fetchAPI).not.toHaveBeenCalled();
    });
  });

  describe('savePullRequest', () => {
    const args = /** @type {any} */ ({
      changes: [],
      options: { commitType: 'create' },
      branch: 'cms/posts/hello',
      title: 'Create Post “hello”',
    });

    test('creates the branch and the pull request on the first save', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        fork: { id: 'R_1' },
        base: { ref: { target: { oid: 'abc' } } },
      });
      vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          number: 5,
          node_id: 'PR_5',
          title: 'x',
          html_url: 'u',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        })
        .mockResolvedValueOnce({});

      const result = await savePullRequest(args);

      // The branch was just created at this commit, so the backend doesn’t look its head up again
      expect(commitChanges).toHaveBeenCalledWith([], {
        commitType: 'create',
        branch: 'cms/posts/hello',
        headOid: 'abc',
      });

      expect(result.pullRequest.number).toBe(5);
    });

    test('starts over from the base head when the branch was left over', async () => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({ fork: { id: 'R_1' }, base: { ref: { target: { oid: 'abc' } } } })
        .mockRejectedValueOnce(
          new Error('Server responded with an error', {
            cause: { status: 200, message: 'already exists' },
          }),
        )
        .mockResolvedValueOnce({ repository: { pullRequests: { nodes: [] } } });
      vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

      await savePullRequest(args);

      // A branch left by an interrupted save, or by a pull request closed outside the CMS, is
      // reset to the base head, so the commit knows where it goes without looking the head up
      expect(commitChanges).toHaveBeenCalledWith([], expect.objectContaining({ headOid: 'abc' }));
    });

    test('refuses to save onto a branch with an open pull request the load missed', async () => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({ fork: { id: 'R_1' }, base: { ref: { target: { oid: 'abc' } } } })
        .mockRejectedValueOnce(
          new Error('Server responded with an error', {
            cause: { status: 200, message: 'already exists' },
          }),
        )
        .mockResolvedValueOnce({ repository: { pullRequests: { nodes: [createNode()] } } });

      await expect(savePullRequest({ ...args, status: 'draft' })).rejects.toThrow(
        'The workflow branch is in use by another pull request.',
      );

      // Nothing is committed, labelled or opened
      expect(commitChanges).not.toHaveBeenCalled();
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('reuses an existing pull request without creating a branch', async () => {
      const pullRequest = /** @type {any} */ ({ number: 5, branch: 'cms/posts/hello' });

      vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

      const result = await savePullRequest({ ...args, pullRequest });

      expect(fetchGraphQL).not.toHaveBeenCalled();
      expect(commitChanges).toHaveBeenCalledWith(
        [],
        expect.objectContaining({ headOid: undefined }),
      );
      expect(result.pullRequest).toBe(pullRequest);
    });

    test('records the deletion group in a reused pull request', async () => {
      const pullRequest = /** @type {any} */ ({ number: 5, branch: 'cms/posts/hello' });

      vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });
      vi.mocked(fetchAPI).mockResolvedValueOnce({ body: 'Edited' }).mockResolvedValueOnce({});

      const result = await savePullRequest({ ...args, pullRequest, deletionGroup: 'group-1' });

      expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls/5', {
        method: 'PATCH',
        body: { body: 'Edited\n\n<!-- sveltia-cms:deletion-group=group-1 -->' },
      });
      expect(result.pullRequest).toEqual({
        ...pullRequest,
        description: 'Edited\n\n<!-- sveltia-cms:deletion-group=group-1 -->',
      });
    });

    test('saves onto the head the entry was loaded or saved at', async () => {
      const pullRequest = /** @type {any} */ ({
        number: 5,
        branch: 'cms/posts/hello',
        headSHA: 'reviewed',
      });

      vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

      await savePullRequest({ ...args, pullRequest });

      // GitHub refuses the commit if anyone has pushed to the branch since
      expect(commitChanges).toHaveBeenCalledWith(
        [],
        expect.objectContaining({ headOid: 'reviewed' }),
      );
    });

    test('says so when the branch of the pull request has gone', async () => {
      const pullRequest = /** @type {any} */ ({ number: 5, branch: 'cms/posts/hello' });
      const apiError = new Error('Could not resolve to a Ref');

      vi.mocked(commitChanges).mockRejectedValue(apiError);
      // The branch is gone
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({ repository: { branchHead: null } });

      await expect(savePullRequest({ ...args, pullRequest })).rejects.toThrow(
        'Failed to save the changes.',
      );

      // Still there, or the lookup failed: GitHub’s own error is passed on
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        repository: { branchHead: { target: { oid: 'abc' } } },
      });
      await expect(savePullRequest({ ...args, pullRequest })).rejects.toBe(apiError);
      vi.mocked(fetchGraphQL).mockRejectedValueOnce(new Error('Failed to fetch'));
      await expect(savePullRequest({ ...args, pullRequest })).rejects.toBe(apiError);

      // A new branch’s failure isn’t looked into
      vi.mocked(fetchGraphQL)
        .mockReset()
        .mockResolvedValue({
          fork: { id: 'R_1' },
          base: { ref: { target: { oid: 'abc' } } },
        });
      await expect(savePullRequest(args)).rejects.toBe(apiError);
    });
  });

  describe('updateStatus', () => {
    test('updates the label and the draft state', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce({ labels: [] }).mockResolvedValueOnce({});

      const result = await updateStatus(
        /** @type {any} */ ({ number: 1, nodeId: 'PR_1', status: 'draft' }),
        'pending_publish',
      );

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('markPullRequestReadyForReview'),
        expect.anything(),
      );

      expect(result.status).toBe('pending_publish');
    });

    test('converts the pull request back to a draft', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce({ labels: [] }).mockResolvedValueOnce({});

      await updateStatus(
        /** @type {any} */ ({ number: 1, nodeId: 'PR_1', status: 'pending_review' }),
        'draft',
      );

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('convertPullRequestToDraft'),
        expect.anything(),
      );
    });

    test('leaves the draft state alone when it doesn’t change', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce({ labels: [] }).mockResolvedValueOnce({});

      // Both the review and ready stages are non-draft pull requests
      const result = await updateStatus(
        /** @type {any} */ ({ number: 1, nodeId: 'PR_1', status: 'pending_review' }),
        'pending_publish',
      );

      expect(fetchGraphQL).not.toHaveBeenCalled();
      expect(result.status).toBe('pending_publish');
    });
  });

  describe('fetchMergeState', () => {
    const pullRequest = /** @type {any} */ ({
      number: 1,
      branch: 'cms/posts/hello',
      headSHA: 'abc123',
    });

    /**
     * Create a pull request as returned by the REST API.
     * @param {object} [overrides] Properties to override.
     * @returns {any} Pull request.
     */
    const createRestPullRequest = (overrides = {}) => ({
      head: { sha: 'abc123', repo: { full_name: 'Owner/Repo' } },
      base: { ref: 'main', repo: { full_name: 'owner/repo' } },
      ...overrides,
    });

    test('lists the files as of the head commit by comparing it with the configured branch', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce(createRestPullRequest())
        .mockResolvedValueOnce({
          files: [
            { filename: 'content/posts/hello.md', status: 'modified' },
            { filename: 'content/posts/new.md', status: 'renamed', previous_filename: 'old.md' },
            { filename: 'static/a.png', status: 'added' },
            { filename: 'static/b.png', status: 'copied' },
            { filename: 'static/c.png', status: 'removed' },
            { filename: 'bin/run', status: 'changed' },
          ],
          merge_base_commit: { sha: 'base123' },
        });

      await expect(fetchMergeState(pullRequest)).resolves.toEqual({
        headSHA: 'abc123',
        onConfiguredBranches: true,
        files: [
          { path: 'content/posts/hello.md', status: 'modified', previousPath: undefined },
          { path: 'content/posts/new.md', status: 'renamed', previousPath: 'old.md' },
          { path: 'static/a.png', status: 'added', previousPath: undefined },
          { path: 'static/b.png', status: 'added', previousPath: undefined },
          { path: 'static/c.png', status: 'removed', previousPath: undefined },
          { path: 'bin/run', status: 'modified', previousPath: undefined },
        ],
        complete: true,
        mergeBaseSHA: 'base123',
      });

      expect(fetchAPI).toHaveBeenNthCalledWith(1, '/repos/owner/repo/pulls/1');
      // Pinned to the commit, so the list describes exactly what a merge pinned to it brings in
      // The full ref, as a tag could have the same name as the branch
      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/owner/repo/compare/refs/heads/main...abc123',
      );
    });

    test('reads the modes of the files that remain from the trees holding them', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce(createRestPullRequest())
        .mockResolvedValueOnce({
          files: [
            { filename: 'README.md', status: 'modified' },
            { filename: 'static/images/a.png', status: 'added' },
            { filename: 'static/images/link', status: 'added' },
            { filename: 'static/images/old.png', status: 'removed' },
          ],
        });
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        repository: {
          tree_0: { entries: [{ name: 'README.md', mode: 33261 }] },
          tree_1: {
            entries: [
              { name: 'a.png', mode: 33188 },
              { name: 'link', mode: 40960 },
            ],
          },
        },
      });

      const { files } = await fetchMergeState(pullRequest);

      expect(files.map(({ path, mode }) => [path, mode])).toEqual([
        ['README.md', '100755'],
        ['static/images/a.png', '100644'],
        ['static/images/link', '120000'],
        ['static/images/old.png', undefined],
      ]);

      // One tree per folder, the root included, and none for a removed file’s folder alone
      const [[query]] = vi.mocked(fetchGraphQL).mock.calls;

      expect(query).toContain('tree_0: \n      object(expression: "abc123:")');
      expect(query).toContain('object(expression: "abc123:static/images")');
      expect(query).not.toContain('tree_2');
    });

    test('flags a list that may have been cut short', async () => {
      // As many files as the comparison lists at most
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce(createRestPullRequest())
        .mockResolvedValueOnce({
          files: Array.from({ length: 300 }, (_, i) => ({ filename: `${i}.md`, status: 'added' })),
        });

      await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({ complete: false });
    });

    test('lists nothing when the branch has moved on from the commit on record', async () => {
      // The check refuses a moved branch outright, so a commit that won’t be merged isn’t compared,
      // which could otherwise be cut short and have the refusal put down to changes it can’t show
      vi.mocked(fetchAPI).mockResolvedValueOnce(createRestPullRequest());

      await expect(fetchMergeState({ ...pullRequest, headSHA: 'old456' })).resolves.toEqual({
        headSHA: 'abc123',
        onConfiguredBranches: true,
        files: [],
        complete: true,
      });

      expect(fetchAPI).toHaveBeenCalledOnce();
      expect(fetchGraphQL).not.toHaveBeenCalled();
    });

    test('handles a comparison without files', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce(createRestPullRequest()).mockResolvedValueOnce({});

      await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({
        files: [],
        complete: true,
      });
    });

    test.each([
      ['goes to another branch', { base: { ref: 'develop', repo: { full_name: 'owner/repo' } } }],
      ['goes to another repository', { base: { ref: 'main', repo: { full_name: 'other/repo' } } }],
      ['comes from a fork', { head: { sha: 'abc123', repo: { full_name: 'fork/repo' } } }],
      ['comes from a deleted fork', { head: { sha: 'abc123', repo: null } }],
      ['has no head', { head: undefined, base: undefined }],
    ])('reports a pull request that %s without comparing it', async (_label, overrides) => {
      vi.mocked(fetchAPI).mockResolvedValueOnce(createRestPullRequest(overrides));

      await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({
        onConfiguredBranches: false,
        files: [],
        complete: false,
      });

      expect(fetchAPI).toHaveBeenCalledOnce();
    });
  });

  describe('fetchUnchangedPaths', () => {
    /**
     * Answer the tree queries the way GitHub does, with the shared entries in the root folder and
     * in `content/posts`, and `null` for a folder that isn’t there.
     * @param {string} baseRef Full ref of the configured branch.
     */
    const mockTrees = (baseRef) => {
      vi.mocked(fetchGraphQL).mockImplementation(async (query) => ({
        repository: Object.fromEntries(
          [...query.matchAll(/(tree_\d+):\s*object\(expression: "([^"]*)"\)/g)].map(
            ([, alias, expression]) => {
              const [ref, dir] = expression.split(':');
              const side = ref === baseRef ? 0 : 1;

              if (!['', 'content', 'content/posts'].includes(dir)) {
                return [alias, null];
              }

              return [
                alias,
                {
                  entries: [
                    ...(dir === 'content' ? [{ name: 'posts', mode: 0o040000, oid: 't1' }] : []),
                    ...Object.entries(PATH_STATES).flatMap(([name, sides]) => {
                      const entry = sides[side];

                      return entry ? [{ name, mode: parseInt(entry[0], 8), oid: entry[1] }] : [];
                    }),
                  ],
                },
              ];
            },
          ),
        ),
      }));
    };

    test.each([
      ['at the root', ''],
      ['in a nested folder', 'content/posts/'],
    ])('compares the mode and object ID of each entry %s', async (_label, prefix) => {
      mockTrees('refs/heads/main');

      const paths = Object.keys(PATH_STATES).map((name) => `${prefix}${name}`);

      await expect(fetchUnchangedPaths({ headSHA: 'abc123', paths })).resolves.toEqual({
        identical: UNCHANGED_PATHS.identical.map((name) => `${prefix}${name}`),
        missing: UNCHANGED_PATHS.missing.map((name) => `${prefix}${name}`),
      });

      const queries = vi.mocked(fetchGraphQL).mock.calls.map(([query]) => query);
      const dir = prefix.slice(0, -1);

      expect(queries).toHaveLength(2);
      expect(queries[0]).toContain(`object(expression: "refs/heads/main:${dir}")`);
      expect(queries[1]).toContain(`object(expression: "abc123:${dir}")`);
      expect(queries[0]).toMatch(/entries \{\s*name\s*mode\s*oid\s*\}/);
    });

    test('reports a file in a folder missing from both as missing', async () => {
      mockTrees('refs/heads/main');

      await expect(
        fetchUnchangedPaths({
          headSHA: 'abc123',
          paths: ['gone/old.md', 'content/posts/added.md'],
        }),
      ).resolves.toEqual({ identical: [], missing: ['gone/old.md'] });
    });
  });

  describe('publish', () => {
    test('merges the pull request and deletes the branch', async () => {
      // The merge is pinned to the head the entry was loaded or saved at, so a commit pushed since
      // makes GitHub refuse it
      await publish(
        /** @type {any} */ ({
          number: 1,
          branch: 'cms/posts/hello',
          title: 'Create Post',
          headSHA: 'abc123',
        }),
      );

      expect(fetchAPI).toHaveBeenNthCalledWith(1, '/repos/owner/repo/pulls/1/merge', {
        method: 'PUT',
        body: { merge_method: 'merge', commit_title: 'Create Post', sha: 'abc123' },
      });

      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/owner/repo/git/refs/heads/cms/posts/hello',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    test('uses a squash merge when configured', async () => {
      mockStores({ backend: { name: 'github', squash_merges: true } });

      await publish(/** @type {any} */ ({ number: 1, branch: 'cms/posts/hello', title: 't' }));

      expect(fetchAPI).toHaveBeenNthCalledWith(
        1,
        '/repos/owner/repo/pulls/1/merge',
        expect.objectContaining({ body: expect.objectContaining({ merge_method: 'squash' }) }),
      );
    });

    test('falls back to a regular merge without the config', async () => {
      mockStores({ backend: null });

      await publish(/** @type {any} */ ({ number: 1, branch: 'cms/posts/hello', title: 't' }));

      expect(fetchAPI).toHaveBeenNthCalledWith(
        1,
        '/repos/owner/repo/pulls/1/merge',
        expect.objectContaining({ body: expect.objectContaining({ merge_method: 'merge' }) }),
      );
    });

    describe('when GitHub refuses the merge', () => {
      const pullRequest = /** @type {any} */ ({
        number: 1,
        branch: 'cms/posts/hello',
        title: 'Create Post',
        headSHA: 'abc123',
      });

      /**
       * Create the error `fetchAPI` throws for a failed request.
       * @param {number} status HTTP status code.
       * @returns {Error} Error.
       */
      const createError = (status) =>
        new Error('Server responded with an error', {
          cause: { status, message: 'Pull Request is not mergeable' },
        });

      test('makes what it can of a 405, then deletes the branch', async () => {
        // Everything that stops a merge comes back as a 405
        const refusal = createError(405);

        mockStores({ backend: { name: 'github', squash_merges: true } });
        vi.mocked(fetchAPI).mockRejectedValueOnce(refusal).mockResolvedValueOnce({});

        await publish(pullRequest);

        expect(mergeRefusedPullRequest).toHaveBeenCalledWith({
          pullRequest,
          squash: true,
          merge: expect.any(Function),
          refusal,
        });

        // The merge function handed over makes the same merge again, pinned to the same commit
        const [[{ merge }]] = vi.mocked(mergeRefusedPullRequest).mock.calls;

        await merge();

        expect(fetchAPI).toHaveBeenNthCalledWith(3, '/repos/owner/repo/pulls/1/merge', {
          method: 'PUT',
          body: { merge_method: 'squash', commit_title: 'Create Post', sha: 'abc123' },
        });
        expect(fetchAPI).toHaveBeenNthCalledWith(
          2,
          '/repos/owner/repo/git/refs/heads/cms/posts/hello',
          expect.objectContaining({ method: 'DELETE' }),
        );
      });

      test('leaves the branch alone when the pull request won’t be merged', async () => {
        vi.mocked(fetchAPI).mockRejectedValueOnce(createError(405));
        vi.mocked(mergeRefusedPullRequest).mockRejectedValueOnce(new Error('Not merged'));

        await expect(publish(pullRequest)).rejects.toThrow('Not merged');
        expect(fetchAPI).toHaveBeenCalledOnce();
      });

      test('reports any other refusal without checking the merge', async () => {
        vi.mocked(fetchAPI).mockRejectedValueOnce(createError(409));

        await expect(publish(pullRequest)).rejects.toThrow('Server responded with an error');
        expect(fetchAPI).toHaveBeenCalledOnce();
        expect(mergeRefusedPullRequest).not.toHaveBeenCalled();
      });
    });
  });

  describe('approve', () => {
    test('sends the text of the review, if any', async () => {
      await approve(/** @type {any} */ ({ number: 1, headSHA: 'abc' }), 'Looks good');

      expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls/1/reviews', {
        method: 'POST',
        body: { event: 'APPROVE', commit_id: 'abc', body: 'Looks good' },
      });
    });

    test('approves the pull request pinned to its head commit', async () => {
      await approve(/** @type {any} */ ({ number: 1, headSHA: 'abc' }));

      expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls/1/reviews', {
        method: 'POST',
        body: { event: 'APPROVE', commit_id: 'abc' },
      });
    });
  });

  describe('withdrawApproval', () => {
    beforeEach(() => {
      user.account = /** @type {any} */ ({ login: 'me' });
    });

    afterEach(() => {
      user.account = undefined;
    });

    test('dismisses the user’s standing approvals of the pull request', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce([
        { id: 1, state: 'APPROVED', user: { login: 'me' } },
        { id: 2, state: 'APPROVED', user: { login: 'alex' } },
        { id: 3, state: 'APPROVED', user: { login: 'me' } },
      ]);

      await withdrawApproval(/** @type {any} */ ({ number: 1 }));

      expect(fetchAPI).toHaveBeenNthCalledWith(
        1,
        '/repos/owner/repo/pulls/1/reviews?per_page=100&page=1',
      );
      expect(vi.mocked(fetchAPI).mock.calls.slice(1)).toEqual(
        [1, 3].map((id) => [
          `/repos/owner/repo/pulls/1/reviews/${id}/dismissals`,
          {
            method: 'PUT',
            body: { message: 'The entry is no longer ready to publish.', event: 'DISMISS' },
          },
        ]),
      );
    });

    test('finds an approval past the first page of reviews', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce(
          Array.from({ length: 100 }, (_, index) => ({
            id: index + 1,
            state: 'COMMENTED',
            user: { login: 'alex' },
          })),
        )
        .mockResolvedValueOnce([{ id: 101, state: 'APPROVED', user: { login: 'me' } }]);

      await withdrawApproval(/** @type {any} */ ({ number: 1 }));

      expect(vi.mocked(fetchAPI).mock.calls).toEqual([
        ['/repos/owner/repo/pulls/1/reviews?per_page=100&page=1'],
        ['/repos/owner/repo/pulls/1/reviews?per_page=100&page=2'],
        [
          '/repos/owner/repo/pulls/1/reviews/101/dismissals',
          {
            method: 'PUT',
            body: { message: 'The entry is no longer ready to publish.', event: 'DISMISS' },
          },
        ],
      ]);
    });

    test('stops after 10 pages of reviews', async () => {
      vi.mocked(fetchAPI).mockResolvedValue(
        Array.from({ length: 100 }, (_, index) => ({
          id: index + 1,
          state: 'COMMENTED',
          user: { login: 'alex' },
        })),
      );

      await withdrawApproval(/** @type {any} */ ({ number: 1 }));

      expect(fetchAPI).toHaveBeenCalledTimes(10);
      expect(fetchAPI).toHaveBeenLastCalledWith(
        '/repos/owner/repo/pulls/1/reviews?per_page=100&page=10',
      );
    });
  });

  describe('discard', () => {
    test('closes the pull request and deletes the branch', async () => {
      await discard(/** @type {any} */ ({ number: 1, branch: 'cms/posts/hello' }));

      expect(fetchAPI).toHaveBeenNthCalledWith(1, '/repos/owner/repo/pulls/1', {
        method: 'PATCH',
        body: { state: 'closed' },
      });

      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/owner/repo/git/refs/heads/cms/posts/hello',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  describe('Open Authoring', () => {
    /** The fork every test in this block writes to. */
    const fork = { owner: 'contributor', repo: 'repo' };

    beforeEach(() => {
      mockStores({ fork });
    });

    describe('fetchPullRequests', () => {
      test('lists the fork’s branches rather than the labelled pull requests', async () => {
        vi.mocked(fetchGraphQL).mockResolvedValue({ repository: { refs: { nodes: [] } } });

        await fetchPullRequests();

        expect(fetchGraphQL).toHaveBeenCalledWith(
          expect.stringContaining('refs('),
          expect.any(Object),
        );
      });
    });

    describe('createBranch', () => {
      test('creates the branch in the fork, from the configured repository’s head', async () => {
        vi.mocked(fetchGraphQL).mockResolvedValue({
          fork: { id: 'R_fork' },
          base: { ref: { target: { oid: 'upstream-head' } } },
        });
        await expect(createBranch('cms/contributor/repo/posts/hello')).resolves.toEqual({
          headOid: 'upstream-head',
        });

        // Only the fork is named explicitly; the configured repository comes from the shared
        // GraphQL variables
        expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('query'), {
          forkOwner: 'contributor',
          forkRepo: 'repo',
        });

        // The branch goes in the fork but starts from the head upstream, so a fork that has
        // drifted doesn’t pass its own commits on
        expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.stringContaining('createRef'), {
          input: expect.objectContaining({ repositoryId: 'R_fork', oid: 'upstream-head' }),
        });
      });

      // What GitHub says when an OAuth token without the `workflow` scope would bring changes to
      // GitHub Actions workflow files into the fork
      const refusal = 'contributor does not have the correct permissions to execute `CreateRef`';

      const refused = new Error('Server responded with an error', {
        cause: { status: 200, message: refusal },
      });

      /**
       * Mock the base query, with the fork’s own copy of the configured branch, if it has one, and
       * its default branch.
       * @param {object} [options] Options.
       * @param {boolean} [options.hasCopy] Whether the fork has a copy of the configured branch.
       * @param {string | null} [options.defaultBranch] Name of the fork’s default branch.
       */
      const mockBase = ({ hasCopy = true, defaultBranch = 'main' } = {}) => {
        vi.mocked(fetchGraphQL).mockResolvedValueOnce({
          fork: {
            id: 'R_fork',
            ref: hasCopy ? { name: 'main' } : null,
            defaultBranchRef: defaultBranch ? { name: defaultBranch } : null,
          },
          base: { ref: { target: { oid: 'upstream-head' } } },
        });
      };

      test('starts from where the fork’s copy of the branch meets it when the head upstream is refused', async () => {
        mockBase();
        vi.mocked(fetchGraphQL)
          .mockRejectedValueOnce(refused)
          .mockResolvedValueOnce({ createRef: { ref: { name: 'x' } } });
        vi.mocked(fetchAPI).mockResolvedValueOnce({ merge_base_commit: { sha: 'merge-base' } });

        await expect(createBranch('cms/contributor/repo/posts/hello')).resolves.toEqual({
          headOid: 'merge-base',
        });

        // Compared in the configured repository, with the fork’s branch as the head
        expect(fetchAPI).toHaveBeenCalledWith(
          '/repos/owner/repo/compare/main...contributor:main?per_page=1',
        );
        expect(fetchGraphQL).toHaveBeenCalledTimes(3);
        expect(fetchGraphQL).toHaveBeenLastCalledWith(expect.stringContaining('createRef'), {
          input: {
            repositoryId: 'R_fork',
            name: 'refs/heads/cms/contributor/repo/posts/hello',
            oid: 'merge-base',
          },
        });
      });

      test('compares the fork’s default branch when it has no copy of the branch', async () => {
        // The configured branch was created upstream after the fork was made, e.g. for a deploy
        // preview
        mockBase({ hasCopy: false, defaultBranch: 'trunk' });
        vi.mocked(fetchGraphQL)
          .mockRejectedValueOnce(refused)
          .mockResolvedValueOnce({ createRef: { ref: { name: 'x' } } });
        vi.mocked(fetchAPI).mockResolvedValueOnce({ merge_base_commit: { sha: 'merge-base' } });

        await expect(createBranch('cms/contributor/repo/posts/hello')).resolves.toEqual({
          headOid: 'merge-base',
        });
        expect(fetchAPI).toHaveBeenCalledWith(
          '/repos/owner/repo/compare/main...contributor:trunk?per_page=1',
        );
      });

      test('keeps a branch that turns out to exist when retried from the fork', async () => {
        mockBase();
        vi.mocked(fetchGraphQL)
          .mockRejectedValueOnce(refused)
          .mockRejectedValueOnce(
            new Error('Server responded with an error', {
              cause: { status: 200, message: 'A ref named "x" already exists in the repository.' },
            }),
          );
        vi.mocked(fetchAPI).mockResolvedValueOnce({ merge_base_commit: { sha: 'merge-base' } });

        await expect(createBranch('cms/contributor/repo/posts/hello')).resolves.toEqual({});
      });

      test('reports a refusal of the retry too', async () => {
        mockBase();
        vi.mocked(fetchGraphQL).mockRejectedValueOnce(refused).mockRejectedValueOnce(refused);
        vi.mocked(fetchAPI).mockResolvedValueOnce({ merge_base_commit: { sha: 'merge-base' } });

        const error = await createBranch('cms/contributor/repo/posts/hello').catch((ex) => ex);

        expect(error.message).toBe('Failed to create the branch.');
        expect(error.cause.message).toBe(refusal);
      });

      test('doesn’t retry when the fork has no branch to compare', async () => {
        mockBase({ hasCopy: false, defaultBranch: null });
        vi.mocked(fetchGraphQL).mockRejectedValueOnce(refused);

        await expect(createBranch('cms/contributor/repo/posts/hello')).rejects.toThrow(
          'Failed to create the branch.',
        );
        expect(fetchAPI).not.toHaveBeenCalled();
        expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      });

      test('doesn’t retry when the comparison fails', async () => {
        mockBase();
        vi.mocked(fetchGraphQL).mockRejectedValueOnce(refused);
        vi.mocked(fetchAPI).mockRejectedValueOnce(new Error('Not Found'));

        await expect(createBranch('cms/contributor/repo/posts/hello')).rejects.toThrow(
          'Failed to create the branch.',
        );
        expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      });

      test('doesn’t retry when the comparison reports no merge base', async () => {
        mockBase();
        vi.mocked(fetchGraphQL).mockRejectedValueOnce(refused);
        vi.mocked(fetchAPI).mockResolvedValueOnce({});

        await expect(createBranch('cms/contributor/repo/posts/hello')).rejects.toThrow(
          'Failed to create the branch.',
        );
        expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      });

      test('doesn’t retry when the fork’s branch meets it at the head upstream', async () => {
        mockBase();
        vi.mocked(fetchGraphQL).mockRejectedValueOnce(refused);
        vi.mocked(fetchAPI).mockResolvedValueOnce({ merge_base_commit: { sha: 'upstream-head' } });

        await expect(createBranch('cms/contributor/repo/posts/hello')).rejects.toThrow(
          'Failed to create the branch.',
        );
        expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      });

      test('doesn’t retry after a failure other than a refusal', async () => {
        mockBase();
        vi.mocked(fetchGraphQL).mockRejectedValueOnce(new Error('Failed to send the request'));

        await expect(createBranch('cms/contributor/repo/posts/hello')).rejects.toThrow(
          'Failed to create the branch.',
        );
        expect(fetchAPI).not.toHaveBeenCalled();
      });
    });

    describe('savePullRequest', () => {
      const args = /** @type {any} */ ({
        changes: [],
        options: { commitType: 'create' },
        branch: 'cms/contributor/repo/posts/hello',
        title: 'Create Post “hello”',
      });

      test('leaves a draft as a branch, with no pull request', async () => {
        vi.mocked(fetchGraphQL).mockResolvedValue({
          fork: { id: 'R_fork' },
          base: { ref: { target: { oid: 'abc' } } },
        });
        vi.mocked(commitChanges).mockResolvedValue({
          sha: 'def',
          date: new Date('2026-01-03T00:00:00Z'),
          files: {},
        });

        const { pullRequest } = await savePullRequest({ ...args, status: 'draft' });

        expect(pullRequest).toEqual({
          title: 'Create Post “hello”',
          branch: 'cms/contributor/repo/posts/hello',
          status: 'draft',
          createdDate: new Date('2026-01-03T00:00:00Z'),
          updatedDate: new Date('2026-01-03T00:00:00Z'),
          files: [],
          // A contributor never merges
          canMerge: false,
        });

        // Only the `createRef` mutation; no pull request was opened
        expect(fetchGraphQL).toHaveBeenLastCalledWith(
          expect.stringContaining('createRef'),
          expect.anything(),
        );
        expect(fetchAPI).not.toHaveBeenCalled();
      });

      test('opens the pull request right away for a removal', async () => {
        vi.mocked(fetchGraphQL).mockResolvedValue({
          fork: { id: 'R_fork' },
          base: { ref: { target: { oid: 'abc' } } },
        });
        vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });
        vi.mocked(fetchAPI).mockResolvedValueOnce({
          number: 5,
          node_id: 'PR_5',
          title: 'x',
          html_url: 'u',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        });

        const { pullRequest } = await savePullRequest({ ...args, status: 'pending_deletion' });

        expect(pullRequest).toEqual(
          expect.objectContaining({ number: 5, status: 'pending_deletion' }),
        );
      });
    });

    describe('updateStatus', () => {
      test('takes the fork path rather than updating labels', async () => {
        vi.mocked(fetchGraphQL).mockResolvedValue({ node: { state: 'OPEN', isDraft: false } });

        await updateStatus(
          /** @type {any} */ ({ nodeId: 'PR_1', number: 1, branch: 'b', title: 'x' }),
          'draft',
        );

        // The labels endpoint is never touched
        expect(fetchAPI).not.toHaveBeenCalled();
      });
    });

    describe('publish', () => {
      test('refuses to merge', async () => {
        await expect(
          publish(/** @type {any} */ ({ number: 1, branch: 'b', title: 'x' })),
        ).rejects.toThrow('Cannot publish as an Open Authoring contributor');
      });
    });

    describe('discard', () => {
      test('deletes a branch-only draft without closing anything', async () => {
        await discard(/** @type {any} */ ({ branch: 'cms/contributor/repo/posts/hello' }));

        expect(fetchAPI).toHaveBeenCalledTimes(1);
        expect(fetchAPI).toHaveBeenCalledWith(
          '/repos/contributor/repo/git/refs/heads/cms/contributor/repo/posts/hello',
          expect.objectContaining({ method: 'DELETE' }),
        );
      });

      test('closes the pull request when there is one', async () => {
        await discard(
          /** @type {any} */ ({ number: 1, branch: 'cms/contributor/repo/posts/hello' }),
        );

        expect(fetchAPI).toHaveBeenNthCalledWith(1, '/repos/owner/repo/pulls/1', {
          method: 'PATCH',
          body: { state: 'closed' },
        });
      });
    });
  });

  describe('pull requests from forks', () => {
    /**
     * Create a raw node of a pull request a contributor opened from their fork.
     * @param {object} [overrides] Properties to override.
     * @returns {any} Node.
     */
    const createForkNode = (overrides = {}) =>
      createNode({
        id: 'PR_7',
        number: 7,
        url: 'https://github.com/owner/repo/pull/7',
        isDraft: false,
        isCrossRepository: true,
        maintainerCanModify: true,
        // Open Authoring inserts the fork’s path after the prefix
        headRefName: 'cms/alice/website/posts/hello',
        headRepository: { name: 'website', owner: { login: 'alice' } },
        labels: { nodes: [] },
        body: '<!-- sveltia-cms:deletion-group=group-1 -->',
        ...overrides,
      });

    /** A pull request from a fork, as parsed for a maintainer. */
    const forkPullRequest = createMockForkPullRequest({ pullRequest: { headSHA: 'abc123' } });

    describe('parseForkPullRequest', () => {
      test('qualifies the branch with the fork and leaves the description out', () => {
        expect(parseForkPullRequest(createForkNode())).toMatchObject({
          number: 7,
          branch: 'alice/website:cms/alice/website/posts/hello',
          headSHA: 'abc123',
          status: 'pending_review',
          description: '',
          fork: { owner: 'alice', repo: 'website', editable: true },
        });
      });

      test('tells whether maintainers can push to the branch', () => {
        expect(
          parseForkPullRequest(createForkNode({ maintainerCanModify: false }))?.fork?.editable,
        ).toBe(false);
      });

      test('reads the stage from the draft state and the label names', () => {
        /**
         * Get the status of a pull request from a fork with the given properties.
         * @param {object} overrides Properties to override.
         * @returns {string | undefined} Status.
         */
        const status = (overrides) => parseForkPullRequest(createForkNode(overrides))?.status;

        // The rule itself is tested with `toForkPullRequest`; this covers what GraphQL returns
        expect(status({ isDraft: true })).toBe('draft');
        expect(status({ labels: { nodes: [{ name: 'sveltia-cms/pending_publish' }] } })).toBe(
          'pending_publish',
        );
      });

      test.each([
        ['from the configured repository', { isCrossRepository: false }],
        ['to another branch', { baseRefName: 'develop' }],
        ['from a deleted fork', { headRepository: null }],
        ['from a fork without an owner', { headRepository: { name: 'website', owner: null } }],
        ['from a fork without a name', { headRepository: { name: '', owner: { login: 'alice' } } }],
        ['from a branch the CMS didn’t name', { headRefName: 'fix-typo' }],
      ])('ignores a pull request %s', (_label, overrides) => {
        expect(parseForkPullRequest(createForkNode(overrides))).toBeUndefined();
      });
    });

    describe('fetchPullRequests', () => {
      test('lists the pull requests from forks along with the labelled ones', async () => {
        mockStores({ backend: { name: 'github', open_authoring: true } });
        vi.mocked(fetchGraphQL)
          .mockResolvedValueOnce({
            repository: {
              pullRequests: { nodes: [createNode()] },
              forkPullRequests: {
                // The configured repository’s own pull request is the labelled list’s to take
                nodes: [createForkNode(), createNode({ isCrossRepository: false })],
              },
            },
          })
          .mockResolvedValueOnce({ repository: {} });

        const result = await fetchPullRequests();
        const [query] = vi.mocked(fetchGraphQL).mock.calls[0];

        expect(query).toContain('forkPullRequests: pullRequests(');
        expect(query).toContain('baseRefName: "main"');
        expect(query).toContain('maintainerCanModify');
        expect(result.map(({ branch }) => branch)).toEqual([
          'cms/posts/hello',
          'alice/website:cms/alice/website/posts/hello',
        ]);
      });

      test('leaves the pull requests from forks out without Open Authoring', async () => {
        await fetchPullRequests();

        const [query] = vi.mocked(fetchGraphQL).mock.calls[0];

        expect(query).not.toContain('forkPullRequests');
      });
    });

    describe('savePullRequest', () => {
      const args = /** @type {any} */ ({
        changes: [],
        options: { commitType: 'update' },
        branch: 'alice/website:cms/alice/website/posts/hello',
        title: 'Update Post “hello”',
      });

      test('commits onto the contributor’s branch at the head on record', async () => {
        vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

        await savePullRequest({ ...args, pullRequest: forkPullRequest });

        expect(commitChanges).toHaveBeenCalledWith(
          [],
          expect.objectContaining({
            branch: 'alice/website:cms/alice/website/posts/hello',
            headOid: 'abc123',
          }),
        );
      });

      test('refuses to save when the contributor doesn’t let maintainers push', async () => {
        await expect(
          savePullRequest({
            ...args,
            pullRequest: { ...forkPullRequest, fork: { ...forkPullRequest.fork, editable: false } },
          }),
        ).rejects.toThrow('Failed to save the changes.');

        expect(commitChanges).not.toHaveBeenCalled();
      });

      test('names the branch in the fork when it has gone', async () => {
        vi.mocked(commitChanges).mockRejectedValue(new Error('Could not resolve to a Ref'));
        vi.mocked(fetchGraphQL).mockResolvedValueOnce({ repository: { branchHead: null } });

        await expect(savePullRequest({ ...args, pullRequest: forkPullRequest })).rejects.toThrow(
          expect.objectContaining({
            cause: expect.objectContaining({ message: expect.stringContaining('website') }),
          }),
        );

        // The head is looked up in the fork, by the branch’s own name there
        expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('branchHead'), {
          owner: 'alice',
          repo: 'website',
          branch: 'refs/heads/cms/alice/website/posts/hello',
        });
      });
    });

    test('closes a pull request from a fork without deleting the contributor’s branch', async () => {
      await discard(forkPullRequest);

      expect(fetchAPI).toHaveBeenCalledTimes(1);
      expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls/7', {
        method: 'PATCH',
        body: { state: 'closed' },
      });
    });
  });

  test('the repository info is used as the base branch', () => {
    expect(repository.branch).toBe('main');
  });

  describe('change sets', () => {
    test('opens a pull request for the branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ number: 1, iid: 1, labels: [], head: {} });

      await githubWorkflow.openRequest({ branch: 'cms/=changes/a', title: 'A' }).catch(() => {});

      expect(fetchAPI).toHaveBeenCalledWith(
        expect.stringMatching(/pulls$|merge_requests$/),
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
