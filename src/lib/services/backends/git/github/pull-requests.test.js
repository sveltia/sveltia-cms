import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchBlobText } from '$lib/services/backends/git/github/blobs';
import {
  createPullRequest,
  deleteBranch,
  fetchBranchHead,
  fetchPullRequestFileList,
  fetchPullRequestFiles,
  parseAuthor,
  parseFileNodes,
  updateDraftState,
  updateLabels,
} from '$lib/services/backends/git/github/pull-requests';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { cmsConfig } from '$lib/services/config';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

vi.mock('$lib/services/backends/git/github/commits');
vi.mock('$lib/services/backends/git/github/blobs');
vi.mock('$lib/services/backends/git/github/repository', () => ({
  repository: { owner: 'owner', repo: 'repo', branch: 'main' },
}));
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));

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

describe('GitHub pull request helpers', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Forget what the tests before have read
    dataGeneration.current += 1;
    mockStores();
    vi.mocked(fetchAPI).mockResolvedValue({});
    vi.mocked(fetchGraphQL).mockResolvedValue({});
  });

  describe('parseFileNodes', () => {
    test('converts the GraphQL file nodes to workflow files', () => {
      expect(
        parseFileNodes([
          { path: 'a.md', changeType: 'ADDED' },
          { path: 'b.md', changeType: 'MODIFIED' },
          { path: 'c.md', changeType: 'DELETED' },
          { path: 'd.md', changeType: 'RENAMED' },
        ]),
      ).toEqual([
        { path: 'a.md', sha: '', size: 0, deleted: false, renamed: false },
        { path: 'b.md', sha: '', size: 0, deleted: false, renamed: false },
        { path: 'c.md', sha: '', size: 0, deleted: true, renamed: false },
        { path: 'd.md', sha: '', size: 0, deleted: false, renamed: true },
      ]);
    });
  });

  describe('fetchPullRequestFileList', () => {
    test('maps the REST response, keeping the path a rename came from', async () => {
      vi.mocked(fetchAPI).mockResolvedValue([
        { filename: 'content/posts/hello.md', status: 'modified' },
        { filename: 'content/posts/old.md', status: 'removed' },
        {
          filename: 'content/posts/renamed.md',
          status: 'renamed',
          previous_filename: 'content/posts/before.md',
        },
      ]);

      const pullRequest = /** @type {any} */ ({ number: 1, files: [] });

      await fetchPullRequestFileList(pullRequest);

      expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls/1/files?per_page=100');

      expect(pullRequest.files).toEqual([
        {
          path: 'content/posts/hello.md',
          sha: '',
          size: 0,
          deleted: false,
          previousPath: undefined,
        },
        { path: 'content/posts/old.md', sha: '', size: 0, deleted: true, previousPath: undefined },
        {
          path: 'content/posts/renamed.md',
          sha: '',
          size: 0,
          deleted: false,
          previousPath: 'content/posts/before.md',
        },
      ]);
    });
  });

  describe('fetchPullRequestFiles', () => {
    test('does nothing when there is no file to fetch', async () => {
      await fetchPullRequestFiles([]);
      expect(fetchGraphQL).not.toHaveBeenCalled();
    });

    test('populates the file content', async () => {
      const pullRequest = /** @type {any} */ ({
        branch: 'cms/posts/hello',
        files: [
          { path: 'content/posts/hello.md', sha: '', size: 0, deleted: false },
          { path: 'static/img.png', sha: '', size: 0, deleted: false },
          { path: 'content/posts/old.md', sha: '', size: 0, deleted: true },
        ],
      });

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          file_0: { oid: 'sha1', byteSize: 7, isBinary: false, text: '# Hello' },
          file_1: { oid: 'sha2', byteSize: 99, isBinary: true, text: null },
        },
      });

      await fetchPullRequestFiles([pullRequest]);

      expect(pullRequest.files[0]).toEqual({
        path: 'content/posts/hello.md',
        sha: 'sha1',
        size: 7,
        text: '# Hello',
        deleted: false,
      });

      expect(pullRequest.files[1].text).toBeUndefined();
      // Deleted files are skipped
      expect(pullRequest.files[2].sha).toBe('');
    });

    test('reads the files at the head commit, or at the branch without one', async () => {
      const pullRequests = /** @type {any[]} */ ([
        {
          branch: 'cms/posts/hello',
          headSHA: 'abc123',
          files: [{ path: 'content/posts/hello.md', sha: '', size: 0, deleted: false }],
        },
        {
          branch: 'cms/posts/draft',
          files: [{ path: 'content/posts/draft.md', sha: '', size: 0, deleted: false }],
        },
      ]);

      vi.mocked(fetchGraphQL).mockResolvedValue({ repository: {} });

      await fetchPullRequestFiles(pullRequests);

      // The content shown is that of the commit a publish is pinned to, even if the branch has
      // moved on since the pull request was listed
      const [[query]] = vi.mocked(fetchGraphQL).mock.calls;

      expect(query).toContain('"abc123:content/posts/hello.md"');
      expect(query).toContain('"cms/posts/draft:content/posts/draft.md"');
    });

    test('normalizes a null text for an empty text file', async () => {
      const pullRequest = /** @type {any} */ ({
        branch: 'cms/posts/hello',
        files: [{ path: 'content/posts/hello.md', sha: '', size: 0, deleted: false }],
      });

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: { file_0: { oid: 'sha1', byteSize: 0, isBinary: false, text: null } },
      });

      await fetchPullRequestFiles([pullRequest]);

      expect(pullRequest.files[0].text).toBeUndefined();
    });

    test('re-fetches a truncated blob with the REST API', async () => {
      const pullRequest = /** @type {any} */ ({
        branch: 'cms/posts/hello',
        files: [
          { path: 'content/posts/large.md', sha: '', size: 0, deleted: false },
          { path: 'content/posts/small.md', sha: '', size: 0, deleted: false },
          { path: 'static/large.png', sha: '', size: 0, deleted: false },
        ],
      });

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          file_0: {
            oid: 'sha1',
            byteSize: 543840,
            isBinary: false,
            isTruncated: true,
            text: 'Cut short at 512 KB',
          },
          file_1: {
            oid: 'sha2',
            byteSize: 7,
            isBinary: false,
            isTruncated: false,
            text: '# Hello',
          },
          // A binary file has no text to complete
          file_2: {
            oid: 'sha3',
            byteSize: 999999,
            isBinary: true,
            isTruncated: true,
            text: null,
          },
        },
      });

      vi.mocked(fetchBlobText).mockResolvedValue('Complete content of large.md');

      await fetchPullRequestFiles([pullRequest]);

      expect(fetchBlobText).toHaveBeenCalledOnce();
      expect(fetchBlobText).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo', sha: 'sha1' });
      expect(pullRequest.files[0].text).toBe('Complete content of large.md');
      expect(pullRequest.files[1].text).toBe('# Hello');
      expect(pullRequest.files[2].text).toBeUndefined();
    });

    test('marks a file as deleted when the blob is missing', async () => {
      const pullRequest = /** @type {any} */ ({
        branch: 'cms/posts/hello',
        files: [{ path: 'content/posts/hello.md', sha: '', size: 0, deleted: false }],
      });

      vi.mocked(fetchGraphQL).mockResolvedValue({ repository: {} });
      await fetchPullRequestFiles([pullRequest]);

      expect(pullRequest.files[0].deleted).toBe(true);
    });

    test('splits a long file list into several queries', async () => {
      const pullRequests = /** @type {any[]} */ (
        Array.from({ length: 3 }, (_, p) => ({
          branch: `cms/posts/p${p}`,
          files: Array.from({ length: 50 }, (__, f) => ({
            path: `content/posts/p${p}/f${f}.md`,
            sha: '',
            size: 0,
            deleted: false,
          })),
        }))
      );

      vi.mocked(fetchGraphQL).mockImplementation(async (query) => ({
        repository: Object.fromEntries(
          [.../** @type {string} */ (query).matchAll(/file_(\d+):/g)].map(([, i]) => [
            `file_${i}`,
            { oid: `sha${i}`, byteSize: 1, isBinary: false, text: `text ${i}` },
          ]),
        ),
      }));

      await fetchPullRequestFiles(pullRequests);

      // 150 files / 100 per query = 2 requests
      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      expect(pullRequests[2].files[49]).toEqual(
        expect.objectContaining({ sha: 'sha149', text: 'text 149', deleted: false }),
      );
    });
  });

  describe('fetchBranchHead', () => {
    test('reads the commit the branch points at', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: { branchHead: { target: { oid: 'abc123' } } },
      });

      await expect(fetchBranchHead('cms/posts/hello')).resolves.toBe('abc123');

      // The ref is asked for by its qualified name, so a tag of the same name isn’t picked up
      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('branchHead: ref('), {
        owner: 'owner',
        repo: 'repo',
        branch: 'refs/heads/cms/posts/hello',
      });
    });

    test('reads the branch of a pull request from a fork in that fork', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: { branchHead: { target: { oid: 'abc123' } } },
      });

      await expect(fetchBranchHead('alice/website:cms/posts/hello')).resolves.toBe('abc123');

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('branchHead: ref('), {
        owner: 'alice',
        repo: 'website',
        branch: 'refs/heads/cms/posts/hello',
      });
    });

    test('answers undefined for a branch that is gone', async () => {
      // A pull request merged or closed outside the CMS leaves no branch behind
      vi.mocked(fetchGraphQL).mockResolvedValue({ repository: { branchHead: null } });

      await expect(fetchBranchHead('cms/posts/hello')).resolves.toBeUndefined();
    });
  });

  describe('deleteBranch', () => {
    test('refuses to delete a branch in a contributor’s fork', async () => {
      await expect(deleteBranch('alice/website:cms/posts/hello')).rejects.toThrow(
        'A branch in a contributor’s fork cannot be deleted.',
      );

      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('deletes the reference', async () => {
      await deleteBranch('cms/posts/hello');

      expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/git/refs/heads/cms/posts/hello', {
        method: 'DELETE',
        // Not `raw`, which would hand an error response back instead of throwing it
        responseType: 'text',
      });
    });

    test('ignores a failure, but logs it', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      vi.mocked(fetchAPI).mockRejectedValue(new Error('Error', { cause: { status: 500 } }));
      await expect(deleteBranch('cms/posts/hello')).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    });

    test.each([404, 422])(
      'ignores a branch that is already gone (%i) without logging it',
      async (status) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        vi.mocked(fetchAPI).mockRejectedValue(new Error('Error', { cause: { status } }));
        await expect(deleteBranch('cms/posts/hello')).resolves.toBeUndefined();
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
      },
    );

    test('encodes a branch name that would otherwise be cut short', async () => {
      await deleteBranch('cms/posts/c#-tips');

      // Left as is, `#` would start a fragment, and the request would delete `cms/posts/c` instead
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/owner/repo/git/refs/heads/cms/posts/c%23-tips',
        {
          method: 'DELETE',
          responseType: 'text',
        },
      );
    });
  });

  describe('updateLabels', () => {
    test('replaces the CMS label while preserving the others', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce({
        labels: [{ name: 'bug' }, { name: 'sveltia-cms/draft' }],
      });

      await updateLabels(/** @type {any} */ ({ number: 1 }), 'pending_review');

      // The labels are read from the pulls endpoint, which only needs pull request access
      expect(fetchAPI).toHaveBeenNthCalledWith(1, '/repos/owner/repo/pulls/1');
      expect(fetchAPI).toHaveBeenLastCalledWith('/repos/owner/repo/issues/1', {
        method: 'PATCH',
        body: { labels: ['bug', 'sveltia-cms/pending_review'] },
      });
    });

    test('strips a Netlify/Decap CMS label and applies the configured one', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce({
        labels: [{ name: 'decap-cms/draft' }, { name: 'enhancement' }],
      });

      await updateLabels(/** @type {any} */ ({ number: 3 }), 'pending_review');

      expect(fetchAPI).toHaveBeenLastCalledWith('/repos/owner/repo/issues/3', {
        method: 'PATCH',
        body: { labels: ['enhancement', 'sveltia-cms/pending_review'] },
      });
    });

    test('handles a pull request without labels', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce({});

      await updateLabels(/** @type {any} */ ({ number: 2 }), 'draft');

      expect(fetchAPI).toHaveBeenLastCalledWith('/repos/owner/repo/issues/2', {
        method: 'PATCH',
        body: { labels: ['sveltia-cms/draft'] },
      });
    });
  });

  describe('updateDraftState', () => {
    test('converts a pull request to a draft', async () => {
      await updateDraftState(/** @type {any} */ ({ nodeId: 'PR_1' }), true);

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('convertPullRequestToDraft'),
        { input: { pullRequestId: 'PR_1' } },
      );
    });

    test('marks a pull request ready for review', async () => {
      await updateDraftState(/** @type {any} */ ({ nodeId: 'PR_1' }), false);

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('markPullRequestReadyForReview'),
        { input: { pullRequestId: 'PR_1' } },
      );
    });
  });

  describe('parseAuthor', () => {
    test('should parse a user from the REST API, which has no name or email address', () => {
      expect(parseAuthor({ login: 'octocat', id: 1 })).toEqual({
        name: 'octocat',
        email: '',
        id: 1,
        login: 'octocat',
      });
    });

    test('should parse a user from the GraphQL API', () => {
      expect(
        parseAuthor({ login: 'octocat', name: 'Mona', email: 'mona@example.com', databaseId: 2 }),
      ).toEqual({ name: 'Mona', email: 'mona@example.com', id: 2, login: 'octocat' });
      expect(parseAuthor({ login: 'octocat', name: null, email: null, databaseId: 2 })).toEqual({
        name: 'octocat',
        email: '',
        id: 2,
        login: 'octocat',
      });
    });

    test('should fall back to the login for an empty display name', () => {
      expect(parseAuthor({ login: 'octocat', name: '', databaseId: 2 })).toEqual({
        name: 'octocat',
        email: '',
        id: 2,
        login: 'octocat',
      });
    });

    test('should return undefined for an unknown user', () => {
      expect(parseAuthor(undefined)).toBeUndefined();
      expect(parseAuthor({ id: 3 })).toBeUndefined();
    });
  });

  describe('createPullRequest', () => {
    test('opens the pull request with the given description', async () => {
      const description = 'Automatically generated\n\n<!-- sveltia-cms:deletion-group=group-1 -->';

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ number: 5, created_at: '2026-01-01T00:00:00Z' })
        .mockResolvedValueOnce({});

      const result = await createPullRequest({
        branch: 'cms/posts/hello',
        title: 'Delete Post “hello”',
        status: 'pending_deletion',
        description,
      });

      expect(fetchAPI).toHaveBeenNthCalledWith(1, '/repos/owner/repo/pulls', {
        method: 'POST',
        body: expect.objectContaining({ body: description }),
      });
      // Only a pull request from a fork has anyone else to let push to its branch
      expect(vi.mocked(fetchAPI).mock.calls[0][1]?.body).not.toHaveProperty(
        'maintainer_can_modify',
      );
      expect(result.description).toBe(description);
    });

    test('creates a draft pull request and applies the draft label', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          number: 5,
          node_id: 'PR_5',
          title: 'Create Post “hello”',
          html_url: 'https://github.com/owner/repo/pull/5',
          head: { sha: 'abc123' },
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        })
        .mockResolvedValueOnce({});

      const result = await createPullRequest({
        branch: 'cms/posts/hello',
        title: 'Create Post “hello”',
        status: 'draft',
        description: 'Description',
      });

      expect(fetchAPI).toHaveBeenNthCalledWith(1, '/repos/owner/repo/pulls', {
        method: 'POST',
        body: expect.objectContaining({
          head: 'cms/posts/hello',
          base: 'main',
          draft: true,
        }),
      });

      // A new pull request has no label to preserve, so it’s added without reading the list first
      expect(fetchAPI).toHaveBeenNthCalledWith(2, '/repos/owner/repo/issues/5/labels', {
        method: 'POST',
        body: { labels: ['sveltia-cms/draft'] },
      });

      expect(fetchAPI).toHaveBeenCalledTimes(2);

      expect(result).toEqual(
        expect.objectContaining({
          number: 5,
          nodeId: 'PR_5',
          headSHA: 'abc123',
          status: 'draft',
          files: [],
        }),
      );
    });

    test('records the user who opened the pull request as its author', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ number: 5, user: { login: 'alice', id: 7 } })
        .mockResolvedValueOnce({});

      const result = await createPullRequest({
        branch: 'cms/posts/hello',
        title: 'Create Post “hello”',
        status: 'draft',
        description: 'Description',
      });

      // The same author a listed pull request has, so a later save recognizes it as the user’s own
      expect(result.author).toEqual({ name: 'alice', email: '', id: 7, login: 'alice' });
    });
  });

  describe('Open Authoring', () => {
    /** The fork every test in this block writes to. */
    const fork = { owner: 'contributor', repo: 'repo' };

    beforeEach(() => {
      mockStores({ fork });
    });

    describe('deleteBranch', () => {
      test('deletes the branch from the fork', async () => {
        await deleteBranch('cms/contributor/repo/posts/hello');

        expect(fetchAPI).toHaveBeenCalledWith(
          '/repos/contributor/repo/git/refs/heads/cms/contributor/repo/posts/hello',
          expect.objectContaining({ method: 'DELETE' }),
        );
      });
    });

    describe('createPullRequest', () => {
      test('opens a cross-repository pull request without labelling it', async () => {
        vi.mocked(fetchAPI).mockResolvedValue({
          number: 5,
          node_id: 'PR_5',
          title: 'Create Post “hello”',
          html_url: 'https://github.com/owner/repo/pull/5',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        });

        await createPullRequest({
          branch: 'cms/contributor/repo/posts/hello',
          title: 'Create Post “hello”',
          status: 'pending_review',
          description: 'Description',
        });

        expect(fetchAPI).toHaveBeenCalledWith('/repos/owner/repo/pulls', {
          method: 'POST',
          body: expect.objectContaining({
            head: 'contributor:cms/contributor/repo/posts/hello',
            base: 'main',
            draft: false,
            // The maintainers can edit the entry while reviewing it
            maintainer_can_modify: true,
          }),
        });

        // Labelling needs write access to the configured repository, which a contributor lacks
        expect(fetchAPI).toHaveBeenCalledTimes(1);
      });

      test('opens it without maintainer edits when GitHub refuses them for the fork', async () => {
        // A fork owned by an organization can’t let the maintainers push to it
        vi.mocked(fetchAPI)
          .mockRejectedValueOnce(
            new Error('Validation Failed', {
              cause: { status: 422, message: 'Fork collab can’t be granted' },
            }),
          )
          .mockResolvedValueOnce({ number: 5, created_at: '2026-01-01T00:00:00Z' });

        const result = await createPullRequest({
          branch: 'cms/contributor/repo/posts/hello',
          title: 'Create Post “hello”',
          status: 'pending_review',
          description: 'Description',
        });

        expect(result.number).toBe(5);
        expect(fetchAPI).toHaveBeenCalledTimes(2);
        expect(vi.mocked(fetchAPI).mock.calls[1][1]?.body).not.toHaveProperty(
          'maintainer_can_modify',
        );
      });

      test('passes any other failure on', async () => {
        const error = new Error('Server error', { cause: { status: 500 } });

        vi.mocked(fetchAPI).mockRejectedValueOnce(error);

        await expect(
          createPullRequest({
            branch: 'cms/contributor/repo/posts/hello',
            title: 'Create Post “hello”',
            status: 'pending_review',
            description: 'Description',
          }),
        ).rejects.toBe(error);
        expect(fetchAPI).toHaveBeenCalledTimes(1);
      });
    });
  });
});
