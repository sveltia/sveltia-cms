import { getPathInfo } from '@sveltia/utils/file';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { changeSet } from '$lib/services/backends/branch-selection';
import {
  _resetDirLookup,
  fetchBlob,
  fetchDirSHA,
  fetchFileContents,
  fetchFileList,
  fetchFilePaths,
  fetchFiles,
  fetchFilesAtCommit,
  fetchFileText,
  fetchTreeListing,
  getNextPageParams,
  parseFileContents,
  SELF_HOSTED_TREE_CONCURRENCY,
  TREE_CONCURRENCY,
} from '$lib/services/backends/git/gitlab/files';
import {
  getWorkflowRepository,
  initOpenAuthoring,
  isOpenAuthoringConfigured,
} from '$lib/services/backends/git/gitlab/fork';
import {
  checkBranchAccess,
  checkRepositoryAccess,
  fetchDefaultBranchName,
  fetchLastCommit,
  getProjectId,
  repository,
} from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import { getManagedPaths } from '$lib/services/backends/git/shared/managed-paths';
import { startSimulatedProgress } from '$lib/services/backends/git/shared/progress';
import { listTrees } from '$lib/services/backends/git/shared/tree-cache';
import { forkedRepository, openAuthoringInitialized } from '$lib/services/workflow/open-authoring';

// The function returned by `startSimulatedProgress()`, so the tests can verify it’s called
const stopProgress = vi.hoisted(() => vi.fn());

// Mock dependencies
vi.mock('@sveltia/utils/file');
vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn(() => false) }));

const mockGetRootDir = vi.hoisted(() => vi.fn(() => ''));

vi.mock('$lib/services/backends/root-dir', () => ({
  getRootDir: mockGetRootDir,
  toRepoPath: vi.fn((path) => (mockGetRootDir() ? `${mockGetRootDir()}/${path}` : path)),
}));
vi.mock('$lib/services/backends/git/shared/managed-paths', () => ({
  getManagedPaths: vi.fn(() => undefined),
}));
vi.mock('$lib/services/backends/git/gitlab/commits');
vi.mock('$lib/services/backends/git/gitlab/fork');
vi.mock('$lib/services/backends/git/gitlab/repository');
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/backends/git/shared/fetch');
vi.mock('$lib/services/backends/git/shared/tree-cache');
vi.mock('$lib/services/backends/git/shared/progress', () => ({
  startSimulatedProgress: vi.fn(() => stopProgress),
}));
vi.mock('$lib/services/workflow/open-authoring', () => ({
  forkedRepository: { current: undefined },
  openAuthoringInitialized: { current: false },
}));

describe('GitLab files service', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Set default repository state
    vi.mocked(repository).repo = 'test-repo';
    vi.mocked(repository).branch = 'main';
    vi.mocked(repository).owner = 'test-owner';
    vi.mocked(getProjectId).mockImplementation(({ owner, repo } = repository) =>
      encodeURIComponent(`${owner}/${repo}`),
    );
    vi.mocked(getWorkflowRepository).mockReturnValue({ owner: 'test-owner', repo: 'test-repo' });
    forkedRepository.current = undefined;
    openAuthoringInitialized.current = false;
  });

  describe('fetchDirSHA', () => {
    /**
     * Make a page of the subdirectory listing.
     * @param {{ name: string, sha: string }[]} nodes Subdirectories.
     * @param {boolean} [hasNextPage] Whether there are more pages.
     * @returns {any} Response.
     */
    const makePage = (nodes, hasNextPage = false) => ({
      project: {
        repository: { tree: { trees: { nodes, pageInfo: { endCursor: 'next', hasNextPage } } } },
      },
    });

    beforeEach(() => {
      _resetDirLookup();
      vi.mocked(getPathInfo).mockImplementation((path) => {
        const index = path.lastIndexOf('/');

        return {
          dirname: index > -1 ? path.slice(0, index) : undefined,
          basename: path.slice(index + 1),
          filename: path.slice(index + 1),
        };
      });
    });

    test('finds the directory among the subdirectories of its parent', async () => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(makePage([{ name: 'other', sha: 'x' }], true))
        .mockResolvedValueOnce(makePage([{ name: 'site', sha: 'tree-sha' }], true));

      await expect(fetchDirSHA('abc', 'apps/site')).resolves.toBe('tree-sha');
      expect(fetchGraphQL).toHaveBeenNthCalledWith(1, expect.stringContaining('trees(after:'), {
        ref: 'abc',
        path: 'apps',
        cursor: '',
      });
      expect(fetchGraphQL).toHaveBeenNthCalledWith(2, expect.any(String), {
        ref: 'abc',
        path: 'apps',
        cursor: 'next',
      });
    });

    test('lists the repository root for a top-level directory', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce(makePage([{ name: 'site', sha: 'tree-sha' }]));

      await expect(fetchDirSHA('abc', 'site')).resolves.toBe('tree-sha');
      expect(fetchGraphQL).toHaveBeenCalledWith(expect.any(String), {
        ref: 'abc',
        path: '',
        cursor: '',
      });
    });

    test('returns `undefined` for a directory that doesn’t exist', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce(makePage([{ name: 'other', sha: 'x' }]));

      await expect(fetchDirSHA('abc', 'apps/site')).resolves.toBeUndefined();
    });

    test('returns `undefined` when there is no tree', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({ project: null });

      await expect(fetchDirSHA('abc', 'apps/site')).resolves.toBeUndefined();
    });

    test('reuses a lookup at a commit, but looks a branch up every time', async () => {
      const commit = 'a'.repeat(40);
      const page = makePage([{ name: 'site', sha: 'tree-sha' }]);

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(page)
        .mockResolvedValueOnce(page)
        .mockResolvedValueOnce(page);

      await fetchDirSHA(commit, 'apps/site');
      await expect(fetchDirSHA(commit, 'apps/site')).resolves.toBe('tree-sha');
      expect(fetchGraphQL).toHaveBeenCalledOnce();

      await fetchDirSHA('main', 'apps/site');
      await fetchDirSHA('main', 'apps/site');
      expect(fetchGraphQL).toHaveBeenCalledTimes(3);
    });
  });

  describe('getNextPageParams', () => {
    test('takes the token from the next link', () => {
      expect(
        getNextPageParams(
          '<https://gitlab.com/api/v4/projects/1/repository/tree?page_token=abc&per_page=100>; ' +
            'rel="next", <https://gitlab.com/api/v4/projects/1/repository/tree>; rel="first"',
        ),
      ).toEqual({ page_token: 'abc' });
    });

    test('takes the page number from an offset-paginated next link', () => {
      expect(
        getNextPageParams('<https://gitlab.example.com/api/v4/a?page=2&per_page=100>; rel="next"'),
      ).toEqual({ page: '2' });
    });

    test('returns undefined without a next link or its parameters', () => {
      expect(getNextPageParams(null)).toBeUndefined();
      expect(getNextPageParams('<https://gitlab.com/a?page_token=x>; rel="first"')).toBeUndefined();
      expect(getNextPageParams('<https://gitlab.com/a?per_page=100>; rel="next"')).toBeUndefined();
      expect(getNextPageParams('</a?page_token=x>; rel="next"')).toBeUndefined();
    });
  });

  describe('fetchTreeListing', () => {
    /**
     * Make a raw response holding a page of a tree listing.
     * @param {any[]} entries Tree entries.
     * @param {string} [next] Token of the next page.
     * @returns {Response} Response.
     */
    const makePage = (entries, next) =>
      new Response(JSON.stringify(entries), {
        headers: next
          ? { Link: `<https://gitlab.com/api/v4/x?page_token=${next}&per_page=100>; rel="next"` }
          : {},
      });

    test('lists the subtrees and files of a directory, a page at a time', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce(
          makePage(
            [
              { type: 'tree', name: 'album', id: 'tree1' },
              { type: 'blob', name: 'index.md', id: 'blob1' },
            ],
            'next1',
          ),
        )
        .mockResolvedValueOnce(
          makePage([
            { type: 'blob', name: 'photo.jpg', id: 'blob2' },
            { type: 'commit', name: 'theme', id: 'commit1' },
          ]),
        );

      await expect(fetchTreeListing('content/gallery', 'commit-sha')).resolves.toEqual({
        trees: [['album', 'tree1']],
        blobs: [
          ['index.md', 'blob1'],
          ['photo.jpg', 'blob2'],
        ],
      });
      expect(fetchAPI).toHaveBeenNthCalledWith(
        1,
        '/projects/test-owner%2Ftest-repo/repository/tree' +
          '?path=content%2Fgallery&ref=commit-sha&per_page=100&pagination=keyset',
        { responseType: 'raw' },
      );
      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/projects/test-owner%2Ftest-repo/repository/tree' +
          '?path=content%2Fgallery&ref=commit-sha&per_page=100&pagination=keyset&page_token=next1',
        { responseType: 'raw' },
      );
    });

    test('lists the repository root without a path', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce(makePage([]));

      await expect(fetchTreeListing('', 'main')).resolves.toEqual({ trees: [], blobs: [] });
      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/tree' +
          '?ref=main&per_page=100&pagination=keyset',
        { responseType: 'raw' },
      );
    });

    test('returns an empty listing for a directory that doesn’t exist', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce(new Response('', { status: 404 }));

      await expect(fetchTreeListing('missing', 'main')).resolves.toEqual({ trees: [], blobs: [] });
    });

    test('throws when a later page goes missing', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce(makePage([{ type: 'blob', name: 'a.jpg', id: 'blob1' }], 'next1'))
        .mockResolvedValueOnce(new Response('Gone', { status: 404 }));

      await expect(fetchTreeListing('content', 'main')).rejects.toThrow(
        'Failed to list the files: Gone',
      );
    });

    test('throws when a request fails', async () => {
      vi.mocked(fetchAPI).mockResolvedValueOnce(new Response('Oops', { status: 500 }));

      await expect(fetchTreeListing('content', 'main')).rejects.toThrow(
        'Failed to list the files: Oops',
      );
    });
  });

  describe('fetchFilePaths', () => {
    test('lists the whole tree, not only the folders the CMS manages', async () => {
      vi.mocked(listTrees).mockResolvedValueOnce([{ type: 'blob', path: 'src/a.js', sha: '1' }]);

      expect(await fetchFilePaths('commit-sha')).toEqual(['src/a.js']);
      expect(listTrees).toHaveBeenCalledWith(expect.objectContaining({ roots: [{ path: '' }] }));
    });
  });

  describe('fetchFileList', () => {
    beforeEach(() => {
      vi.mocked(getPathInfo).mockImplementation((path) => ({
        dirname: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : undefined,
        basename: /** @type {string} */ (path.split('/').pop()),
        filename: '',
      }));
      vi.mocked(listTrees).mockImplementation(async ({ roots }) =>
        roots.map(({ path }) => ({ type: 'blob', path: `${path || 'root'}/a.md`, sha: path })),
      );
      vi.mocked(repository).isSelfHosted = false;
    });

    afterEach(() => {
      mockGetRootDir.mockReturnValue('');
    });

    test('lists the whole repository from its root at the commit it was given', async () => {
      const result = await fetchFileList('last-commit-sha');

      expect(listTrees).toHaveBeenCalledExactlyOnceWith({
        repository,
        roots: [{ path: '' }],
        fetchTreeListing: expect.any(Function),
        cacheable: true,
        concurrency: TREE_CONCURRENCY,
      });
      expect(fetchGraphQL).not.toHaveBeenCalled();
      expect(result).toEqual([{ path: 'root/a.md', sha: '', size: 0, name: 'a.md' }]);

      // A directory is listed at the same commit
      vi.mocked(fetchAPI).mockResolvedValueOnce(new Response('[]'));
      await vi.mocked(listTrees).mock.calls[0][0].fetchTreeListing('content');
      expect(fetchAPI).toHaveBeenCalledWith(
        expect.stringContaining('?path=content&ref=last-commit-sha&'),
        { responseType: 'raw' },
      );
    });

    test('doesn’t cache what it lists on the branch, and lists fewer at once when self-hosted', async () => {
      vi.mocked(repository).isSelfHosted = true;

      await fetchFileList();

      expect(listTrees).toHaveBeenCalledWith(
        expect.objectContaining({ cacheable: false, concurrency: SELF_HOSTED_TREE_CONCURRENCY }),
      );

      vi.mocked(fetchAPI).mockResolvedValueOnce(new Response('[]'));
      await vi.mocked(listTrees).mock.calls[0][0].fetchTreeListing('content');
      expect(fetchAPI).toHaveBeenCalledWith(expect.stringContaining('&ref=main&'), {
        responseType: 'raw',
      });
    });

    test('lists the root directory by its tree ID', async () => {
      mockGetRootDir.mockReturnValue('apps/site');
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        project: { repository: { tree: { trees: { nodes: [{ name: 'site', sha: 'tree1' }] } } } },
      });

      await fetchFileList('commit-sha');

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('trees(after:'), {
        ref: 'commit-sha',
        path: 'apps',
        cursor: '',
      });
      expect(listTrees).toHaveBeenCalledWith(
        expect.objectContaining({ roots: [{ path: 'apps/site', sha: 'tree1' }] }),
      );
    });

    describe('with the folders the CMS manages', () => {
      test('lists the folders by their tree IDs, and looks up the files by path', async () => {
        mockGetRootDir.mockReturnValue('site');
        vi.mocked(getManagedPaths).mockReturnValueOnce({
          dirs: ['content', 'static/images', 'missing'],
          files: ['data/settings.yml'],
        });

        vi.mocked(fetchGraphQL).mockImplementation(async (query, variables) => {
          if (query.includes('oid')) {
            return {
              project: {
                repository: {
                  blobs: { nodes: [{ path: 'site/data/settings.yml', oid: 'sha-settings' }] },
                },
              },
            };
          }

          const nodes =
            variables?.path === 'site'
              ? [{ name: 'content', sha: 'tree-content' }]
              : [{ name: 'images', sha: 'tree-images' }];

          return { project: { repository: { tree: { trees: { nodes } } } } };
        });

        const result = await fetchFileList('commit-hash');

        // A folder that doesn’t exist is left out
        expect(listTrees).toHaveBeenCalledWith(
          expect.objectContaining({
            roots: [
              { path: 'site/content', sha: 'tree-content' },
              { path: 'site/static/images', sha: 'tree-images' },
            ],
          }),
        );
        expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('oid'), {
          branch: 'commit-hash',
          paths: ['site/data/settings.yml'],
        });
        expect(result.map(({ path, sha }) => [path, sha])).toEqual([
          ['site/content/a.md', 'site/content'],
          ['site/static/images/a.md', 'site/static/images'],
          ['site/data/settings.yml', 'sha-settings'],
        ]);
      });

      test('looks up the files on the branch without a commit', async () => {
        vi.mocked(getManagedPaths).mockReturnValueOnce({ dirs: [], files: ['site.yml'] });
        vi.mocked(fetchGraphQL).mockResolvedValueOnce({
          project: { repository: { blobs: { nodes: [{ path: 'site.yml', oid: 'sha1' }] } } },
        });

        const result = await fetchFileList();

        expect(fetchGraphQL).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('oid'), {
          paths: ['site.yml'],
        });
        expect(result.map(({ path }) => path)).toEqual(['site.yml']);
      });

      test('lists the whole root directory when there is nothing in them yet', async () => {
        vi.mocked(getManagedPaths).mockReturnValueOnce({ dirs: ['content'], files: [] });
        vi.mocked(fetchGraphQL).mockResolvedValueOnce({
          project: { repository: { tree: { trees: { nodes: [{ name: 'content', sha: 't1' }] } } } },
        });
        vi.mocked(listTrees).mockResolvedValueOnce([]);

        const result = await fetchFileList('commit-sha');

        expect(listTrees).toHaveBeenLastCalledWith(
          expect.objectContaining({ roots: [{ path: '' }] }),
        );
        expect(result.map(({ path }) => path)).toEqual(['root/a.md']);
      });
    });
  });

  describe('parseFileContents', () => {
    test('parses the text contents of the files', () => {
      const fetchingFiles = /** @type {any[]} */ ([
        { path: 'file1.md', sha: 'sha1', size: 0, name: 'file1.md' },
        { path: 'file2.md', sha: 'sha2', size: 0, name: 'file2.md' },
      ]);

      const blobs = { 'file1.md': { rawTextBlob: 'content1' }, 'file2.md': { rawTextBlob: '' } };

      expect(parseFileContents({ fetchingFiles, blobs })).toEqual({
        'file1.md': { sha: 'sha1', size: 0, text: 'content1', meta: {} },
        'file2.md': { sha: 'sha2', size: 0, text: '', meta: {} },
      });
    });

    test('leaves the text undefined for a file without a blob', () => {
      const fetchingFiles = /** @type {any[]} */ ([
        { path: 'image.png', sha: 'sha1', size: 0, name: 'image.png' },
      ]);

      const blobs = /** @type {Record<string, any>} */ ({ 'image.png': { rawTextBlob: null } });

      expect(parseFileContents({ fetchingFiles, blobs })['image.png'].text).toBeUndefined();
      expect(parseFileContents({ fetchingFiles, blobs: {} })['image.png'].text).toBeUndefined();
    });
    test('leaves an entry without content uncached', () => {
      const fetchingFiles = /** @type {any[]} */ ([
        { path: 'binary.md', sha: 'sha1', size: 0, name: 'binary.md', type: 'entry' },
        { path: 'missing.yml', sha: 'sha2', size: 0, name: 'missing.yml', type: 'config' },
        { path: 'image.png', sha: 'sha3', size: 0, name: 'image.png', type: 'asset' },
      ]);

      const blobs = /** @type {Record<string, any>} */ ({ 'binary.md': { rawTextBlob: null } });
      const result = parseFileContents({ fetchingFiles, blobs });

      // Without `meta`, the file isn’t marked as fetched, so it’s requested again on the next load
      expect(result['binary.md']).toEqual({
        sha: 'sha1',
        size: 0,
        text: undefined,
        meta: undefined,
      });
      expect(result['missing.yml'].meta).toBeUndefined();
      // An asset’s content is never requested
      expect(result['image.png'].meta).toEqual({});
    });
  });

  describe('fetchFileContents', () => {
    test('fetches file contents for entry files', async () => {
      const files = /** @type {any} */ ([
        { path: 'file1.md', sha: 'sha1', type: 'entry', size: 0, name: 'file1.md' },
      ]);

      const mockBlobResponse = {
        project: {
          repository: {
            blobs: {
              nodes: [{ path: 'file1.md', rawTextBlob: 'file content' }],
            },
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValueOnce(mockBlobResponse);

      const result = await fetchFileContents(files);

      // The simulated progress bar is shown while the request is in flight
      expect(startSimulatedProgress).toHaveBeenCalledWith(files.length);
      expect(stopProgress).toHaveBeenCalledOnce();

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('query($fullPath: ID!, $branch: String!, $paths: [String!]!)'),
        { paths: ['file1.md'] },
      );
      // The path is what the blobs are matched to the files by
      expect(vi.mocked(fetchGraphQL).mock.calls[0][0]).toMatch(/nodes \{\s*path\s/);
      expect(result).toBeDefined();
      expect(result['file1.md']).toBeDefined();
      expect(result['file1.md'].text).toBe('file content');
      expect(result['file1.md'].sha).toBe('sha1');
      expect(result['file1.md'].size).toBe(0);
    });

    test('reads the blobs at the commit the file list comes from', async () => {
      const files = /** @type {any} */ ([
        { path: 'file1.md', sha: 'sha1', type: 'entry', size: 0, name: 'file1.md' },
      ]);

      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        project: {
          repository: { blobs: { nodes: [{ path: 'file1.md', rawTextBlob: 'file content' }] } },
        },
      });

      await fetchFileContents(files, 'last-commit-sha');

      // Not at the tip of the branch, which may hold another version of the file by now, whose text
      // would then be cached under the blob SHA from the file list
      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('blobs(ref: $branch, paths: $paths)'),
        { branch: 'last-commit-sha', paths: ['file1.md'] },
      );
    });

    test('reads a blob cut short by GitLab from the raw file endpoint', async () => {
      const files = /** @type {any} */ ([
        { path: 'dir/large.md', sha: 'sha1', type: 'entry', size: 0, name: 'large.md' },
        { path: 'small.md', sha: 'sha2', type: 'entry', size: 0, name: 'small.md' },
      ]);

      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        project: {
          repository: {
            blobs: {
              nodes: [
                { path: 'dir/large.md', size: '20000000', rawTextBlob: 'partial' },
                // `é` is 2 bytes in UTF-8, so the text is complete
                { path: 'small.md', size: '2', rawTextBlob: 'é' },
              ],
            },
          },
        },
      });
      vi.mocked(fetchAPI).mockResolvedValueOnce('full content');

      const result = await fetchFileContents(files, 'last-commit-sha');

      expect(vi.mocked(fetchGraphQL).mock.calls[0][0]).toMatch(/\ssize\s/);
      expect(fetchAPI).toHaveBeenCalledOnce();
      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/files/dir%2Flarge.md/raw?ref=last-commit-sha',
        { responseType: 'text' },
      );
      expect(result['dir/large.md'].text).toBe('full content');
      expect(result['small.md'].text).toBe('é');

      // Read at the branch without a commit
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        project: {
          repository: {
            blobs: { nodes: [{ path: 'dir/large.md', size: '10', rawTextBlob: 'partial' }] },
          },
        },
      });
      vi.mocked(fetchAPI).mockResolvedValueOnce('full text');

      expect((await fetchFileContents([files[0]]))['dir/large.md'].text).toBe('full text');
      expect(fetchAPI).toHaveBeenLastCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/files/dir%2Flarge.md/raw?ref=main',
        { responseType: 'text' },
      );
    });

    test('stops the simulated progress when a request fails', async () => {
      const files = /** @type {any} */ ([
        { path: 'file1.md', sha: 'sha1', type: 'entry', size: 0, name: 'file1.md' },
      ]);

      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Unauthorized'));

      await expect(fetchFileContents(files)).rejects.toThrow('Unauthorized');
      // Otherwise the interval would keep running behind the error message
      expect(stopProgress).toHaveBeenCalledOnce();
    });

    test('fetches file contents with large file count in multiple batches', async () => {
      vi.mocked(repository).isSelfHosted = false;

      const files = /** @type {any} */ (
        Array.from({ length: 150 }, (_, i) => ({
          path: `file${i}.md`,
          sha: `sha${i}`,
          type: 'entry',
          size: 0,
          name: `file${i}.md`,
        }))
      );

      const mockBlobResponse1 = {
        project: {
          repository: {
            blobs: {
              nodes: Array.from({ length: 100 }, (_, i) => ({
                path: `file${i}.md`,
                rawTextBlob: `content${i}`,
              })),
            },
          },
        },
      };

      const mockBlobResponse2 = {
        project: {
          repository: {
            blobs: {
              nodes: Array.from({ length: 50 }, (_, i) => ({
                path: `file${i + 100}.md`,
                rawTextBlob: `content${i + 100}`,
              })),
            },
          },
        },
      };

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(mockBlobResponse1)
        .mockResolvedValueOnce(mockBlobResponse2);

      const result = await fetchFileContents(files);

      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      expect(result).toBeDefined();
      expect(Object.keys(result).length).toBe(150);
      expect(result['file0.md'].text).toBe('content0');
      expect(result['file149.md'].text).toBe('content149');
    });

    test('handles assets without fetching text blobs', async () => {
      const files = /** @type {any} */ ([
        { path: 'image.png', sha: 'sha1', type: 'asset', size: 0, name: 'image.png' },
      ]);

      const result = await fetchFileContents(files);

      // fetchGraphQL should not be called for assets only
      expect(fetchGraphQL).not.toHaveBeenCalled();
      expect(result).toBeDefined();
      expect(result['image.png']).toBeDefined();
      expect(result['image.png'].size).toBe(0);
      expect(result['image.png'].text).toBeUndefined();
    });

    test('handles mixed entry and asset files', async () => {
      const files = /** @type {any} */ ([
        { path: 'file1.md', sha: 'sha1', type: 'entry', size: 0, name: 'file1.md' },
        { path: 'image.png', sha: 'sha2', type: 'asset', size: 0, name: 'image.png' },
        { path: 'file2.md', sha: 'sha3', type: 'entry', size: 0, name: 'file2.md' },
      ]);

      const mockBlobResponse = {
        project: {
          repository: {
            blobs: {
              nodes: [
                { path: 'file1.md', rawTextBlob: 'content1' },
                { path: 'file2.md', rawTextBlob: 'content2' },
              ],
            },
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValueOnce(mockBlobResponse);

      const result = await fetchFileContents(files);

      // Only entry files should be fetched
      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('query($fullPath: ID!, $branch: String!, $paths: [String!]!)'),
        { paths: ['file1.md', 'file2.md'] },
      );
      expect(result['file1.md'].text).toBe('content1');
      expect(result['file2.md'].text).toBe('content2');
      expect(result['image.png'].text).toBeUndefined();
    });
  });

  describe('fetchFiles', () => {
    test('orchestrates full file fetching process', async () => {
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      // The access checks are handed over so they can run alongside the other requests
      expect(fetchAndParseFiles).toHaveBeenCalledWith({
        repository,
        checkAccess: checkRepositoryAccess,
        checkBranchAccess,
        fetchDefaultBranchName,
        fetchLastCommit,
        fetchFileList,
        fetchFileContents: expect.any(Function),
      });
    });

    test('leaves the access check to Sveltia CMS Additions when it’s enabled', async () => {
      vi.mocked(isAdditionsEnabled).mockReturnValueOnce(true);
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      // A viewer’s token can only read, and the service decides who can use the project
      expect(fetchAndParseFiles).toHaveBeenCalledWith(
        expect.objectContaining({ checkAccess: undefined, checkBranchAccess }),
      );
    });

    test('throws error when the shared fetch fails', async () => {
      const error = new Error('Access denied');

      vi.mocked(fetchAndParseFiles).mockRejectedValue(error);

      await expect(fetchFiles()).rejects.toThrow('Access denied');
    });

    test('sets a contributor up with a fork when Open Authoring is enabled', async () => {
      vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
      vi.mocked(initOpenAuthoring).mockResolvedValue();
      vi.mocked(fetchAndParseFiles).mockResolvedValue();
      vi.mocked(initOpenAuthoring).mockImplementation(async () => {
        forkedRepository.current = /** @type {any} */ ({
          owner: 'contributor',
          repo: 'test-repo',
        });
      });

      await fetchFiles();

      expect(initOpenAuthoring).toHaveBeenCalled();

      expect(fetchAndParseFiles).toHaveBeenCalledWith(
        expect.objectContaining({
          // A contributor isn’t expected to be a member of the project, and their changes go to
          // their fork, so neither the project nor the branch is checked for write access
          checkAccess: undefined,
          checkBranchAccess: undefined,
        }),
      );
    });

    test('sets the fork up only once', async () => {
      vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
      vi.mocked(fetchAndParseFiles).mockResolvedValue();
      openAuthoringInitialized.current = true;

      await fetchFiles();

      // A later load brings the stores up to date; setting the fork up again would reset the fork
      // state while a workflow commit may be relying on it
      expect(initOpenAuthoring).not.toHaveBeenCalled();
    });

    test('keeps the branch check for a maintainer with Open Authoring enabled', async () => {
      vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
      vi.mocked(initOpenAuthoring).mockResolvedValue();
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      expect(fetchAndParseFiles).toHaveBeenCalledWith(
        expect.objectContaining({ checkAccess: undefined, checkBranchAccess }),
      );
    });
  });

  describe('fetchBlob', () => {
    test('fetches blob data for asset', async () => {
      const asset = /** @type {any} */ ({ path: 'image.png' });
      const mockBlob = new Blob(['image data'], { type: 'image/png' });

      vi.mocked(fetchAPI).mockResolvedValue(mockBlob);

      const result = await fetchBlob(asset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/files/image.png/raw?lfs=true&ref=refs%2Fheads%2Fmain',
        { responseType: 'blob' },
      );
      expect(result).toBe(mockBlob);
    });

    test('handles assets with complex paths', async () => {
      const asset = /** @type {any} */ ({ path: 'folder/sub folder/file with spaces.jpg' });
      const mockBlob = new Blob(['image data']);

      vi.mocked(fetchAPI).mockResolvedValue(mockBlob);

      await fetchBlob(asset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/files/folder%2Fsub%20folder%2Ffile%20with%20spaces.jpg/raw?lfs=true&ref=refs%2Fheads%2Fmain',
        { responseType: 'blob' },
      );
    });

    test('reads an asset committed to a workflow branch from that branch', async () => {
      const asset = /** @type {any} */ ({
        path: 'content/posts/hello/photo.png',
        workflow: { branch: 'cms/posts/hello' },
      });

      const mockBlob = new Blob(['image data'], { type: 'image/png' });

      vi.mocked(fetchAPI).mockResolvedValue(mockBlob);

      const result = await fetchBlob(asset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/files/content%2Fposts%2Fhello%2Fphoto.png/raw?lfs=true&ref=refs%2Fheads%2Fcms%2Fposts%2Fhello',
        { responseType: 'blob' },
      );
      expect(result).toBe(mockBlob);
    });

    test('reads an unpublished asset from the contributor’s fork', async () => {
      forkedRepository.current = { owner: 'contributor', repo: 'test-repo' };

      const asset = /** @type {any} */ ({
        path: 'images/hero.png',
        workflow: { branch: 'cms/contributor/test-repo/posts/hello' },
      });

      vi.mocked(fetchAPI).mockResolvedValue(new Blob(['image data']));

      await fetchBlob(asset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/contributor%2Ftest-repo/repository/files' +
          '/images%2Fhero.png/raw?lfs=true&ref=refs%2Fheads%2Fcms%2Fcontributor%2Ftest-repo%2Fposts%2Fhello',
        { responseType: 'blob' },
      );
    });

    test('reads an asset of a contributor’s merge request from their fork', async () => {
      const asset = /** @type {any} */ ({
        path: 'images/hero.png',
        workflow: { branch: 'alice/website:cms/alice/website/posts/hello' },
      });

      vi.mocked(fetchAPI).mockResolvedValue(new Blob(['image data']));

      await fetchBlob(asset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/alice%2Fwebsite/repository/files' +
          '/images%2Fhero.png/raw?lfs=true&ref=refs%2Fheads%2Fcms%2Falice%2Fwebsite%2Fposts%2Fhello',
        { responseType: 'blob' },
      );
    });

    test('handles missing branch', async () => {
      // Set repository branch to undefined
      vi.mocked(repository).branch = '';

      const asset = /** @type {any} */ ({ path: 'file.txt' });
      const mockBlob = new Blob(['content']);

      vi.mocked(fetchAPI).mockResolvedValue(mockBlob);

      await fetchBlob(asset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/files/file.txt/raw?lfs=true&ref=',
        { responseType: 'blob' },
      );
    });
  });

  describe('fetchFileText', () => {
    beforeEach(() => {
      vi.mocked(isOpenAuthoringConfigured).mockReturnValue(false);
      vi.mocked(checkRepositoryAccess).mockResolvedValue();
    });

    test('reads a file on the configured branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue('app_title: Acme');

      await expect(fetchFileText('.sveltia/my config.yml')).resolves.toBe('app_title: Acme');
      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/files/.sveltia%2Fmy%20config.yml/raw?ref=refs%2Fheads%2Fmain',
        { responseType: 'text' },
      );
      expect(fetchDefaultBranchName).not.toHaveBeenCalled();
    });

    test('looks up the default branch when none is configured', async () => {
      const { branch } = repository;

      repository.branch = undefined;
      vi.mocked(fetchDefaultBranchName).mockResolvedValue('develop');
      vi.mocked(fetchAPI).mockResolvedValue('');

      try {
        await fetchFileText('cms.yml');
      } finally {
        repository.branch = branch;
      }

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/files/cms.yml/raw?ref=refs%2Fheads%2Fdevelop',
        expect.any(Object),
      );
    });

    test('returns nothing for a missing file', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(new Error('Not Found', { cause: { status: 404 } }));

      await expect(fetchFileText('cms.yml')).resolves.toBeUndefined();
      // A repository the user can’t read can look like a missing file
      expect(checkRepositoryAccess).toHaveBeenCalledOnce();
    });

    test('reports a repository the user can’t read rather than a missing file', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(new Error('Not Found', { cause: { status: 404 } }));
      vi.mocked(checkRepositoryAccess).mockRejectedValue(new Error('Not a collaborator'));

      await expect(fetchFileText('cms.yml')).rejects.toThrow('Not a collaborator');
    });

    test('leaves the access to Sveltia CMS Additions', async () => {
      vi.mocked(isAdditionsEnabled).mockReturnValue(true);
      vi.mocked(fetchAPI).mockRejectedValue(new Error('Not Found', { cause: { status: 404 } }));

      try {
        await expect(fetchFileText('cms.yml')).resolves.toBeUndefined();
      } finally {
        vi.mocked(isAdditionsEnabled).mockReturnValue(false);
      }

      expect(checkRepositoryAccess).not.toHaveBeenCalled();
    });

    test('throws for another failure', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(new Error('Forbidden', { cause: { status: 403 } }));

      await expect(fetchFileText('cms.yml')).rejects.toThrow('Forbidden');
    });
  });

  describe('fetchFilesAtCommit', () => {
    test('reads the files as they were at the commit, in the given order', async () => {
      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        if (String(path).includes('gone.md')) {
          throw new Error('Not Found', { cause: { status: 404 } });
        }

        return `Text of ${path}`;
      });

      const prefix = '/projects/test-owner%2Ftest-repo/repository/files';

      await expect(
        fetchFilesAtCommit('abc123', ['content/b.md', 'content/gone.md', 'content/my a.md']),
      ).resolves.toEqual([
        `Text of ${prefix}/content%2Fb.md/raw?ref=abc123`,
        // Missing at the commit
        undefined,
        `Text of ${prefix}/content%2Fmy%20a.md/raw?ref=abc123`,
      ]);
      expect(fetchAPI).toHaveBeenCalledTimes(3);
      expect(fetchAPI).toHaveBeenCalledWith(`${prefix}/content%2Fb.md/raw?ref=abc123`, {
        responseType: 'text',
      });
      // Not the configured branch
      expect(fetchDefaultBranchName).not.toHaveBeenCalled();
    });

    test('throws for another failure', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(new Error('Forbidden', { cause: { status: 403 } }));

      await expect(fetchFilesAtCommit('abc123', ['content/a.md'])).rejects.toThrow('Forbidden');
    });

    test('makes no request for an empty path list', async () => {
      await expect(fetchFilesAtCommit('abc123', [])).resolves.toEqual([]);
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('reads a commit of a workflow branch from the project holding it', async () => {
      vi.mocked(fetchAPI).mockResolvedValue('text');

      await fetchFilesAtCommit('abc123', ['content/a.md'], { branch: 'acme/site:cms/a' });

      expect(vi.mocked(fetchAPI).mock.calls[0][0]).toContain('/projects/acme%2Fsite/');
    });
  });
});

describe('GitLab files of a contributor’s change set', () => {
  const fork = { owner: 'contributor', repo: 'test-repo' };

  beforeEach(() => {
    vi.clearAllMocks();
    forkedRepository.current = fork;
    changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
    Object.assign(repository, {
      owner: 'test-owner',
      repo: 'test-repo',
      branch: 'cms/=changes/a',
    });
    vi.mocked(getProjectId).mockImplementation(({ owner, repo } = repository) =>
      encodeURIComponent(`${owner}/${repo}`),
    );
  });

  afterEach(() => {
    changeSet.current = undefined;
    forkedRepository.current = undefined;
  });

  test('are read from the fork', async () => {
    vi.mocked(fetchAPI).mockResolvedValue(new Blob(['data']));
    await fetchBlob(/** @type {any} */ ({ path: 'image.png' }));

    expect(fetchAPI).toHaveBeenCalledWith(
      '/projects/contributor%2Ftest-repo/repository/files/image.png/raw' +
        '?lfs=true&ref=refs%2Fheads%2Fcms%2F%3Dchanges%2Fa',
      { responseType: 'blob' },
    );
  });

  test('are queried in the fork', async () => {
    vi.mocked(fetchGraphQL).mockResolvedValue({
      project: { repository: { blobs: { nodes: [] } } },
    });
    await fetchFileContents([/** @type {any} */ ({ path: 'a.md' })]).catch(() => {});

    expect(fetchGraphQL).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ fullPath: 'contributor/test-repo', branch: 'cms/=changes/a' }),
    );
  });
});
