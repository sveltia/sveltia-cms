import { beforeEach, describe, expect, it, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config/state';

import { s3Operations } from './core';
import { S3CompatibleService } from './service';
import { isS3ObjectUrl } from './urls';

/**
 * @import { S3Config } from '$lib/types/private';
 * @import { S3MediaLibrary } from '$lib/types/public';
 */

vi.mock('$lib/services/config/state', () => ({
  cmsConfig: { current: undefined },
}));

vi.mock('./core', () => ({
  s3Operations: {
    list: vi.fn(),
    browse: vi.fn(),
    search: vi.fn(),
    upload: vi.fn(),
    delete: vi.fn(),
    rename: vi.fn(),
    replace: vi.fn(),
    move: vi.fn(),
    createFolder: vi.fn(),
    deleteFolder: vi.fn(),
  },
}));

vi.mock('./urls', () => ({
  isS3ObjectUrl: vi.fn(() => true),
}));

const {
  list: listS3Objects,
  browse: browseS3Objects,
  search: searchS3Objects,
  upload: uploadToS3,
  delete: deleteS3Objects,
  rename: renameS3Object,
  replace: replaceS3Object,
  move: moveS3Object,
  createFolder: createS3Folder,
  deleteFolder: deleteS3Folder,
} = s3Operations;

describe('integrations/media-libraries/cloud/s3/service', () => {
  const mockAccessKeyId = 'AKIAIOSFODNN7EXAMPLE';
  const mockBucket = 'my-bucket';
  const mockRegion = 'us-east-1';
  const libOptions = { access_key_id: mockAccessKeyId, bucket: mockBucket, region: mockRegion };

  const definition = /** @type {const} */ ({
    serviceId: 'aws_s3',
    serviceLabel: 'Test Service',
    serviceURL: 'https://example.com/',
    developerURL: 'https://example.com/docs',
    apiKeyURL: 'https://example.com/keys',
    apiKeyPattern: /^[A-Za-z0-9]{40}$/,
  });

  const service = new S3CompatibleService(definition);
  const fetchOptions = { kind: undefined, apiKey: 'secret', fieldConfig: undefined };

  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ media_libraries: { aws_s3: libOptions } });
  });

  describe('constructor', () => {
    it('should expose the fixed properties shared by S3-compatible services', () => {
      expect(service).toMatchObject({
        serviceType: 'cloud_storage',
        showServiceLink: true,
        hotlinking: true,
        authType: 'api_key',
        compatibleAPI: 's3',
        ...definition,
      });
    });

    it('should require region by default and use library options as the config', () => {
      expect(service.requiredOption).toBe('region');
      expect(service.resolveConfig(libOptions)).toEqual(libOptions);
    });

    it('should accept a custom required option and config resolver', () => {
      const resolveConfig = vi.fn((options) => ({ ...options, endpoint: 'https://s3.test' }));

      const custom = new S3CompatibleService({
        ...definition,
        requiredOption: 'account_id',
        resolveConfig,
      });

      expect(custom.requiredOption).toBe('account_id');
      expect(custom.resolveConfig(libOptions)).toEqual({
        ...libOptions,
        endpoint: 'https://s3.test',
      });
      expect(resolveConfig).toHaveBeenCalledExactlyOnceWith(libOptions);
    });
  });

  describe('getLibraryOptions', () => {
    it('should return options from media_libraries', () => {
      expect(service.getLibraryOptions()).toEqual(libOptions);
    });

    it('should return options from the given field config', () => {
      const fieldOptions = { ...libOptions, bucket: 'field-bucket' };

      expect(
        service.getLibraryOptions(
          /** @type {any} */ ({ widget: 'image', media_libraries: { aws_s3: fieldOptions } }),
        ),
      ).toEqual(fieldOptions);
    });

    it('should return options from the legacy media_library format', () => {
      cmsConfig.current = /** @type {any} */ ({ media_library: { name: 'aws_s3', ...libOptions } });

      expect(service.getLibraryOptions()).toEqual({ name: 'aws_s3', ...libOptions });
    });

    it('should return false when the library is explicitly disabled', () => {
      cmsConfig.current = /** @type {any} */ ({ media_libraries: { aws_s3: false } });

      expect(service.getLibraryOptions()).toBe(false);
    });

    it('should return undefined when neither media_libraries nor matching media_library exists', () => {
      cmsConfig.current = /** @type {any} */ ({ media_library: { name: 'other_service' } });

      expect(service.getLibraryOptions()).toBeUndefined();
    });

    it('should return undefined when the config is not loaded', () => {
      cmsConfig.current = undefined;

      expect(service.getLibraryOptions()).toBeUndefined();
    });
  });

  describe('isEnabled', () => {
    it('should return true when valid config is present', () => {
      expect(service.isEnabled()).toBe(true);
    });

    it('should return false when config is missing', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(service.isEnabled()).toBe(false);
    });

    it('should return false when access_key_id, bucket or the required option is missing', () => {
      const { access_key_id: accessKeyId, bucket, region } = libOptions;

      cmsConfig.current = /** @type {any} */ ({ media_libraries: { aws_s3: { bucket, region } } });
      expect(service.isEnabled()).toBe(false);

      cmsConfig.current = /** @type {any} */ ({
        media_libraries: { aws_s3: { access_key_id: accessKeyId, region } },
      });
      expect(service.isEnabled()).toBe(false);

      cmsConfig.current = /** @type {any} */ ({
        media_libraries: { aws_s3: { access_key_id: accessKeyId, bucket } },
      });
      expect(service.isEnabled()).toBe(false);
    });

    it('should check the custom required option', () => {
      const custom = new S3CompatibleService({ ...definition, requiredOption: 'account_id' });

      expect(custom.isEnabled()).toBe(false);

      cmsConfig.current = /** @type {any} */ ({
        media_libraries: { aws_s3: { ...libOptions, account_id: 'account' } },
      });
      expect(custom.isEnabled()).toBe(true);
    });

    it('should check the resolved config, so a resolver can fill in defaults', () => {
      const custom = new S3CompatibleService({
        ...definition,
        /**
         * Default the access key ID to the bucket name.
         * @param {S3MediaLibrary} options Library options.
         * @returns {S3Config} Resolved configuration.
         */
        resolveConfig: (options) => ({
          ...options,
          access_key_id: options.access_key_id ?? options.bucket,
        }),
      });

      cmsConfig.current = /** @type {any} */ ({
        media_libraries: { aws_s3: { bucket: mockBucket, region: mockRegion } },
      });

      expect(service.isEnabled()).toBe(false);
      expect(custom.isEnabled()).toBe(true);
    });

    it('should prefer field-level config over global config', () => {
      cmsConfig.current = /** @type {any} */ ({});

      const fieldConfig = /** @type {any} */ ({
        widget: 'file',
        media_libraries: { aws_s3: libOptions },
      });

      expect(service.isEnabled(fieldConfig)).toBe(true);

      cmsConfig.current = /** @type {any} */ ({ media_libraries: { aws_s3: libOptions } });
      expect(service.isEnabled(/** @type {any} */ ({ widget: 'file' }))).toBe(true);
      expect(service.isEnabled(fieldConfig)).toBe(true);
    });

    it('should return false when field-level config has missing credentials', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(
        service.isEnabled(/** @type {any} */ ({ widget: 'file', media_libraries: { aws_s3: {} } })),
      ).toBe(false);
    });

    it('should work when destructured from the service', () => {
      const { isEnabled } = service;

      expect(isEnabled()).toBe(true);
    });
  });

  describe('getConfig', () => {
    it('should resolve the global config', () => {
      expect(service.getConfig(fetchOptions)).toEqual(libOptions);
    });

    it('should resolve the field-level config when provided', () => {
      const fieldOptions = { ...libOptions, bucket: 'field-bucket' };

      expect(
        service.getConfig({
          ...fetchOptions,
          fieldConfig: /** @type {any} */ ({
            widget: 'image',
            media_libraries: { aws_s3: fieldOptions },
          }),
        }),
      ).toEqual(fieldOptions);
    });

    it('should pass the library options through the config resolver', () => {
      const custom = new S3CompatibleService({
        ...definition,
        /**
         * Add an endpoint.
         * @param {S3MediaLibrary} options Library options.
         * @returns {S3Config} Resolved configuration.
         */
        resolveConfig: (options) => ({ ...options, endpoint: 'https://s3.test' }),
      });

      expect(custom.getConfig(fetchOptions)).toEqual({
        ...libOptions,
        endpoint: 'https://s3.test',
      });
    });

    it('should add the service’s object ACL to the config', () => {
      const custom = new S3CompatibleService({ ...definition, objectAcl: 'public-read' });

      expect(custom.getConfig(fetchOptions)).toEqual({ ...libOptions, acl: 'public-read' });
    });

    it('should throw with the service label when config is not available', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(() => service.getConfig(fetchOptions)).toThrow(
        'Test Service configuration is not available',
      );
    });
  });

  describe('operations', () => {
    /** @type {any} */
    const asset = { id: 'photo.jpg', fileName: 'photo.jpg' };
    const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });

    it('should call listS3Objects with the resolved config', async () => {
      vi.mocked(listS3Objects).mockResolvedValue([asset]);

      await expect(service.list(fetchOptions)).resolves.toEqual([asset]);
      expect(listS3Objects).toHaveBeenCalledWith(libOptions, fetchOptions);
    });

    it('should call searchS3Objects with the resolved config', async () => {
      vi.mocked(searchS3Objects).mockResolvedValue([asset]);

      await expect(service.search('photo', fetchOptions)).resolves.toEqual([asset]);
      expect(searchS3Objects).toHaveBeenCalledWith('photo', libOptions, fetchOptions);
    });

    it('should call uploadToS3 with the resolved config', async () => {
      vi.mocked(uploadToS3).mockResolvedValue([asset]);

      await expect(service.upload([file], fetchOptions)).resolves.toEqual([asset]);
      expect(uploadToS3).toHaveBeenCalledWith([file], libOptions, fetchOptions);
    });

    it('should call deleteS3Objects with the resolved config', async () => {
      await service.delete([asset], fetchOptions);

      expect(deleteS3Objects).toHaveBeenCalledWith([asset], libOptions, fetchOptions);
    });

    it('should call renameS3Object with the resolved config', async () => {
      vi.mocked(renameS3Object).mockResolvedValue(asset);

      await expect(service.rename(asset, 'renamed.jpg', fetchOptions)).resolves.toBe(asset);
      expect(renameS3Object).toHaveBeenCalledWith(asset, 'renamed.jpg', libOptions, fetchOptions);
    });

    it('should call replaceS3Object with the resolved config', async () => {
      vi.mocked(replaceS3Object).mockResolvedValue(asset);

      await expect(service.replace(asset, file, fetchOptions)).resolves.toBe(asset);
      expect(replaceS3Object).toHaveBeenCalledWith(asset, file, libOptions, fetchOptions);
    });

    it('should call the folder functions with the resolved config', async () => {
      const listing = { assets: [asset], folders: ['2024'] };

      vi.mocked(browseS3Objects).mockResolvedValue(listing);
      vi.mocked(moveS3Object).mockResolvedValue(asset);

      await expect(service.browse(fetchOptions)).resolves.toBe(listing);
      expect(browseS3Objects).toHaveBeenCalledWith(libOptions, fetchOptions);

      await expect(service.move(asset, '2024/photo.jpg', fetchOptions)).resolves.toBe(asset);
      expect(moveS3Object).toHaveBeenCalledWith(asset, '2024/photo.jpg', libOptions, fetchOptions);

      await service.createFolder('2024', fetchOptions);
      expect(createS3Folder).toHaveBeenCalledWith('2024', libOptions, fetchOptions);

      await service.deleteFolder('2024', fetchOptions);
      expect(deleteS3Folder).toHaveBeenCalledWith('2024', libOptions, fetchOptions);
    });

    it('should reject when config is not available', async () => {
      cmsConfig.current = /** @type {any} */ ({});

      const message = 'Test Service configuration is not available';

      await expect(service.list(fetchOptions)).rejects.toThrow(message);
      await expect(service.search('photo', fetchOptions)).rejects.toThrow(message);
      await expect(service.upload([file], fetchOptions)).rejects.toThrow(message);
      await expect(service.delete([asset], fetchOptions)).rejects.toThrow(message);
      await expect(service.rename(asset, 'renamed.jpg', fetchOptions)).rejects.toThrow(message);
      await expect(service.replace(asset, file, fetchOptions)).rejects.toThrow(message);
      expect(listS3Objects).not.toHaveBeenCalled();
    });

    it('should work when destructured from the service', async () => {
      const { list, delete: deleteFiles } = service;

      await list(fetchOptions);
      await deleteFiles([asset], fetchOptions);

      expect(listS3Objects).toHaveBeenCalledWith(libOptions, fetchOptions);
      expect(deleteS3Objects).toHaveBeenCalledWith([asset], libOptions, fetchOptions);
    });
  });

  describe('isAssetURL', () => {
    it('should check the URL against the resolved config', () => {
      const { isAssetURL } = service;

      expect(isAssetURL('https://example.com/a.jpg')).toBe(true);
      expect(isS3ObjectUrl).toHaveBeenCalledWith(libOptions, 'https://example.com/a.jpg');
    });

    it('should be false when the service is not configured', () => {
      cmsConfig.current = /** @type {any} */ ({});

      expect(service.isAssetURL('https://example.com/a.jpg')).toBe(false);
      expect(isS3ObjectUrl).not.toHaveBeenCalled();
    });
  });
});
