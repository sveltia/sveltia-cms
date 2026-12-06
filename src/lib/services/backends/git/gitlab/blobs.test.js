import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  BLOB_CONCURRENCY,
  fetchBlobBatch,
  fetchBlobNodes,
  fetchBlobs,
  fetchTruncatedBlobs,
  SELF_HOSTED_BLOB_CONCURRENCY,
} from '$lib/services/backends/git/gitlab/blobs';
import { repository } from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';

vi.mock('$lib/services/backends/git/gitlab/repository');
vi.mock('$lib/services/backends/git/shared/api');

describe('GitLab blobs service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(repository).isSelfHosted = false;
  });

  describe('fetchBlobBatch', () => {
    /**
     * Create a GraphQL response holding a node for each of the given paths.
     * @param {string[]} paths File paths.
     * @returns {any} Response.
     */
    const createResponse = (paths) => ({
      project: {
        repository: { blobs: { nodes: paths.map((path) => ({ path, rawTextBlob: path })) } },
      },
    });

    /**
     * Mock the API, rejecting any batch larger than the given number of paths, as the API does when
     * the blobs in a request add up to more than 20 MB.
     * @param {number} maxPaths Largest batch the mock accepts.
     */
    const mockSizeLimit = (maxPaths) => {
      vi.mocked(fetchGraphQL).mockImplementation(async (_query, variables) => {
        const currentPaths = /** @type {string[]} */ (variables?.paths);

        if (currentPaths.length > maxPaths) {
          throw new Error('Server responded with an error');
        }

        return createResponse(currentPaths);
      });
    };

    test('returns the nodes of a batch that fits', async () => {
      const paths = ['file0.md', 'file1.md'];

      vi.mocked(fetchGraphQL).mockResolvedValue(createResponse(paths));

      const result = await fetchBlobBatch(paths, 'query { blobs }', { branch: 'main' });

      expect(fetchGraphQL).toHaveBeenCalledOnce();
      expect(fetchGraphQL).toHaveBeenCalledWith('query { blobs }', { branch: 'main', paths });
      expect(result).toEqual([
        { path: 'file0.md', rawTextBlob: 'file0.md' },
        { path: 'file1.md', rawTextBlob: 'file1.md' },
      ]);
    });

    test('splits an oversized batch in half and keeps the order of the paths', async () => {
      const paths = ['file0.md', 'file1.md', 'file2.md'];

      mockSizeLimit(2);

      const result = await fetchBlobBatch(paths, 'query { blobs }');

      // The failed request, then one for each half
      expect(fetchGraphQL).toHaveBeenCalledTimes(3);
      expect(vi.mocked(fetchGraphQL).mock.calls[1][1]?.paths).toEqual(['file0.md', 'file1.md']);
      expect(vi.mocked(fetchGraphQL).mock.calls[2][1]?.paths).toEqual(['file2.md']);
      expect(result.map(({ path }) => path)).toEqual(paths);
    });

    test('splits repeatedly until every batch is accepted', async () => {
      const paths = Array.from({ length: 8 }, (_, i) => `file${i}.md`);

      // Only a single blob is small enough, which is the size the API always accepts
      mockSizeLimit(1);

      const result = await fetchBlobBatch(paths, 'query { blobs }');

      expect(result.map(({ path }) => path)).toEqual(paths);
    });

    test('throws when a single path fails, with nothing left to split', async () => {
      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Server responded with an error'));

      await expect(fetchBlobBatch(['file0.md'], 'query { blobs }')).rejects.toThrow(
        'Server responded with an error',
      );

      expect(fetchGraphQL).toHaveBeenCalledOnce();
    });

    test('gives up quickly on an error that has nothing to do with the size', async () => {
      const paths = Array.from({ length: 100 }, (_, i) => `file${i}.md`);

      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Unauthorized'));

      await expect(fetchBlobBatch(paths, 'query { blobs }')).rejects.toThrow('Unauthorized');

      // Halving 100 paths reaches a single one in seven steps, and the other half of a failed batch
      // is never requested, so the list isn’t retried path by path
      expect(fetchGraphQL).toHaveBeenCalledTimes(8);
    });

    test('reports a malformed response as is instead of retrying it', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({});

      await expect(fetchBlobBatch(['file0.md', 'file1.md'], 'query { blobs }')).rejects.toThrow(
        TypeError,
      );

      expect(fetchGraphQL).toHaveBeenCalledOnce();
    });
  });

  describe('fetchBlobs', () => {
    test('returns empty object without API call when paths are empty', async () => {
      const paths = /** @type {any[]} */ ([]);
      const query = 'query { test }';
      const result = await fetchBlobs(paths, query);

      expect(fetchGraphQL).not.toHaveBeenCalled();
      expect(result).toEqual({});
    });

    test('fetches blobs in batches of 100 for non-self-hosted and returns Record mapping paths to blobs', async () => {
      vi.mocked(repository).isSelfHosted = false;

      const paths = Array.from({ length: 250 }, (_, i) => `file${i}.md`);
      const query = 'query { blobs { nodes { rawTextBlob } } }';

      const mockResponse1 = {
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

      const mockResponse2 = {
        project: {
          repository: {
            blobs: {
              nodes: Array.from({ length: 100 }, (_, i) => ({
                path: `file${i + 100}.md`,
                rawTextBlob: `content${i + 100}`,
              })),
            },
          },
        },
      };

      const mockResponse3 = {
        project: {
          repository: {
            blobs: {
              nodes: Array.from({ length: 50 }, (_, i) => ({
                path: `file${i + 200}.md`,
                rawTextBlob: `content${i + 200}`,
              })),
            },
          },
        },
      };

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(mockResponse1)
        .mockResolvedValueOnce(mockResponse2)
        .mockResolvedValueOnce(mockResponse3);

      const result = await fetchBlobs(paths, query);

      expect(fetchGraphQL).toHaveBeenCalledTimes(3);
      expect(Object.keys(result)).toHaveLength(250);
      expect(vi.mocked(fetchGraphQL).mock.calls[0][1]).toBeDefined();
      expect(vi.mocked(fetchGraphQL).mock.calls[0][1]?.paths).toHaveLength(100);
      expect(vi.mocked(fetchGraphQL).mock.calls[1][1]).toBeDefined();
      expect(vi.mocked(fetchGraphQL).mock.calls[1][1]?.paths).toHaveLength(100);
      expect(vi.mocked(fetchGraphQL).mock.calls[2][1]).toBeDefined();
      expect(vi.mocked(fetchGraphQL).mock.calls[2][1]?.paths).toHaveLength(50);
      expect(result['file0.md']).toEqual({ path: 'file0.md', rawTextBlob: 'content0' });
      expect(result['file249.md']).toEqual({ path: 'file249.md', rawTextBlob: 'content249' });
    });

    test('fetches blobs in batches of 20 for self-hosted instances', async () => {
      vi.mocked(repository).isSelfHosted = true;

      const paths = Array.from({ length: 50 }, (_, i) => `file${i}.md`);
      const query = 'query { blobs { nodes { rawTextBlob } } }';

      const mockResponse1 = {
        project: {
          repository: {
            blobs: {
              nodes: Array.from({ length: 20 }, (_, i) => ({
                path: `file${i}.md`,
                rawTextBlob: `content${i}`,
              })),
            },
          },
        },
      };

      const mockResponse2 = {
        project: {
          repository: {
            blobs: {
              nodes: Array.from({ length: 20 }, (_, i) => ({
                path: `file${i + 20}.md`,
                rawTextBlob: `content${i + 20}`,
              })),
            },
          },
        },
      };

      const mockResponse3 = {
        project: {
          repository: {
            blobs: {
              nodes: Array.from({ length: 10 }, (_, i) => ({
                path: `file${i + 40}.md`,
                rawTextBlob: `content${i + 40}`,
              })),
            },
          },
        },
      };

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(mockResponse1)
        .mockResolvedValueOnce(mockResponse2)
        .mockResolvedValueOnce(mockResponse3);

      const result = await fetchBlobs(paths, query);

      expect(fetchGraphQL).toHaveBeenCalledTimes(3);
      expect(Object.keys(result)).toHaveLength(50);
      expect(vi.mocked(fetchGraphQL).mock.calls[0][1]).toBeDefined();
      expect(vi.mocked(fetchGraphQL).mock.calls[0][1]?.paths).toHaveLength(20);
      expect(vi.mocked(fetchGraphQL).mock.calls[1][1]).toBeDefined();
      expect(vi.mocked(fetchGraphQL).mock.calls[1][1]?.paths).toHaveLength(20);
      expect(vi.mocked(fetchGraphQL).mock.calls[2][1]).toBeDefined();
      expect(vi.mocked(fetchGraphQL).mock.calls[2][1]?.paths).toHaveLength(10);
      expect(result['file0.md']).toEqual({ path: 'file0.md', rawTextBlob: 'content0' });
      expect(result['file49.md']).toEqual({ path: 'file49.md', rawTextBlob: 'content49' });
    });

    test('fetches all paths in single batch when under 100 and returns Record', async () => {
      vi.mocked(repository).isSelfHosted = false;

      const paths = Array.from({ length: 30 }, (_, i) => `file${i}.md`);
      const query = 'query { blobs { nodes { rawTextBlob } } }';

      const mockResponse = {
        project: {
          repository: {
            blobs: {
              nodes: Array.from({ length: 30 }, (_, i) => ({
                path: `file${i}.md`,
                rawTextBlob: `content${i}`,
              })),
            },
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockResponse);

      const result = await fetchBlobs(paths, query);

      expect(fetchGraphQL).toHaveBeenCalledTimes(1);
      expect(Object.keys(result)).toHaveLength(30);
      expect(vi.mocked(fetchGraphQL).mock.calls[0][1]).toBeDefined();
      expect(vi.mocked(fetchGraphQL).mock.calls[0][1]?.paths).toHaveLength(30);
      expect(result['file0.md']).toEqual({ path: 'file0.md', rawTextBlob: 'content0' });
      expect(result['file29.md']).toEqual({ path: 'file29.md', rawTextBlob: 'content29' });
    });
    test('maps the blobs by path, so a path the API skips doesn’t shift the others', async () => {
      vi.mocked(repository).isSelfHosted = false;

      // `b.md` was deleted by a push made while the files were being loaded, so GitLab leaves it
      // out of the response rather than returning an empty node in its place
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: {
          repository: {
            blobs: {
              nodes: [
                { path: 'a.md', rawTextBlob: 'A' },
                { path: 'c.md', rawTextBlob: 'C' },
              ],
            },
          },
        },
      });

      const result = await fetchBlobs(['a.md', 'b.md', 'c.md'], 'query { test }');

      expect(result['a.md']?.rawTextBlob).toBe('A');
      expect(result['b.md']).toBeUndefined();
      expect(result['c.md']?.rawTextBlob).toBe('C');
    });

    test.each([
      { isSelfHosted: false, batchSize: 100, concurrency: BLOB_CONCURRENCY },
      { isSelfHosted: true, batchSize: 20, concurrency: SELF_HOSTED_BLOB_CONCURRENCY },
    ])(
      'requests up to $concurrency batches at once when self-hosted is $isSelfHosted',
      async ({ isSelfHosted, batchSize, concurrency }) => {
        vi.mocked(repository).isSelfHosted = isSelfHosted;

        const paths = Array.from({ length: batchSize * 10 }, (_, i) => `file${i}.md`);
        let inFlight = 0;
        let maxInFlight = 0;

        vi.mocked(fetchGraphQL).mockImplementation(async (_query, variables) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise((resolve) => {
            setTimeout(resolve, 0);
          });
          inFlight -= 1;

          return {
            project: {
              repository: {
                blobs: {
                  nodes: /** @type {string[]} */ (/** @type {any} */ (variables).paths).map(
                    (path) => ({
                      path,
                      rawTextBlob: path,
                    }),
                  ),
                },
              },
            },
          };
        });

        const nodes = await fetchBlobNodes(paths, 'query { test }');

        expect(fetchGraphQL).toHaveBeenCalledTimes(10);
        expect(maxInFlight).toBe(concurrency);
        expect(nodes.map(({ path }) => path)).toEqual(paths);
      },
    );

    test('keeps the order of the paths when a later batch finishes first', async () => {
      vi.mocked(repository).isSelfHosted = false;

      const paths = Array.from({ length: 150 }, (_, i) => `file${i}.md`);

      vi.mocked(fetchGraphQL).mockImplementation(async (_query, variables) => {
        const batchPaths = /** @type {string[]} */ (/** @type {any} */ (variables).paths);

        // The first batch is the slowest to answer
        await new Promise((resolve) => {
          setTimeout(resolve, batchPaths[0] === 'file0.md' ? 20 : 0);
        });

        return {
          project: {
            repository: {
              blobs: { nodes: batchPaths.map((path) => ({ path, rawTextBlob: path })) },
            },
          },
        };
      });

      const nodes = await fetchBlobNodes(paths, 'query { test }');

      expect(nodes.map(({ path }) => path)).toEqual(paths);
    });

    test('passes the extra variables to every batch', async () => {
      vi.mocked(repository).isSelfHosted = false;

      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { repository: { blobs: { nodes: [] } } },
      });

      await fetchBlobNodes(
        Array.from({ length: 150 }, (_, i) => `file${i}.md`),
        'query { test }',
        { branch: 'cms/posts/foo' },
      );

      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      vi.mocked(fetchGraphQL).mock.calls.forEach(([, variables]) => {
        expect(variables?.branch).toBe('cms/posts/foo');
      });
    });

    test('rejects when a batch fails for a reason other than its size', async () => {
      vi.mocked(repository).isSelfHosted = false;
      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Unauthorized'));

      await expect(fetchBlobNodes(['a.md'], 'query { test }')).rejects.toThrow('Unauthorized');
    });
  });

  describe('fetchTruncatedBlobs', () => {
    test('should fetch the full text of the blobs shorter in bytes than their size', async () => {
      vi.mocked(fetchAPI).mockResolvedValue('full text');

      /** @type {Record<string, any>} */
      const blobs = {
        'complete-ascii.md': { size: '3', rawTextBlob: 'abc' },
        'complete-multibyte.md': { size: '9', rawTextBlob: '日本語' },
        'truncated-multibyte.md': { size: '12', rawTextBlob: '日本語' },
        'truncated-ascii.md': { size: '10', rawTextBlob: 'abc' },
        'binary.png': { size: '100' },
        'no-size.md': { rawTextBlob: 'abc' },
      };

      await fetchTruncatedBlobs(blobs, { ref: 'main', projectId: '42' });

      expect(fetchAPI).toHaveBeenCalledTimes(2);
      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/42/repository/files/truncated-multibyte.md/raw?ref=main',
        { responseType: 'text' },
      );
      expect(blobs['truncated-multibyte.md'].rawTextBlob).toBe('full text');
      expect(blobs['truncated-ascii.md'].rawTextBlob).toBe('full text');
      expect(blobs['complete-multibyte.md'].rawTextBlob).toBe('日本語');
      expect(blobs['complete-ascii.md'].rawTextBlob).toBe('abc');
    });
  });
});
