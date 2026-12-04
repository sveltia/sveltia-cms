import { describe, expect, it } from 'vitest';

import { buildObjectUrl, isS3ObjectUrl } from './urls';

describe('integrations/media-libraries/cloud/s3/urls', () => {
  describe('buildObjectUrl', () => {
    it('should build virtual-hosted-style URL for Amazon S3', () => {
      const url = buildObjectUrl({
        bucket: 'my-bucket',
        key: 'path/to/file.jpg',
        region: 'us-east-1',
        forcePathStyle: false,
      });

      expect(url).toBe('https://my-bucket.s3.us-east-1.amazonaws.com/path/to/file.jpg');
    });

    it('should build path-style URL when forced', () => {
      const url = buildObjectUrl({
        bucket: 'my-bucket',
        key: 'path/to/file.jpg',
        region: 'us-west-2',
        forcePathStyle: true,
      });

      expect(url).toBe('https://s3.us-west-2.amazonaws.com/my-bucket/path/to/file.jpg');
    });

    it('should use custom endpoint when provided', () => {
      const url = buildObjectUrl({
        bucket: 'my-bucket',
        key: 'path/to/file.jpg',
        endpoint: 'https://custom.endpoint.com',
      });

      expect(url).toBe('https://custom.endpoint.com/my-bucket/path/to/file.jpg');
    });

    it('should use publicUrl when provided, ignoring endpoint and region', () => {
      const url = buildObjectUrl({
        bucket: 'my-bucket',
        key: 'path/to/file.jpg',
        endpoint: 'https://custom.endpoint.com',
        region: 'us-east-1',
        publicUrl: 'https://pub-abc123.r2.dev',
      });

      expect(url).toBe('https://pub-abc123.r2.dev/path/to/file.jpg');
    });

    it('should strip trailing slashes from publicUrl and endpoint', () => {
      expect(
        buildObjectUrl({
          bucket: 'my-bucket',
          key: 'file.jpg',
          publicUrl: 'https://cdn.example.com/',
        }),
      ).toBe('https://cdn.example.com/file.jpg');
      expect(
        buildObjectUrl({
          bucket: 'my-bucket',
          key: 'file.jpg',
          endpoint: 'https://custom.endpoint.com//',
        }),
      ).toBe('https://custom.endpoint.com/my-bucket/file.jpg');
    });
  });

  describe('isS3ObjectUrl', () => {
    it('should match the public URL and the API endpoint of the bucket', () => {
      const config = {
        access_key_id: 'AKIA',
        bucket: 'my-bucket',
        region: 'us-east-1',
        public_url: 'https://cdn.example.com',
      };

      expect(isS3ObjectUrl(config, 'https://cdn.example.com/images/a.jpg')).toBe(true);
      expect(isS3ObjectUrl(config, 'https://my-bucket.s3.us-east-1.amazonaws.com/a.jpg')).toBe(
        true,
      );
      expect(isS3ObjectUrl(config, 'https://other-bucket.s3.us-east-1.amazonaws.com/a.jpg')).toBe(
        false,
      );
      expect(isS3ObjectUrl(config, 'https://example.com/a.jpg')).toBe(false);
    });
  });
});
