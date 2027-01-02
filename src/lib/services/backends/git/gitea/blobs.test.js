import { describe, expect, test, vi } from 'vitest';

import {
  fetchBlobText,
  getRawFilePath,
  requestRawBlob,
} from '$lib/services/backends/git/gitea/blobs';
import { fetchAPI } from '$lib/services/backends/git/shared/api';

vi.mock('$lib/services/backends/git/shared/api', () => ({
  fetchAPI: vi.fn(),
}));

describe('Gitea blobs service', () => {
  describe('getRawFilePath', () => {
    test('encodes the repository, each path segment and the ref', () => {
      expect(
        getRawFilePath({
          owner: 'my org',
          repo: 'my#repo',
          path: 'content/posts/a b?c#d.md',
          ref: 'cms/posts/a&b',
        }),
      ).toBe(
        '/repos/my%20org/my%23repo/raw/content/posts/a%20b%3Fc%23d.md?ref=cms%2Fposts%2Fa%26b',
      );
    });
  });

  describe('requestRawBlob', () => {
    test('reads the file as a blob', async () => {
      const blob = new Blob(['# Hello']);

      vi.mocked(fetchAPI).mockResolvedValue(blob);

      await expect(
        requestRawBlob({ owner: 'alice', repo: 'website', path: 'a b.md', ref: 'abc123' }),
      ).resolves.toBe(blob);
      expect(fetchAPI).toHaveBeenCalledWith('/repos/alice/website/raw/a%20b.md?ref=abc123', {
        responseType: 'blob',
      });
    });
  });

  describe('fetchBlobText', () => {
    const repoPath = { owner: 'alice', repo: 'website' };

    test('reads the text by the blob SHA', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({
        content: new TextEncoder().encode('# Café').toBase64(),
        size: 7,
      });

      await expect(fetchBlobText('abc123', repoPath)).resolves.toBe('# Café');
      expect(fetchAPI).toHaveBeenCalledWith('/repos/alice/website/git/blobs/abc123');
    });

    test.each(['', null])('takes an empty file as such when its content is %o', async (content) => {
      vi.mocked(fetchAPI).mockResolvedValue({ content, size: 0 });

      await expect(fetchBlobText('abc123', repoPath)).resolves.toBe('');
    });

    test('throws when the instance leaves out the content', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ content: '', size: 20000000 });

      await expect(fetchBlobText('abc123', repoPath)).rejects.toThrow('too large');
    });
  });
});
