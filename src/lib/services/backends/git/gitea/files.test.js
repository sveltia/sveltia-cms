// @vitest-environment happy-dom

import { decodeBase64, getPathInfo } from '@sveltia/utils/file';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { _resetApiSettings, getApiSettings } from '$lib/services/backends/git/gitea/api';
import {
  getWorkflowRepository,
  initOpenAuthoring,
  isOpenAuthoringConfigured,
} from '$lib/services/backends/git/gitea/fork';
import { checkInstanceVersion, instance } from '$lib/services/backends/git/gitea/instance';
import {
  checkBranchAccess,
  checkRepositoryAccess,
  fetchDefaultBranchName,
  fetchLastCommit,
  repository,
} from '$lib/services/backends/git/gitea/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { fetchAndParseFiles } from '$lib/services/backends/git/shared/fetch';
import { dataLoadedProgress } from '$lib/services/contents';
import { forkedRepository, openAuthoringInitialized } from '$lib/services/workflow/open-authoring';

import {
  _resetDirLookup,
  createBatches,
  fetchBlob,
  fetchDirSHA,
  fetchFileContents,
  fetchFileList,
  fetchFilePaths,
  fetchFiles,
  fetchFilesAtCommit,
  fetchFileText,
  parseFileContents,
} from './files.js';

/**
 * @import { Asset, BaseFileListItem } from '$lib/types/private';
 */

// Mock dependencies
const mockGetRootDir = vi.hoisted(() => vi.fn(() => ''));

vi.mock('$lib/services/backends/root-dir', () => ({ getRootDir: mockGetRootDir }));
vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn(() => false) }));
vi.mock('@sveltia/utils/file', () => ({
  decodeBase64: vi.fn(),
  getPathInfo: vi.fn(),
}));

vi.mock('$lib/services/backends/git/gitea/fork', async () => {
  const getRepository = vi.fn(() => ({ owner: 'test-owner', repo: 'test-repo' }));

  return {
    getWorkflowRepository: getRepository,
    initOpenAuthoring: vi.fn(),
    isOpenAuthoringConfigured: vi.fn(() => false),
  };
});

vi.mock('$lib/services/backends/git/gitea/instance', () => ({
  checkInstanceVersion: vi.fn(),
  instance: { isForgejo: false, version: '' },
}));

vi.mock('$lib/services/backends/git/gitea/repository', () => ({
  repository: {
    owner: 'test-owner',
    repo: 'test-repo',
    branch: 'main',
  },
  checkBranchAccess: vi.fn(),
  checkRepositoryAccess: vi.fn(),
  fetchDefaultBranchName: vi.fn(),
  fetchLastCommit: vi.fn(),
  getBaseURLs: vi.fn(),
}));

vi.mock('$lib/services/backends/git/shared/api', () => ({
  fetchAPI: vi.fn(),
}));

vi.mock('$lib/services/backends/git/shared/fetch', () => ({
  fetchAndParseFiles: vi.fn(),
}));

// Record every value set on the progress state, so the tests can verify the sequence
const progressValues = vi.hoisted(() => /** @type {(number | undefined)[]} */ ([]));

vi.mock('$lib/services/contents', () => ({
  dataLoadedProgress: {
    /**
     * Get the last value.
     * @returns {number | undefined} Value.
     */
    get current() {
      return progressValues.at(-1);
    },
    /**
     * Record a new value.
     * @param {number | undefined} value Value.
     */
    set current(value) {
      progressValues.push(value);
    },
  },
}));

describe('Gitea Files Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetApiSettings();
    progressValues.length = 0;
    // Reset instance to default state
    vi.mocked(instance).isForgejo = false;
    vi.mocked(instance).version = '28.0.0';
    // A maintainer works on the configured repository unless a test says otherwise
    vi.mocked(getWorkflowRepository).mockReturnValue({ owner: 'test-owner', repo: 'test-repo' });
    vi.mocked(isOpenAuthoringConfigured).mockReturnValue(false);
    forkedRepository.current = undefined;
    openAuthoringInitialized.current = false;
  });

  describe('fetchFilePaths', () => {
    test('gives the path of every file from the repository root', async () => {
      vi.mocked(getPathInfo).mockReturnValue(
        /** @type {any} */ ({ basename: 'a.js', dirname: 'src', filename: 'a' }),
      );
      vi.mocked(fetchAPI).mockResolvedValue({
        tree: [{ type: 'blob', path: 'src/a.js', sha: '1' }],
        truncated: false,
      });

      expect(await fetchFilePaths('commit-sha')).toEqual(['src/a.js']);
    });
  });

  describe('fetchFileList', () => {
    beforeEach(async () => {
      // The list asks for the API settings in the meantime; have them cached already, so the tests
      // below only see the requests for the list
      vi.mocked(fetchAPI).mockResolvedValueOnce({});
      await getApiSettings();
      vi.mocked(fetchAPI).mockClear();
    });

    test('should ask for the API settings while the list is fetched', async () => {
      _resetApiSettings();
      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        if (path === '/settings/api') {
          throw new Error('Not Found');
        }

        return { tree: [], truncated: false };
      });

      // A failure is ignored, as the settings are asked for again when the contents are fetched
      await expect(fetchFileList()).resolves.toEqual([]);
      expect(fetchAPI).toHaveBeenCalledWith('/settings/api');
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/git/trees/main?recursive=1&page=1',
      );
    });

    test('should fetch file list without pagination', async () => {
      const mockTree = [
        { type: 'blob', path: 'file1.md', sha: 'abc123', size: 100 },
        { type: 'blob', path: 'file2.txt', sha: 'def456', size: 200 },
        { type: 'tree', path: 'folder', sha: 'ghi789', size: 0 }, // should be filtered out
      ];

      vi.mocked(fetchAPI).mockResolvedValue({
        tree: mockTree,
        truncated: false,
      });

      vi.mocked(getPathInfo).mockImplementation((path) => ({
        basename: path.split('/').pop() || '',
        filename: path.split('/').pop() || '',
      }));

      const result = await fetchFileList();

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/git/trees/main?recursive=1&page=1',
      );
      expect(result).toEqual([
        { path: 'file1.md', sha: 'abc123', size: 100, name: 'file1.md' },
        { path: 'file2.txt', sha: 'def456', size: 200, name: 'file2.txt' },
      ]);
    });

    describe('with a root directory', () => {
      beforeEach(() => {
        _resetDirLookup();
        mockGetRootDir.mockReturnValue('apps/site');
        vi.mocked(getPathInfo).mockImplementation((path) => {
          const index = path.lastIndexOf('/');

          return {
            dirname: index > -1 ? path.slice(0, index) : undefined,
            basename: path.slice(index + 1),
            filename: path.slice(index + 1),
          };
        });
      });

      afterEach(() => {
        mockGetRootDir.mockReturnValue('');
      });

      test('should list the tree of the root directory, found in its parent', async () => {
        vi.mocked(fetchAPI)
          .mockResolvedValueOnce([
            { type: 'file', name: 'site', sha: 'file-sha' },
            { type: 'dir', name: 'site', sha: 'tree-sha' },
          ])
          .mockResolvedValueOnce({
            tree: [{ type: 'blob', path: 'content/a.md', sha: 'a', size: 1 }],
            truncated: false,
          });

        await expect(fetchFileList('commit-sha')).resolves.toEqual([
          { path: 'apps/site/content/a.md', sha: 'a', size: 1, name: 'a.md' },
        ]);
        expect(fetchAPI).toHaveBeenNthCalledWith(
          1,
          '/repos/test-owner/test-repo/contents/apps?ref=commit-sha',
        );
        expect(fetchAPI).toHaveBeenNthCalledWith(
          2,
          '/repos/test-owner/test-repo/git/trees/tree-sha?recursive=1&page=1',
        );
      });

      test('should list the repository root to find a top-level root directory', async () => {
        mockGetRootDir.mockReturnValue('site');
        vi.mocked(fetchAPI)
          .mockResolvedValueOnce([{ type: 'dir', name: 'site', sha: 'tree-sha' }])
          .mockResolvedValueOnce({ tree: [], truncated: false });

        await fetchFileList();

        expect(fetchAPI).toHaveBeenNthCalledWith(
          1,
          '/repos/test-owner/test-repo/contents?ref=main',
        );
      });

      test('should reuse the directory looked up at the same commit', async () => {
        const commit = 'a'.repeat(40);

        vi.mocked(fetchAPI)
          .mockResolvedValueOnce([{ type: 'dir', name: 'site', sha: 'tree-sha' }])
          .mockResolvedValueOnce({ tree: [], truncated: false });

        // As the check for remote changes does, then the file list
        await expect(fetchDirSHA(commit, 'apps/site')).resolves.toBe('tree-sha');
        await fetchFileList(commit);

        expect(fetchAPI).toHaveBeenCalledTimes(2);
        expect(fetchAPI).toHaveBeenLastCalledWith(
          '/repos/test-owner/test-repo/git/trees/tree-sha?recursive=1&page=1',
        );
      });

      test('should return an empty list when the root directory doesn’t exist', async () => {
        vi.mocked(fetchAPI).mockResolvedValueOnce([{ type: 'dir', name: 'other', sha: 'x' }]);

        await expect(fetchFileList()).resolves.toEqual([]);
        expect(fetchAPI).toHaveBeenCalledTimes(1);
      });

      test('should return an empty list when the parent directory doesn’t exist', async () => {
        vi.mocked(fetchAPI).mockRejectedValueOnce(
          new Error('Not Found', { cause: { status: 404 } }),
        );

        await expect(fetchFileList()).resolves.toEqual([]);
      });

      test('should return an empty list when the parent is a file', async () => {
        vi.mocked(fetchAPI).mockResolvedValueOnce({ type: 'file', name: 'apps', sha: 'x' });

        await expect(fetchFileList()).resolves.toEqual([]);
      });

      test('should pass on any other error', async () => {
        const error = new Error('Server error', { cause: { status: 500 } });

        vi.mocked(fetchAPI).mockRejectedValueOnce(error);

        await expect(fetchFileList()).rejects.toBe(error);
      });
    });

    test('should fetch file list with pagination', async () => {
      const mockTree1 = [{ type: 'blob', path: 'file1.md', sha: 'abc123', size: 100 }];
      const mockTree2 = [{ type: 'blob', path: 'file2.txt', sha: 'def456', size: 200 }];

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          tree: mockTree1,
          truncated: true,
        })
        .mockResolvedValueOnce({
          tree: mockTree2,
          truncated: false,
        });

      vi.mocked(getPathInfo).mockImplementation((path) => ({
        basename: path.split('/').pop() || '',
        filename: path.split('/').pop() || '',
      }));

      const result = await fetchFileList('commit-hash');

      expect(fetchAPI).toHaveBeenNthCalledWith(
        1,
        '/repos/test-owner/test-repo/git/trees/commit-hash?recursive=1&page=1',
      );
      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/test-owner/test-repo/git/trees/commit-hash?recursive=1&page=2',
      );
      expect(result).toHaveLength(2);
    });

    test('should fetch the rest of the pages at the same time when the total is known', async () => {
      /**
       * Make a page of blobs.
       * @param {number} start Index of the first blob.
       * @param {number} count Number of blobs.
       * @returns {any[]} Blobs.
       */
      const makeBlobs = (start, count) =>
        Array.from({ length: count }, (_, index) => ({
          type: 'blob',
          path: `file${start + index}.md`,
          sha: `sha${start + index}`,
          size: 1,
        }));

      /** @type {((value: any) => void)[]} */
      const pendingPages = [];

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ tree: makeBlobs(0, 2), truncated: true, total_count: 5 })
        .mockImplementation(
          () =>
            new Promise((resolve) => {
              pendingPages.push(resolve);
            }),
        );

      vi.mocked(getPathInfo).mockImplementation((path) => ({
        basename: path.split('/').pop() || '',
        filename: path.split('/').pop() || '',
      }));

      const resultPromise = fetchFileList('commit-hash');

      // Both of the remaining pages are requested before either has come back
      await vi.waitFor(() => expect(pendingPages).toHaveLength(2));
      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/test-owner/test-repo/git/trees/commit-hash?recursive=1&page=2',
      );
      expect(fetchAPI).toHaveBeenNthCalledWith(
        3,
        '/repos/test-owner/test-repo/git/trees/commit-hash?recursive=1&page=3',
      );

      pendingPages[1]({ tree: makeBlobs(4, 1), truncated: false, total_count: 5 });
      pendingPages[0]({ tree: makeBlobs(2, 2), truncated: true, total_count: 5 });

      // The pages come out in order, whichever came back first
      expect((await resultPromise).map(({ path }) => path)).toEqual([
        'file0.md',
        'file1.md',
        'file2.md',
        'file3.md',
        'file4.md',
      ]);
    });

    test('should page through an instance that doesn’t report the total', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          tree: [{ type: 'blob', path: 'a.md', sha: 'a', size: 1 }],
          truncated: true,
        })
        .mockResolvedValueOnce({
          tree: [{ type: 'blob', path: 'b.md', sha: 'b', size: 1 }],
          truncated: true,
        })
        .mockResolvedValueOnce({
          tree: [{ type: 'blob', path: 'c.md', sha: 'c', size: 1 }],
          truncated: false,
        });

      vi.mocked(getPathInfo).mockImplementation((path) => ({
        basename: path.split('/').pop() || '',
        filename: path.split('/').pop() || '',
      }));

      const result = await fetchFileList('commit-hash');

      expect(fetchAPI).toHaveBeenCalledTimes(3);
      expect(result.map(({ path }) => path)).toEqual(['a.md', 'b.md', 'c.md']);
    });

    describe('when the instance cuts a recursive listing short', () => {
      const treesPath = '/repos/test-owner/test-repo/git/trees';
      /**
       * Make a blob.
       * @param {string} path File path.
       * @returns {any} Blob.
       */
      const blob = (path) => ({ type: 'blob', path, sha: `sha-${path}`, size: 1 });
      /**
       * Make a subtree.
       * @param {string} path Directory path.
       * @param {string} sha Tree SHA.
       * @returns {any} Subtree.
       */
      const subtree = (path, sha) => ({ type: 'tree', path, sha, size: 0 });

      /**
       * Mock the API with the given responses.
       * @param {Record<string, any>} responses Responses, keyed with the path after `git/trees/`.
       */
      const mockResponses = (responses) => {
        vi.mocked(fetchAPI).mockImplementation(async (path) => {
          const response = responses[path.replace(`${treesPath}/`, '')];

          if (!response) {
            throw new Error(`Unexpected request: ${path}`);
          }

          return response;
        });
      };

      beforeEach(() => {
        vi.mocked(instance).version = '29.0.0';
        vi.mocked(getPathInfo).mockImplementation((path) => ({
          basename: path.split('/').pop() || '',
          filename: path.split('/').pop() || '',
        }));
      });

      afterEach(() => {
        vi.mocked(fetchAPI).mockReset();
      });

      test('should list the subtrees separately', async () => {
        mockResponses({
          // The last page of a listing within the limit has the flag off, unlike this one
          'abc?recursive=1&page=1': {
            tree: [blob('a.md'), subtree('big', 't1')],
            truncated: true,
            total_count: 3,
          },
          'abc?recursive=1&page=2': {
            tree: [blob('big/partial.md')],
            truncated: true,
            total_count: 3,
          },
          // A directory listed alone can have more than one page as well
          'abc?page=1': {
            tree: [blob('a.md'), subtree('big', 't1')],
            truncated: true,
            total_count: 4,
          },
          'abc?page=2': {
            tree: [subtree('small', 't2'), { type: 'commit', path: 'module', sha: 'm', size: 0 }],
            truncated: false,
            total_count: 4,
          },
          // A subtree can be over the limit too
          't1?recursive=1&page=1': {
            tree: [blob('partial.md')],
            truncated: true,
            total_count: 1,
          },
          't1?page=1': {
            tree: [blob('b.md'), subtree('deep', 't3')],
            truncated: false,
            total_count: 2,
          },
          't2?recursive=1&page=1': {
            tree: [subtree('sub', 't4'), blob('sub/c.md')],
            truncated: false,
            total_count: 2,
          },
          't3?recursive=1&page=1': { tree: [blob('d.md')], truncated: false, total_count: 1 },
        });

        const paths = (await fetchFileList('abc')).map(({ path }) => path);

        // Each file is listed once, with its path from the repository root
        expect(paths.toSorted()).toEqual(['a.md', 'big/b.md', 'big/deep/d.md', 'small/sub/c.md']);
        // Nothing more is requested, such as a subtree already listed with its parent
        expect(fetchAPI).toHaveBeenCalledTimes(8);
      });

      test('should keep the paths under the root directory', async () => {
        _resetDirLookup();
        mockGetRootDir.mockReturnValue('site');

        try {
          mockResponses({
            '/repos/test-owner/test-repo/contents?ref=abc': [
              { type: 'dir', name: 'site', sha: 't0' },
            ],
            't0?recursive=1&page=1': { tree: [blob('a.md')], truncated: true, total_count: 1 },
            't0?page=1': {
              tree: [blob('a.md'), subtree('posts', 't1')],
              truncated: false,
              total_count: 2,
            },
            't1?recursive=1&page=1': { tree: [blob('b.md')], truncated: false, total_count: 1 },
          });

          expect((await fetchFileList('abc')).map(({ path }) => path)).toEqual([
            'site/a.md',
            'site/posts/b.md',
          ]);
        } finally {
          mockGetRootDir.mockReturnValue('');
        }
      });

      test.each([
        { name: 'Forgejo', isForgejo: true, version: '30.0.0+gitea-1.22.0' },
        { name: 'older Gitea', isForgejo: false, version: '1.24.0' },
      ])(
        'should not list a complete tree again on $name, which flags every page',
        async ({ isForgejo, version }) => {
          Object.assign(instance, { isForgejo, version });
          mockResponses({
            'abc?recursive=1&page=1': {
              tree: [blob('a.md'), subtree('posts', 't1')],
              truncated: true,
              total_count: 3,
            },
            'abc?recursive=1&page=2': {
              tree: [blob('posts/b.md')],
              truncated: true,
              total_count: 3,
            },
          });

          expect((await fetchFileList('abc')).map(({ path }) => path)).toEqual([
            'a.md',
            'posts/b.md',
          ]);
          expect(fetchAPI).toHaveBeenCalledTimes(2);
        },
      );

      test('should pass on an error in a subtree rather than return a partial list', async () => {
        mockResponses({
          'abc?recursive=1&page=1': { tree: [blob('a.md')], truncated: true, total_count: 1 },
          'abc?page=1': { tree: [subtree('big', 't1')], truncated: false, total_count: 1 },
        });

        await expect(fetchFileList('abc')).rejects.toThrow('Unexpected request');
      });
    });

    test('should handle empty tree response', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({
        tree: null,
        truncated: false,
      });

      const result = await fetchFileList();

      expect(result).toEqual([]);
    });

    test('should filter out non-blob entries', async () => {
      const mockTree = [
        { type: 'blob', path: 'file1.md', sha: 'abc123', size: 100 },
        { type: 'tree', path: 'folder', sha: 'ghi789', size: 0 },
        { type: 'commit', path: 'submodule', sha: 'jkl012', size: 0 },
      ];

      vi.mocked(fetchAPI).mockResolvedValue({
        tree: mockTree,
        truncated: false,
      });

      vi.mocked(getPathInfo).mockImplementation((path) => ({
        basename: path.split('/').pop() || '',
        filename: path.split('/').pop() || '',
      }));

      const result = await fetchFileList();

      expect(result).toHaveLength(1);
      expect(result[0].path).toBe('file1.md');
    });
  });

  describe('parseFileContents', () => {
    test('should parse file contents from API response', async () => {
      // @ts-ignore - Type compatibility in test
      const fetchingFiles = [
        { path: 'file1.md', sha: 'abc123', size: 100, type: 'entry', name: 'file1.md' },
        { path: 'file2.txt', sha: 'def456', size: 200, type: 'entry', name: 'file2.txt' },
      ];

      const results = {
        'file1.md': { content: 'SGVsbG8gd29ybGQ=', encoding: 'base64' },
        'file2.txt': { content: 'VGVzdCBjb250ZW50', encoding: 'base64' },
      };

      vi.mocked(decodeBase64)
        .mockResolvedValueOnce('Hello world')
        .mockResolvedValueOnce('Test content');

      // @ts-ignore - Type compatibility in test
      const result = await parseFileContents(fetchingFiles, results);

      expect(result).toEqual({
        'file1.md': {
          sha: 'abc123',
          size: 100,
          text: 'Hello world',
          meta: {},
        },
        'file2.txt': {
          sha: 'def456',
          size: 200,
          text: 'Test content',
          meta: {},
        },
      });
    });

    test('should handle files without content', async () => {
      // @ts-ignore - Type compatibility in test
      const fetchingFiles = [
        { path: 'file1.md', sha: 'abc123', size: undefined, type: 'entry', name: 'file1.md' },
      ];

      const results = { 'file1.md': null };
      // @ts-ignore - Type compatibility in test
      const result = await parseFileContents(fetchingFiles, results);

      // Neither text nor metadata, so the file isn’t cached as fetched and is requested again
      expect(result).toEqual({
        'file1.md': {
          sha: 'abc123',
          size: 0,
          text: undefined,
          meta: undefined,
        },
      });
    });

    test('should keep the empty content of an empty file', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'file1.md', sha: 'abc123', size: 0, type: 'entry', name: 'file1.md' },
      ];

      const result = await parseFileContents(fetchingFiles, {
        'file1.md': { path: 'file1.md', content: '', encoding: 'base64' },
      });

      expect(result).toEqual({ 'file1.md': { sha: 'abc123', size: 0, text: '', meta: {} } });
    });

    test('should handle files with non-base64 encoding', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'file1.md', sha: 'abc123', size: 100, type: 'entry', name: 'file1.md' },
      ];

      const results = { 'file1.md': { content: 'plain text', encoding: null } };
      const result = await parseFileContents(fetchingFiles, results);

      expect(result).toEqual({
        'file1.md': {
          sha: 'abc123',
          size: 100,
          text: '',
          meta: {},
        },
      });
    });

    test('should handle files with undefined size (uses fallback of 0)', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Intentionally testing undefined size
        { path: 'file1.md', sha: 'abc123', size: undefined, type: 'entry', name: 'file1.md' },
      ];

      const results = /** @type {Record<string, import('./files.js').PartialContentsListItem>} */ ({
        'file1.md': { content: 'SGVsbG8=', encoding: 'base64' },
      });

      vi.mocked(decodeBase64).mockResolvedValueOnce('Hello');

      const result = await parseFileContents(fetchingFiles, results);

      expect(result).toEqual({
        'file1.md': {
          sha: 'abc123',
          size: 0, // Should default to 0 when size is undefined
          text: 'Hello',
          meta: {},
        },
      });
    });

    test('should leave a file that the API didn’t return to be fetched again', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'file1.md', sha: 'abc123', size: 100, type: 'entry', name: 'file1.md' },
      ];

      const result = await parseFileContents(fetchingFiles, {});

      // An empty text with metadata would be cached as the file’s content for good, and the entry
      // would lose its content the next time it’s saved
      expect(result).toEqual({
        'file1.md': { sha: 'abc123', size: 100, text: undefined, meta: undefined },
      });
    });

    test('should mark an asset, whose content is never requested, as fetched', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'img.png', sha: 'abc123', size: 100, type: 'asset', name: 'img.png' },
      ];

      const result = await parseFileContents(fetchingFiles, {});

      expect(result).toEqual({ 'img.png': { sha: 'abc123', size: 100, text: '', meta: {} } });
    });
  });

  describe('createBatches', () => {
    test('should return no batch for an empty list', () => {
      expect(createBatches([], { maxItems: 10, maxResponseSize: Infinity })).toEqual([]);
    });

    test('should treat a file of unknown size as empty', () => {
      // Intentionally testing undefined size
      const files = /** @type {any[]} */ ([{ path: 'a.md' }, { path: 'b.md' }]);

      expect(createBatches(files, { maxItems: 10, maxResponseSize: 100 })).toEqual([files]);
    });

    test('should give a file that exceeds the response size on its own a batch of its own', () => {
      const files = /** @type {any[]} */ ([
        { path: 'a.md', size: 10 },
        { path: 'huge.md', size: 10_000 },
        { path: 'b.md', size: 10 },
      ]);

      // A batch is never left empty, so the oversized file doesn’t stall the loop
      expect(createBatches(files, { maxItems: 10, maxResponseSize: 100 })).toEqual([
        [files[0]],
        [files[1]],
        [files[2]],
      ]);
    });
  });

  describe('fetchFileContents', () => {
    test('should fetch file contents for Gitea (non-Forgejo)', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'file1.md', sha: 'abc123', size: 100, type: 'entry', name: 'file1.md' },
        // @ts-ignore - Type compatibility in test
        { path: 'file2.txt', sha: 'def456', size: 200, type: 'entry', name: 'file2.txt' },
      ];

      const mockResults = [
        { path: 'file1.md', content: 'SGVsbG8gd29ybGQ=', encoding: 'base64' },
        { path: 'file2.txt', content: 'VGVzdCBjb250ZW50', encoding: 'base64' },
      ];

      // Mock API settings response
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ default_paging_num: 30 })
        .mockResolvedValueOnce(mockResults);

      vi.mocked(decodeBase64)
        .mockResolvedValueOnce('Hello world')
        .mockResolvedValueOnce('Test content');

      await fetchFileContents(fetchingFiles);

      expect(fetchAPI).toHaveBeenNthCalledWith(1, '/settings/api');
      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/test-owner/test-repo/file-contents?ref=main',
        {
          method: 'POST',
          body: { files: ['file1.md', 'file2.txt'] },
        },
      );
      expect(progressValues).toEqual([0, 100, undefined]);
      expect(dataLoadedProgress.current).toBeUndefined();
    });

    test('should clear the progress when a request fails', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'file1.md', sha: 'abc123', size: 100, type: 'entry', name: 'file1.md' },
      ];

      const error = new Error('offline');

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ default_paging_num: 30 })
        .mockRejectedValueOnce(error);

      await expect(fetchFileContents(fetchingFiles)).rejects.toThrow(error);

      // The progress bar doesn’t stay on screen
      expect(progressValues).toEqual([0, undefined]);
      expect(dataLoadedProgress.current).toBeUndefined();
    });

    test('should fetch file contents for Forgejo', async () => {
      // Mock Forgejo instance
      vi.mocked(instance).isForgejo = true;

      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'file1.md', sha: 'abc123', size: 100, type: 'entry', name: 'file1.md' },
      ];

      const mockResults = [{ sha: 'abc123', content: 'SGVsbG8gd29ybGQ=', encoding: 'base64' }];

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ default_paging_num: 30 })
        .mockResolvedValueOnce(mockResults);

      vi.mocked(decodeBase64).mockResolvedValueOnce('Hello world');

      await fetchFileContents(fetchingFiles);

      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/test-owner/test-repo/git/blobs?shas=abc123',
      );
    });

    test('should handle pagination when fetching file contents', async () => {
      /** @type {BaseFileListItem[]} */
      // @ts-ignore - Type compatibility in test
      const fetchingFiles = Array.from({ length: 35 }, (_, i) => ({
        path: `file${i}.md`,
        sha: `sha${i}`,
        size: 100,
        type: 'entry',
        name: `file${i}.md`,
      }));

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ default_paging_num: 30 })
        .mockResolvedValueOnce(
          Array.from({ length: 30 }, (_, i) => ({
            path: `file${i}.md`,
            content: 'dGVzdA==',
            encoding: 'base64',
          })),
        )
        .mockResolvedValueOnce(
          Array.from({ length: 5 }, (_, i) => ({
            path: `file${i + 30}.md`,
            content: 'dGVzdA==',
            encoding: 'base64',
          })),
        );

      vi.mocked(decodeBase64).mockResolvedValue('test');

      const result = await fetchFileContents(fetchingFiles);

      expect(fetchAPI).toHaveBeenCalledTimes(3); // 1 for settings + 2 for batches
      expect(Object.keys(result)).toHaveLength(35);
    });

    test('should filter out asset files', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'file1.md', sha: 'abc123', size: 100, type: 'entry', name: 'file1.md' },
        // @ts-ignore - Type compatibility in test
        { path: 'image.jpg', sha: 'def456', size: 200, type: 'asset', name: 'image.jpg' },
      ];

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ default_paging_num: 30 })
        .mockResolvedValueOnce([{ path: 'file1.md', content: 'dGVzdA==', encoding: 'base64' }]);

      vi.mocked(decodeBase64).mockResolvedValue('test');

      await fetchFileContents(fetchingFiles);

      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/test-owner/test-repo/file-contents?ref=main',
        {
          method: 'POST',
          body: { files: ['file1.md'] }, // only entry files
        },
      );
    });

    test('should match the results to the files by identifier, not by position', async () => {
      // An asset sits between the entry and the config file, but the request skips it, so a result
      // can’t be matched to a file by its position in the list
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'content/a.md', sha: 'sha1', size: 10, type: 'entry', name: 'a.md' },
        // @ts-ignore - Type compatibility in test
        { path: 'static/img.png', sha: 'sha2', size: 20, type: 'asset', name: 'img.png' },
        // @ts-ignore - Type compatibility in test
        { path: '.gitattributes', sha: 'sha3', size: 30, type: 'config', name: '.gitattributes' },
      ];

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ default_paging_num: 30 })
        .mockResolvedValueOnce([
          { path: 'content/a.md', content: 'QQ==', encoding: 'base64' },
          { path: '.gitattributes', content: 'Qg==', encoding: 'base64' },
        ]);

      vi.mocked(decodeBase64).mockImplementation(async (content) =>
        content === 'QQ==' ? 'entry text' : 'config text',
      );

      const result = await fetchFileContents(fetchingFiles);

      expect(result['content/a.md'].text).toBe('entry text');
      expect(result['.gitattributes'].text).toBe('config text');
      // The asset’s content was never requested, so it gets none
      expect(result['static/img.png'].text).toBe('');
    });

    test('should read an oversized blob from the raw endpoint', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'content/small.md', sha: 'sha1', size: 100, type: 'entry', name: 'small.md' },
        // @ts-ignore - Type compatibility in test
        { path: 'content/large.md', sha: 'sha2', size: 2000, type: 'entry', name: 'large.md' },
      ];

      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        if (path === '/settings/api') {
          return { default_paging_num: 30, default_max_blob_size: 1000 };
        }

        if (path.startsWith('/repos/test-owner/test-repo/raw/')) {
          return 'Complete content of large.md';
        }

        return [{ path: 'content/small.md', content: 'QQ==', encoding: 'base64' }];
      });

      vi.mocked(decodeBase64).mockResolvedValue('Content of small.md');

      const result = await fetchFileContents(fetchingFiles);

      // Only the file within the limit is requested in bulk
      expect(fetchAPI).toHaveBeenCalledWith('/repos/test-owner/test-repo/file-contents?ref=main', {
        method: 'POST',
        body: { files: ['content/small.md'] },
      });

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/raw/content/large.md?ref=main',
        { responseType: 'text' },
      );

      expect(result['content/small.md'].text).toBe('Content of small.md');
      expect(result['content/large.md']).toEqual({
        sha: 'sha2',
        size: 2000,
        text: 'Complete content of large.md',
        meta: {},
      });
      expect(progressValues).toContain(100);
    });

    test('should read the files at the commit the file list comes from', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'content/small.md', sha: 'sha1', size: 100, type: 'entry', name: 'small.md' },
        // @ts-ignore - Type compatibility in test
        { path: 'content/large.md', sha: 'sha2', size: 2000, type: 'entry', name: 'large.md' },
      ];

      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        if (path === '/settings/api') {
          return { default_max_blob_size: 1000 };
        }

        return path.includes('/raw/') ? 'Content' : [];
      });

      await fetchFileContents(fetchingFiles, 'last-commit-sha');

      // Not at the tip of the branch, which may hold another version of a file by now, whose text
      // would then be cached under the blob SHA from the file list
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/file-contents?ref=last-commit-sha',
        { method: 'POST', body: { files: ['content/small.md'] } },
      );
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/raw/content/large.md?ref=last-commit-sha',
        { responseType: 'text' },
      );
    });

    test('should read an oversized blob at the commit on Forgejo too', async () => {
      vi.mocked(instance).isForgejo = true;

      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'content/large.md', sha: 'sha2', size: 2000, type: 'entry', name: 'large.md' },
      ];

      vi.mocked(fetchAPI).mockImplementation(async (path) =>
        path === '/settings/api' ? { default_max_blob_size: 1000 } : 'Content',
      );

      const result = await fetchFileContents(fetchingFiles, 'last-commit-sha');

      // The raw endpoint goes by path, unlike the bulk one Forgejo reads by blob SHA
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/raw/content/large.md?ref=last-commit-sha',
        { responseType: 'text' },
      );
      expect(result['content/large.md'].text).toBe('Content');
    });

    test('should encode the path of an oversized blob segment by segment', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'content/c#/a?b.md', sha: 'sha1', size: 2000, type: 'entry', name: 'a?b.md' },
      ];

      vi.mocked(fetchAPI).mockImplementation(async (path) =>
        path === '/settings/api' ? { default_max_blob_size: 1000 } : 'Content',
      );

      await fetchFileContents(fetchingFiles);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/raw/content/c%23/a%3Fb.md?ref=main',
        { responseType: 'text' },
      );
    });

    test('should keep a batch within the item limit the instance reports', async () => {
      /** @type {BaseFileListItem[]} */
      // @ts-ignore - Type compatibility in test
      const fetchingFiles = Array.from({ length: 6 }, (_, i) => ({
        path: `file${i}.md`,
        sha: `sha${i}`,
        size: 100,
        type: 'entry',
        name: `file${i}.md`,
      }));

      // An instance can be configured to page more items than it will actually return
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ default_paging_num: 30, max_response_items: 4 })
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      await fetchFileContents(fetchingFiles);

      expect(vi.mocked(fetchAPI).mock.calls[1][1]?.body).toEqual({
        files: ['file0.md', 'file1.md', 'file2.md', 'file3.md'],
      });
      expect(vi.mocked(fetchAPI).mock.calls[2][1]?.body).toEqual({
        files: ['file4.md', 'file5.md'],
      });
    });

    test('should keep a batch within the combined response size', async () => {
      /** @type {BaseFileListItem[]} */
      // @ts-ignore - Type compatibility in test
      const fetchingFiles = Array.from({ length: 3 }, (_, i) => ({
        path: `file${i}.md`,
        sha: `sha${i}`,
        size: 300,
        type: 'entry',
        name: `file${i}.md`,
      }));

      // Base64 turns each 300-byte file into 400 bytes, so only two fit in one response
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          default_paging_num: 30,
          default_max_blob_size: 1000,
          default_max_response_size: 1000,
        })
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      await fetchFileContents(fetchingFiles);

      expect(vi.mocked(fetchAPI).mock.calls[1][1]?.body).toEqual({
        files: ['file0.md', 'file1.md'],
      });
      expect(vi.mocked(fetchAPI).mock.calls[2][1]?.body).toEqual({ files: ['file2.md'] });
    });

    test('should skip the bulk request when every file is oversized', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'content/large.md', sha: 'sha1', size: 2000, type: 'entry', name: 'large.md' },
      ];

      vi.mocked(fetchAPI).mockImplementation(async (path) =>
        path === '/settings/api'
          ? { default_paging_num: 30, default_max_blob_size: 1000 }
          : 'Complete content',
      );

      const result = await fetchFileContents(fetchingFiles);

      // The settings request and the raw one, with no bulk request in between
      expect(fetchAPI).toHaveBeenCalledTimes(2);
      expect(result['content/large.md'].text).toBe('Complete content');
    });

    test('should return empty object when no files to fetch', async () => {
      /** @type {BaseFileListItem[]} */
      const fetchingFiles = [
        // @ts-ignore - Type compatibility in test
        { path: 'image.jpg', sha: 'def456', size: 200, type: 'asset', name: 'image.jpg' },
      ];

      const result = await fetchFileContents(fetchingFiles);

      expect(result).toEqual({});
      expect(fetchAPI).not.toHaveBeenCalled();
    });
  });

  describe('fetchFiles', () => {
    /**
     * Get the access check handed to the shared fetch function by the last `fetchFiles()` call.
     * @returns {() => Promise<void>} Access check.
     */
    const getCheckAccess = () =>
      /** @type {() => Promise<void>} */ (
        vi.mocked(fetchAndParseFiles).mock.calls[0][0].checkAccess
      );

    test('should orchestrate the complete file fetching process', async () => {
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      // The checks are handed over so they can run alongside the branch and commit requests
      expect(fetchAndParseFiles).toHaveBeenCalledWith({
        repository,
        checkAccess: expect.any(Function),
        checkBranchAccess,
        fetchDefaultBranchName,
        fetchLastCommit,
        fetchFileList,
        fetchFileContents,
      });
    });

    test('should check the instance version and the repository access at the same time', async () => {
      const { promise, resolve } = Promise.withResolvers();

      vi.mocked(checkInstanceVersion).mockReturnValue(/** @type {Promise<void>} */ (promise));
      vi.mocked(checkRepositoryAccess).mockResolvedValue();
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      const checking = getCheckAccess()();

      // The repository is checked while the version check is still in flight
      expect(checkRepositoryAccess).toHaveBeenCalled();
      resolve(undefined);
      await expect(checking).resolves.toBeUndefined();
    });

    test('should only check the instance version with Sveltia CMS Additions', async () => {
      vi.mocked(isAdditionsEnabled).mockReturnValue(true);
      vi.mocked(checkInstanceVersion).mockResolvedValue();
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();
      await getCheckAccess()();

      // A viewer’s token belongs to a bot account that can only read, and the service decides who
      // can use the repository
      expect(checkInstanceVersion).toHaveBeenCalled();
      expect(checkRepositoryAccess).not.toHaveBeenCalled();
      vi.mocked(isAdditionsEnabled).mockReturnValue(false);
    });

    test('should set up Open Authoring instead of the plain access check when configured', async () => {
      vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
      vi.mocked(checkInstanceVersion).mockResolvedValue();
      vi.mocked(initOpenAuthoring).mockResolvedValue();
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      // The version check comes first, because the set-up asks the instance for what only a
      // supported version offers. The repository is read through the fork set-up, so no separate
      // access check is handed over
      expect(checkInstanceVersion).toHaveBeenCalledBefore(vi.mocked(initOpenAuthoring));
      expect(checkRepositoryAccess).not.toHaveBeenCalled();
      expect(vi.mocked(fetchAndParseFiles).mock.calls[0][0].checkAccess).toBeUndefined();
    });

    test('should set the fork up once, however often the files are fetched', async () => {
      vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
      vi.mocked(checkInstanceVersion).mockResolvedValue();
      vi.mocked(initOpenAuthoring).mockImplementation(async () => {
        openAuthoringInitialized.current = true;
      });
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();
      await fetchFiles();

      // Setting it up again would reset the fork state a workflow commit may be relying on
      expect(initOpenAuthoring).toHaveBeenCalledTimes(1);
    });

    test('should leave the branch check out for a contributor', async () => {
      vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
      vi.mocked(checkInstanceVersion).mockResolvedValue();
      vi.mocked(initOpenAuthoring).mockImplementation(async () => {
        forkedRepository.current = { owner: 'me', repo: 'repo' };
      });
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      // Their changes go to their fork, so the branch they can’t push to doesn’t matter
      expect(vi.mocked(fetchAndParseFiles).mock.calls[0][0].checkBranchAccess).toBeUndefined();
    });

    test('should report an unsupported instance before a repository access error', async () => {
      vi.mocked(checkInstanceVersion).mockRejectedValue(new Error('Version check failed'));
      vi.mocked(checkRepositoryAccess).mockRejectedValue(new Error('Access denied'));
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      await expect(getCheckAccess()()).rejects.toThrow('Version check failed');
    });

    test('should handle errors from repository access check', async () => {
      vi.mocked(checkInstanceVersion).mockResolvedValue();

      const error = new Error('Access denied');

      vi.mocked(checkRepositoryAccess).mockRejectedValue(error);
      vi.mocked(fetchAndParseFiles).mockResolvedValue();

      await fetchFiles();

      await expect(getCheckAccess()()).rejects.toThrow('Access denied');
    });
  });

  describe('branch name encoding', () => {
    // Left as is, `#` would start a fragment and cut the request URL short
    const branch = 'release#1';

    /**
     * Run the given function with the configured branch replaced.
     * @param {() => Promise<any>} fn Function to run.
     */
    const withBranch = async (fn) => {
      repository.branch = branch;

      try {
        await fn();
      } finally {
        repository.branch = 'main';
      }
    };

    test('encodes the branch in the file list request', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ tree: [], truncated: false });

      await withBranch(() => fetchFileList());

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/git/trees/release%231?recursive=1&page=1',
      );
    });

    test('encodes the branch in the bulk file contents request', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ default_paging_num: 30 })
        .mockResolvedValueOnce([]);

      await withBranch(() =>
        fetchFileContents([
          // @ts-ignore - Type compatibility in test
          { path: 'file1.md', sha: 'abc123', size: 100, type: 'entry', name: 'file1.md' },
        ]),
      );

      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        '/repos/test-owner/test-repo/file-contents?ref=release%231',
        { method: 'POST', body: { files: ['file1.md'] } },
      );
    });

    test('encodes the branch in the media request', async () => {
      vi.mocked(fetchAPI).mockResolvedValue(new Blob([]));

      await withBranch(() =>
        fetchBlob(/** @type {any} */ ({ path: 'images/photo.jpg', name: 'photo.jpg' })),
      );

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/media/release%231/images/photo.jpg',
        { responseType: 'blob' },
      );
    });
  });

  describe('fetchBlob', () => {
    test('should fetch asset blob from API', async () => {
      /** @type {Asset} */
      const mockAsset = {
        path: 'images/photo.jpg',
        sha: 'abc123',
        size: 1024,
        name: 'photo.jpg',
        kind: 'image',
        // @ts-ignore - Type compatibility in test
        folder: 'images',
      };

      const mockBlob = new Blob(['binary data'], { type: 'image/jpeg' });

      vi.mocked(fetchAPI).mockResolvedValue(mockBlob);

      const result = await fetchBlob(mockAsset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/media/main/images/photo.jpg',
        { responseType: 'blob' },
      );
      expect(result).toBe(mockBlob);
    });

    test('should handle assets with special characters in path', async () => {
      /** @type {Asset} */
      const mockAsset = {
        path: 'images/photo with spaces & symbols.jpg',
        sha: 'abc123',
        size: 1024,
        name: 'photo with spaces & symbols.jpg',
        kind: 'image',
        // @ts-ignore - Type compatibility in test
        folder: 'images',
      };

      const mockBlob = new Blob(['binary data'], { type: 'image/jpeg' });

      vi.mocked(fetchAPI).mockResolvedValue(mockBlob);

      await fetchBlob(mockAsset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/media/main/images/photo%20with%20spaces%20%26%20symbols.jpg',
        { responseType: 'blob' },
      );
    });

    test('should encode characters that would otherwise end the path', async () => {
      /** @type {Asset} */
      const mockAsset = {
        path: 'images/photo #1?.jpg',
        sha: 'abc123',
        size: 1024,
        name: 'photo #1?.jpg',
        kind: 'image',
        // @ts-ignore - Type compatibility in test
        folder: 'images',
      };

      vi.mocked(fetchAPI).mockResolvedValue(new Blob([]));

      await fetchBlob(mockAsset);

      // Left as is, `#` would start a fragment and `?` a query, cutting the path short
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/media/main/images/photo%20%231%3F.jpg',
        { responseType: 'blob' },
      );
    });

    test('should read a contributor’s unpublished asset from their fork', async () => {
      forkedRepository.current = { owner: 'me', repo: 'fork' };
      vi.mocked(fetchAPI).mockResolvedValue(new Blob(['binary data']));

      await fetchBlob(
        /** @type {any} */ ({
          path: 'images/photo.jpg',
          workflow: { branch: 'cms/me/fork/posts/hello' },
        }),
      );

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/me/fork/media/cms/me/fork/posts/hello/images/photo.jpg',
        { responseType: 'blob' },
      );
    });

    test('should read the asset of a contributor’s pull request from their fork', async () => {
      vi.mocked(fetchAPI).mockResolvedValue(new Blob(['binary data']));

      await fetchBlob(
        /** @type {any} */ ({
          path: 'images/photo.jpg',
          workflow: { branch: 'alice/website:cms/alice/website/posts/hello' },
        }),
      );

      // The branch goes by its own name in the fork
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/alice/website/media/cms/alice/website/posts/hello/images/photo.jpg',
        { responseType: 'blob' },
      );
    });

    test('should read an unpublished asset from its workflow branch', async () => {
      /** @type {Asset} */
      const mockAsset = {
        path: 'images/photo.jpg',
        sha: 'abc123',
        size: 1024,
        name: 'photo.jpg',
        kind: 'image',
        // @ts-ignore - Type compatibility in test
        folder: 'images',
        workflow: { branch: 'cms/posts/hello' },
      };

      vi.mocked(fetchAPI).mockResolvedValue(new Blob(['binary data']));

      await fetchBlob(mockAsset);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/media/cms/posts/hello/images/photo.jpg',
        { responseType: 'blob' },
      );
    });
  });

  describe('fetchFileText', () => {
    beforeEach(() => {
      vi.mocked(isOpenAuthoringConfigured).mockReturnValue(false);
      vi.mocked(checkRepositoryAccess).mockResolvedValue();
      vi.mocked(checkInstanceVersion).mockResolvedValue();
    });

    test('reads a file on the configured branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue('app_title: Acme');

      await expect(fetchFileText('.sveltia/my config.yml')).resolves.toBe('app_title: Acme');
      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/raw/.sveltia/my%20config.yml?ref=main',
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
        '/repos/test-owner/test-repo/raw/cms.yml?ref=develop',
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

      const prefix = '/repos/test-owner/test-repo/raw';

      await expect(
        fetchFilesAtCommit('abc123', ['content/b.md', 'content/gone.md', 'content/my a.md']),
      ).resolves.toEqual([
        `Text of ${prefix}/content/b.md?ref=abc123`,
        // Missing at the commit
        undefined,
        `Text of ${prefix}/content/my%20a.md?ref=abc123`,
      ]);
      expect(fetchAPI).toHaveBeenCalledTimes(3);
      expect(fetchAPI).toHaveBeenCalledWith(`${prefix}/content/b.md?ref=abc123`, {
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

    test('reads a commit of a workflow branch from the repository holding it', async () => {
      vi.mocked(fetchAPI).mockResolvedValue('text');

      await fetchFilesAtCommit('abc123', ['content/a.md'], { branch: 'acme/site:cms/a' });

      expect(vi.mocked(fetchAPI).mock.calls[0][0]).toContain('/repos/acme/site/');
    });
  });
});
