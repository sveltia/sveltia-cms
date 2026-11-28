import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchBlobText, requestBlob } from '$lib/services/backends/git/github/blobs';
import { fetchAPI } from '$lib/services/backends/git/shared/api';

vi.mock('$lib/services/backends/git/shared/api');

describe('GitHub blobs service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('fetchBlobText', () => {
    test('retrieves the blob content with the REST API', async () => {
      vi.mocked(fetchAPI).mockResolvedValue('Full content');

      const result = await fetchBlobText({ owner: 'test-owner', repo: 'test-repo', sha: 'sha1' });

      expect(fetchAPI).toHaveBeenCalledWith('/repos/test-owner/test-repo/git/blobs/sha1', {
        headers: { Accept: 'application/vnd.github.raw' },
        responseType: 'text',
      });
      expect(result).toBe('Full content');
    });
  });

  describe('requestBlob', () => {
    test('hands the raw response back', async () => {
      const response = new Response('bytes');

      vi.mocked(fetchAPI).mockResolvedValue(response);

      const result = await requestBlob({
        owner: 'test-owner',
        repo: 'test-repo',
        sha: 'sha1',
        responseType: 'raw',
      });

      expect(fetchAPI).toHaveBeenCalledWith('/repos/test-owner/test-repo/git/blobs/sha1', {
        headers: { Accept: 'application/vnd.github.raw' },
        responseType: 'raw',
      });
      expect(result).toBe(response);
    });
  });
});
