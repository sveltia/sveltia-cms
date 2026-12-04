import { describe, expect, it } from 'vitest';

import { buildRequestUrl, parseBlobResults } from './azure-blob-storage-api';

describe('integrations/media-libraries/cloud/azure-blob-storage-api', () => {
  const accountName = 'mystorageaccount';
  const container = 'media';
  const token = 'sv=2024-11-04&ss=b&srt=o&sp=rwlac&se=2030-01-01T00%3A00%3A00Z&sig=ab%2Bcd%2F12%3D';
  const containerURL = `https://${accountName}.blob.core.windows.net/${container}`;
  const config = { account_name: accountName, container };

  describe('buildRequestUrl', () => {
    it('should append the SAS token as given', () => {
      expect(buildRequestUrl({ url: containerURL, token })).toBe(`${containerURL}?${token}`);
    });

    it('should strip a leading question mark or ampersand from the token', () => {
      expect(buildRequestUrl({ url: containerURL, token: `?${token}` })).toBe(
        `${containerURL}?${token}`,
      );
      expect(buildRequestUrl({ url: containerURL, token: `&${token}` })).toBe(
        `${containerURL}?${token}`,
      );
    });

    it('should prepend any extra query parameters', () => {
      const searchParams = new URLSearchParams({ restype: 'container', comp: 'list' });

      expect(buildRequestUrl({ url: containerURL, token, searchParams })).toBe(
        `${containerURL}?restype=container&comp=list&${token}`,
      );
    });
  });

  describe('parseBlobResults', () => {
    it('should convert blobs to assets', () => {
      const [asset] = parseBlobResults(
        [
          {
            Name: 'photo.jpg',
            Properties: {
              'Last-Modified': 'Mon, 01 Jan 2024 00:00:00 GMT',
              'Content-Length': '1024',
              'Content-Type': 'image/jpeg',
            },
          },
        ],
        config,
        token,
      );

      expect(asset).toEqual({
        id: 'photo.jpg',
        description: 'photo.jpg',
        previewURL: `${containerURL}/photo.jpg?${token}`,
        downloadURL: `${containerURL}/photo.jpg`,
        fileName: 'photo.jpg',
        lastModified: new Date('Mon, 01 Jan 2024 00:00:00 GMT'),
        size: 1024,
        kind: 'image',
      });
    });

    it('should omit the last modified date and size when not returned', () => {
      const [asset] = parseBlobResults([{ Name: 'photo.jpg' }], config, token);

      expect(asset.lastModified).toBeUndefined();
      expect(asset.size).toBeUndefined();
    });

    it('should use the public URL for the download and preview URLs', () => {
      const [asset] = parseBlobResults(
        [{ Name: 'photo.jpg' }],
        {
          ...config,
          public_url: 'https://cdn.example.com/',
        },
        token,
      );

      expect(asset.downloadURL).toBe('https://cdn.example.com/photo.jpg');
      expect(asset.previewURL).toBe('https://cdn.example.com/photo.jpg');
    });

    it('should strip the configured prefix from the description', () => {
      const [asset] = parseBlobResults(
        [{ Name: 'uploads/photo.jpg' }],
        { ...config, prefix: 'uploads/' },
        token,
      );

      expect(asset.description).toBe('photo.jpg');
      expect(asset.fileName).toBe('photo.jpg');
      expect(asset.id).toBe('uploads/photo.jpg');
    });

    it('should keep the description as is when it doesn’t start with the prefix', () => {
      const [asset] = parseBlobResults(
        [{ Name: 'other/photo.jpg' }],
        { ...config, prefix: 'uploads/' },
        token,
      );

      expect(asset.description).toBe('other/photo.jpg');
    });

    it('should fall back to the blob name when it has no file name', () => {
      const [asset] = parseBlobResults([{ Name: '/' }], config, token);

      expect(asset.fileName).toBe('/');
    });

    it('should percent-encode the blob name while keeping path separators', () => {
      const [asset] = parseBlobResults([{ Name: 'my photos/a&b.jpg' }], config, token);

      expect(asset.downloadURL).toBe(`${containerURL}/my%20photos/a%26b.jpg`);
      expect(asset.fileName).toBe('a&b.jpg');
    });
  });
});
