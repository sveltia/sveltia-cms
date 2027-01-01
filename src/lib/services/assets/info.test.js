/* eslint-disable jsdoc/require-jsdoc */
/* eslint-disable max-classes-per-file */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  _resetAssetBlobCache,
  _resetRevocationQueue,
  _resetThumbnailStore,
  cacheAssetBlob,
  createDisplayBlobURL,
  encodePublicPath,
  getAssetBlob,
  getAssetBlobURL,
  getAssetPublicURL,
  getAssetThumbnailURL,
  getDisplayBlob,
  getFolderPublicPath,
  hasCachedThumbnail,
  preloadAssets,
  revokeAssetBlobURLIfNeeded,
  revokeBlobURLIfNeeded,
} from '$lib/services/assets/info';
import { getMediaFieldURL } from '$lib/services/assets/media-field';
import { fetchSiteThumbnail, prioritizeSiteThumbnail } from '$lib/services/assets/site-thumbnail';
import * as cloudStorageModule from '$lib/services/integrations/media-libraries/cloud';
import { createMockAssetFolder } from '$lib/test/factories';

import {
  _resetAssetMetadataCache,
  defaultAssetDetails,
  getAssetDetails,
  getAssetUsedEntries,
} from './details';

// Mock all dependencies
vi.mock('@sveltia/utils/file');
vi.mock('@sveltia/utils/misc');
vi.mock('@sveltia/utils/storage');
vi.mock('@sveltia/utils/string');
vi.mock('$lib/services/utils/mime');

/** @type {{ current: any }} */
const mockBackendState = vi.hoisted(() => ({ current: undefined }));
/** @type {{ current: any }} */
const mockCmsConfigState = vi.hoisted(() => ({ current: undefined }));
/** @type {{ current: any }} */
const mockGlobalAssetFolder = vi.hoisted(() => ({ current: undefined }));
/** @type {{ current: any[] }} */
const mockAllAssets = vi.hoisted(() => ({ current: [] }));

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({
    locale: 'en',
    exports: { addMessages: vi.fn(), dictionary: {} },
  }),
);
vi.mock('$lib/services/assets', () => ({
  getAssetByPath: vi.fn(),
}));

vi.mock('$lib/services/assets/entry-relative', async (importOriginal) => {
  const actual = /** @type {Record<string, any>} */ (await importOriginal());

  return { ...actual, getEntryRelativePublicPath: vi.fn(actual.getEntryRelativePublicPath) };
});
vi.mock('$lib/services/assets/site-thumbnail', () => ({
  fetchSiteThumbnail: vi.fn(),
  prioritizeSiteThumbnail: vi.fn(),
}));
vi.mock('$lib/services/assets/state', () => ({
  focusedAsset: { current: undefined },
  allAssets: mockAllAssets,
}));
vi.mock('$lib/services/backends', () => ({
  backend: mockBackendState,
}));
vi.mock('$lib/services/config', () => ({
  cmsConfig: mockCmsConfigState,
}));
vi.mock('$lib/services/assets/folders', () => ({
  allAssetFolders: { current: [] },
  getAssetFoldersByPath: vi.fn(),
  globalAssetFolder: mockGlobalAssetFolder,
  selectedAssetFolder: { current: undefined },
}));
vi.mock('$lib/services/assets/references');
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/utils/file', async (importOriginal) => {
  const actual = /** @type {Record<string, any>} */ (await importOriginal());

  // Mock every function but the directory name helper, which calls the mocked `getPathInfo()`, and
  // the directory prefix helper
  return {
    ...Object.fromEntries(Object.keys(actual).map((key) => [key, vi.fn()])),
    getDirName: actual.getDirName,
    getDirPrefix: actual.getDirPrefix,
  };
});
vi.mock('$lib/services/utils/media');
vi.mock('$lib/services/utils/media/image/svg');
vi.mock('$lib/services/utils/media/image/transform');
vi.mock('$lib/services/utils/media/pdf');
vi.mock('$lib/services/integrations/media-libraries/cloud', () => ({
  allCloudStorageServices: {
    cloudinary: {
      isEnabled: vi.fn(),
    },
  },
}));
vi.mock('$lib/services/integrations/media-libraries/cloud/cloudinary', () => ({
  getMergedLibraryOptions: vi.fn(),
}));

describe('assets/info', () => {
  /** @type {any} */
  let mockAsset;
  /** @type {Blob} */
  let mockBlob;
  /** @type {any} */
  let mockBackend;
  /** @type {any} */
  let mockCmsConfig;

  beforeEach(async () => {
    vi.clearAllMocks();
    _resetAssetBlobCache();
    _resetAssetMetadataCache();

    // Create mock asset
    mockAsset = {
      path: 'assets/images/test.jpg',
      name: 'test.jpg',
      kind: 'image',
      sha: 'abc123',
      size: 1024,
      folder: createMockAssetFolder({
        internalPath: 'assets/images',
        publicPath: '/assets/images',
      }),
    };

    // Create mock blob
    mockBlob = new Blob(['test content'], { type: 'image/jpeg' });

    // Mock backend
    mockBackend = {
      fetchBlob: vi.fn(),
      repository: {
        databaseName: 'test-db',
        blobBaseURL: 'https://example.com/blobs',
      },
    };

    // Mock site config
    mockCmsConfig = {
      _baseURL: 'https://example.com',
      output: {
        encode_file_path: false,
      },
    };

    // Setup mocks
    mockBackendState.current = mockBackend;
    mockCmsConfigState.current = mockCmsConfig;
    mockGlobalAssetFolder.current = mockAsset.folder;
    mockAllAssets.current = [];

    // Mock URL.createObjectURL
    // @ts-ignore
    global.URL = {
      createObjectURL: vi.fn().mockReturnValue('blob:mock-url'),
      revokeObjectURL: vi.fn(),
    };

    // Mock fetch
    // @ts-ignore
    global.fetch = vi.fn().mockResolvedValue({
      /**
       * Mock blob function for fetch response.
       * @returns {Promise<Blob>} Mock blob.
       */
      blob: () => Promise.resolve(mockBlob),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // @ts-ignore
    global.URL = undefined;
    // @ts-ignore
    global.fetch = undefined;
  });

  describe('getAssetBlob', () => {
    it('should return blob from blobURL if available', async () => {
      const assetWithBlobURL = {
        ...mockAsset,
        blobURL: 'blob:existing-url',
      };

      const result = await getAssetBlob(assetWithBlobURL);

      expect(global.fetch).toHaveBeenCalledWith('blob:existing-url');
      expect(result).toBe(mockBlob);
    });

    it('should return blob from file if available', async () => {
      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const mockHandle = {
        getFile: vi.fn(async () => file),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      const result = await getAssetBlob(assetWithHandle);

      expect(result).toBe(file);
      expect(assetWithHandle.blobURL).toBe('blob:mock-url');
      expect(mockHandle.getFile).toHaveBeenCalled();
    });

    it('should fetch blob from backend and override MIME type', async () => {
      const remoteBlobData = new Uint8Array([1, 2, 3, 4]);
      const remoteBlob = new Blob([remoteBlobData], { type: 'application/octet-stream' });

      mockBackend.fetchBlob.mockResolvedValue(remoteBlob);

      const { default: mime } = await import('$lib/services/utils/mime');
      const mimeMock = vi.mocked(mime);

      mimeMock.getType.mockReturnValue('image/jpeg');

      const result = await getAssetBlob(mockAsset);

      expect(mockBackend.fetchBlob).toHaveBeenCalledWith(mockAsset);
      expect(mimeMock.getType).toHaveBeenCalledWith('test.jpg');
      expect(result).toBeInstanceOf(Blob);
      expect(result.type).toBe('image/jpeg');
    });

    it('should give an SVG image the URL of an inert wrapper, but return the original', async () => {
      const { createInertSVG } = await import('$lib/services/utils/media/image/svg');
      const { default: mime } = await import('$lib/services/utils/mime');
      const svgAsset = { ...mockAsset, path: 'assets/images/test.svg', name: 'test.svg' };
      const wrapper = new Blob(['<svg/>'], { type: 'image/svg+xml' });

      vi.mocked(mime).getType.mockReturnValue('image/svg+xml');
      vi.mocked(createInertSVG).mockResolvedValue(wrapper);
      mockBackend.fetchBlob.mockResolvedValue(new Blob(['<svg><script/></svg>']));

      const result = await getAssetBlob(svgAsset);

      expect(result.type).toBe('image/svg+xml');
      expect(createInertSVG).toHaveBeenCalledWith(result);
      expect(global.URL.createObjectURL).toHaveBeenCalledExactlyOnceWith(wrapper);
      expect(svgAsset.blobURL).toBe('blob:mock-url');
      // Later reads get the original file, not the wrapper behind the URL
      expect(await getAssetBlob(svgAsset)).toBe(result);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should wrap an SVG file held by the asset, and create its URL only once', async () => {
      const { createInertSVG } = await import('$lib/services/utils/media/image/svg');
      const file = new File(['<svg/>'], 'test.svg', { type: 'image/svg+xml' });
      const wrapper = new Blob(['<svg/>'], { type: 'image/svg+xml' });
      const svgAsset = { ...mockAsset, name: 'test.svg', file, blobURL: undefined };

      vi.mocked(createInertSVG).mockResolvedValue(wrapper);

      const [blob1, blob2] = await Promise.all([getAssetBlob(svgAsset), getAssetBlob(svgAsset)]);

      expect(blob1).toBe(file);
      expect(blob2).toBe(file);
      expect(global.URL.createObjectURL).toHaveBeenCalledExactlyOnceWith(wrapper);
    });

    it('should not wrap other file types', async () => {
      const { createInertSVG } = await import('$lib/services/utils/media/image/svg');
      const { default: mime } = await import('$lib/services/utils/mime');

      vi.mocked(mime).getType.mockReturnValue('image/jpeg');
      mockBackend.fetchBlob.mockResolvedValue(new Blob(['data']));

      await getAssetBlob({ ...mockAsset });

      expect(createInertSVG).not.toHaveBeenCalled();
    });

    it('should throw error if backend fails to fetch blob', async () => {
      mockBackend.fetchBlob.mockResolvedValue(null);

      await expect(getAssetBlob(mockAsset)).rejects.toThrow('Failed to retrieve blob');
    });

    it('should return the file instead of fetching the cached blob URL', async () => {
      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const assetWithFile = {
        ...mockAsset,
        file,
        blobURL: 'blob:existing-url',
      };

      const result = await getAssetBlob(assetWithFile);

      expect(result).toBe(file);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should not read a downloaded blob back from its blob URL', async () => {
      const assetWithoutHandle = {
        ...mockAsset,
        handle: undefined,
        blobURL: undefined,
      };

      mockBackend.fetchBlob.mockResolvedValue(new Blob(['test data'], { type: 'image/jpeg' }));

      const blob1 = await getAssetBlob(assetWithoutHandle);

      expect(assetWithoutHandle.blobURL).toBe('blob:mock-url');

      const blob2 = await getAssetBlob(assetWithoutHandle);

      expect(blob2).toBe(blob1);
      expect(global.fetch).not.toHaveBeenCalled();
      expect(mockBackend.fetchBlob).toHaveBeenCalledTimes(1);
    });

    it('should share a single read between concurrent blob URL callers', async () => {
      const assetWithBlobURL = {
        ...mockAsset,
        blobURL: 'blob:existing-url',
      };

      const [blob1, blob2] = await Promise.all([
        getAssetBlob(assetWithBlobURL),
        getAssetBlob(assetWithBlobURL),
      ]);

      expect(blob1).toBe(mockBlob);
      expect(blob2).toBe(mockBlob);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('should not cache the blob of a URL created elsewhere', async () => {
      // An unsaved file’s URL is revoked by the draft, so its blob must not be held on to here
      const assetWithBlobURL = {
        ...mockAsset,
        blobURL: 'blob:existing-url',
      };

      await getAssetBlob(assetWithBlobURL);
      await getAssetBlob(assetWithBlobURL);

      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('should not cache the blob of an unsaved asset holding its file', async () => {
      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      // An asset created from a dropped file gets its URL from the draft, which revokes it later
      const assetWithFile = { ...mockAsset, file, blobURL: 'blob:draft-url' };

      expect(await getAssetBlob(assetWithFile)).toBe(file);

      // The blob URL is left untouched, and nothing is kept under it
      const assetWithSameURL = { ...mockAsset, file: undefined, blobURL: 'blob:draft-url' };

      expect(await getAssetBlob(assetWithSameURL)).toBe(mockBlob);
      expect(global.fetch).toHaveBeenCalledWith('blob:draft-url');
    });

    it('should share a single request between concurrent callers', async () => {
      // Create asset without handle or blobURL to force backend fetch
      const assetWithoutHandle = {
        ...mockAsset,
        handle: undefined,
        blobURL: undefined,
      };

      mockBackend.fetchBlob.mockResolvedValue(new Blob(['test data'], { type: 'image/jpeg' }));

      const { default: mime } = await import('$lib/services/utils/mime');
      const mimeMock = vi.mocked(mime);

      mimeMock.getType.mockReturnValue('image/jpeg');

      const [blob1, blob2] = await Promise.all([
        getAssetBlob(assetWithoutHandle),
        getAssetBlob(assetWithoutHandle),
      ]);

      expect(blob1).toBeInstanceOf(Blob);
      expect(blob2).toBe(blob1);
      expect(mockBackend.fetchBlob).toHaveBeenCalledTimes(1);
    });

    it('should not share a request between versions of a file at the same path', async () => {
      const published = {
        ...mockAsset,
        handle: undefined,
        blobURL: undefined,
        sha: 'published',
      };

      const draft = { ...published, sha: 'draft', workflow: { branch: 'cms/x' } };

      mockBackend.fetchBlob.mockImplementation(
        async (/** @type {any} */ { sha }) => new Blob([sha]),
      );

      const { default: mime } = await import('$lib/services/utils/mime');

      vi.mocked(mime).getType.mockReturnValue('image/jpeg');

      const blobs = await Promise.all([
        getAssetBlob(/** @type {any} */ (published)),
        getAssetBlob(/** @type {any} */ (draft)),
      ]);

      expect(await Promise.all(blobs.map((blob) => blob.text()))).toEqual(['published', 'draft']);
    });

    it('should retry the backend request after a failure', async () => {
      const assetWithoutHandle = {
        ...mockAsset,
        handle: undefined,
        blobURL: undefined,
      };

      mockBackend.fetchBlob.mockResolvedValueOnce(null);
      mockBackend.fetchBlob.mockResolvedValueOnce(new Blob(['test data'], { type: 'image/jpeg' }));

      await expect(getAssetBlob(assetWithoutHandle)).rejects.toThrow('Failed to retrieve blob');

      expect(await getAssetBlob(assetWithoutHandle)).toBeInstanceOf(Blob);
      expect(mockBackend.fetchBlob).toHaveBeenCalledTimes(2);
    });
  });

  describe('getDisplayBlob', () => {
    it('should wrap an SVG image, whatever the case and parameters of its type', async () => {
      const { createInertSVG } = await import('$lib/services/utils/media/image/svg');
      const wrapper = new Blob(['<svg/>'], { type: 'image/svg+xml' });

      vi.mocked(createInertSVG).mockResolvedValue(wrapper);

      const svg = new Blob(['<svg><script/></svg>'], { type: 'image/svg+xml' });
      const svgWithParams = new Blob(['<svg/>'], { type: 'Image/SVG+XML; charset=utf-8' });

      expect(await getDisplayBlob(svg)).toBe(wrapper);
      expect(createInertSVG).toHaveBeenCalledWith(svg);
      expect(await getDisplayBlob(svgWithParams)).toBe(wrapper);
    });

    it.each([
      'text/html',
      'application/xhtml+xml',
      'text/xml',
      'application/xml',
      'application/xslt+xml',
    ])('should turn a %s document into plain text', async (type) => {
      const { createInertSVG } = await import('$lib/services/utils/media/image/svg');
      const blob = new Blob(['<script>alert(1)</script>'], { type });
      const result = await getDisplayBlob(blob);

      expect(result).not.toBe(blob);
      expect(result.type).toBe('text/plain');
      expect(await result.text()).toBe('<script>alert(1)</script>');
      expect(createInertSVG).not.toHaveBeenCalled();
    });

    it.each(['image/png', 'application/pdf', 'text/plain', 'video/mp4', ''])(
      'should leave a %s file as is',
      async (type) => {
        const blob = new Blob(['data'], { type });

        expect(await getDisplayBlob(blob)).toBe(blob);
      },
    );
  });

  describe('createDisplayBlobURL', () => {
    it('should create the URL of the blob to be displayed', async () => {
      const { createInertSVG } = await import('$lib/services/utils/media/image/svg');
      const wrapper = new Blob(['<svg/>'], { type: 'image/svg+xml' });
      const file = new File(['<svg/>'], 'test.svg', { type: 'image/svg+xml' });

      vi.mocked(createInertSVG).mockResolvedValue(wrapper);

      expect(await createDisplayBlobURL(file)).toBe('blob:mock-url');
      expect(global.URL.createObjectURL).toHaveBeenCalledExactlyOnceWith(wrapper);
    });
  });

  describe('cacheAssetBlob', () => {
    it('should give the asset the URL of the display blob, and keep the original', async () => {
      const { createInertSVG } = await import('$lib/services/utils/media/image/svg');
      const wrapper = new Blob(['<svg/>'], { type: 'image/svg+xml' });
      const file = new File(['<svg><script/></svg>'], 'test.svg', { type: 'image/svg+xml' });
      const svgAsset = { ...mockAsset, path: 'assets/images/test.svg', name: 'test.svg' };

      vi.mocked(createInertSVG).mockResolvedValue(wrapper);
      global.fetch = vi.fn();

      expect(await cacheAssetBlob(svgAsset, file)).toBe(file);
      expect(svgAsset.blobURL).toBe('blob:mock-url');
      expect(global.URL.createObjectURL).toHaveBeenCalledExactlyOnceWith(wrapper);
      // The original is read back, not the wrapper behind the URL
      expect(await getAssetBlob(svgAsset)).toBe(file);
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('getAssetBlobURL', () => {
    it('should return existing blobURL if available', async () => {
      const assetWithBlobURL = {
        ...mockAsset,
        blobURL: 'blob:existing-url',
      };

      const result = await getAssetBlobURL(assetWithBlobURL);

      expect(result).toBe('blob:existing-url');
    });

    it('should create new blobURL if not available', async () => {
      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const mockHandle = {
        getFile: vi.fn(async () => file),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      const result = await getAssetBlobURL(assetWithHandle);

      expect(result).toBe('blob:mock-url');
      expect(assetWithHandle.blobURL).toBe('blob:mock-url');
    });
  });

  describe('getAssetThumbnailURL', () => {
    /** @type {any} */
    let mockIndexedDB;

    beforeEach(async () => {
      const { IndexedDB } = await import('@sveltia/utils/storage');

      mockIndexedDB = {
        get: vi.fn(),
        set: vi.fn(),
      };

      // Vitest 4 requires proper constructor with 'class' keyword
      /** @type {any} */
      class MockIndexedDB {
        /**
         * Creates a mock IndexedDB instance with delegating get/set methods.
         */
        constructor() {
          // Use property accessors that delegate to the current mockIndexedDB,
          // so tests that update mockIndexedDB after construction take effect.
          Object.defineProperty(this, 'get', {
            get:
              () =>
              // @ts-ignore
              (...args) =>
                mockIndexedDB.get(...args),
            configurable: true,
          });
          Object.defineProperty(this, 'set', {
            get:
              () =>
              // @ts-ignore
              (...args) =>
                mockIndexedDB.set(...args),
            configurable: true,
          });
        }
      }

      // @ts-expect-error - Constructor signature mismatch between class and interface
      vi.mocked(IndexedDB).mockImplementation(MockIndexedDB);
    });

    it('should return undefined for non-image/video/PDF assets', async () => {
      const textAsset = {
        ...mockAsset,
        name: 'test.txt',
        kind: 'document',
      };

      const result = await getAssetThumbnailURL(textAsset);

      expect(result).toBe(undefined);
    });

    it('should generate thumbnail for image and cache it', async () => {
      mockIndexedDB.get.mockResolvedValue(undefined);

      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const assetWithFile = {
        ...mockAsset,
        file,
      };

      const { transformImage } = await import('$lib/services/utils/media/image/transform');
      const transformImageMock = vi.mocked(transformImage);
      const thumbnailBlob = new Blob(['thumbnail'], { type: 'image/webp' });

      transformImageMock.mockResolvedValue(thumbnailBlob);

      const result = await getAssetThumbnailURL(assetWithFile);

      expect(transformImageMock).toHaveBeenCalledWith(file, {
        format: 'webp',
        quality: 85,
        width: 512,
        height: 512,
        fit: 'contain',
        nativeOnly: true,
      });
      expect(mockIndexedDB.set).toHaveBeenCalledWith('abc123', thumbnailBlob);
      expect(result).toBe('blob:mock-url');
    });

    it('should return cached thumbnail if available', async () => {
      const cachedBlob = new Blob(['cached'], { type: 'image/webp' });

      mockIndexedDB.get.mockResolvedValue(cachedBlob);

      const result = await getAssetThumbnailURL(mockAsset);

      expect(result).toBe('blob:mock-url');
    });

    it('should generate thumbnail for PDF using renderPDF', async () => {
      mockIndexedDB.get.mockResolvedValue(undefined);

      const pdfFile = new File(['pdf content'], 'test.pdf', { type: 'application/pdf' });

      const mockHandle = {
        getFile: vi.fn(async () => pdfFile),
      };

      const pdfAsset = {
        ...mockAsset,
        name: 'test.pdf',
        handle: mockHandle,
      };

      const { renderPDF } = await import('$lib/services/utils/media/pdf');
      const renderPDFMock = vi.mocked(renderPDF);
      const thumbnailBlob = new Blob(['pdf thumbnail'], { type: 'image/webp' });

      renderPDFMock.mockResolvedValue(thumbnailBlob);

      const result = await getAssetThumbnailURL(pdfAsset);

      expect(renderPDFMock).toHaveBeenCalledWith(pdfFile, {
        format: 'webp',
        quality: 85,
        width: 512,
        height: 512,
        fit: 'contain',
        nativeOnly: true,
      });
      expect(result).toBe('blob:mock-url');
    });

    it('should return undefined in cache-only mode if no cached thumbnail', async () => {
      mockIndexedDB.get.mockResolvedValue(undefined);

      const result = await getAssetThumbnailURL(mockAsset, { cacheOnly: true });

      expect(result).toBe(undefined);
    });

    it('should fall back to the memory store when the backend has no repository', async () => {
      _resetThumbnailStore();
      mockBackend.repository = undefined;

      // Nothing has been cached in memory yet
      const result = await getAssetThumbnailURL(mockAsset, { cacheOnly: true });

      expect(result).toBe(undefined);
    });

    it('should fall back to the memory store when the database name is falsy', async () => {
      _resetThumbnailStore();
      mockBackend.repository = { databaseName: null };

      const result = await getAssetThumbnailURL(mockAsset, { cacheOnly: true });

      expect(result).toBe(undefined);
    });

    it('should keep the thumbnails in memory without a database', async () => {
      _resetThumbnailStore();
      mockBackend.repository = undefined;

      const { transformImage } = await import('$lib/services/utils/media/image/transform');
      const transformImageMock = vi.mocked(transformImage);

      transformImageMock.mockClear();
      transformImageMock.mockResolvedValue(new Blob(['thumbnail'], { type: 'image/webp' }));

      /**
       * Create an asset with the given SHA.
       * @param {number} index Index.
       * @returns {any} Asset.
       */
      const createAsset = (index) => ({
        ...mockAsset,
        sha: `sha-${index}`,
        file: new File(['content'], `${index}.jpg`, { type: 'image/jpeg' }),
      });

      const first = createAsset(0);

      // Generated once, then read from memory, whether or not the lookup is cache-only
      expect(await getAssetThumbnailURL(first)).toBe('blob:mock-url');
      expect(await getAssetThumbnailURL(first)).toBe('blob:mock-url');
      expect(await getAssetThumbnailURL(first, { cacheOnly: true })).toBe('blob:mock-url');
      expect(await hasCachedThumbnail(first.sha)).toBe(true);
      expect(transformImageMock).toHaveBeenCalledOnce();

      // The least recently used thumbnail is dropped once 500 are kept
      for (let index = 1; index <= 500; index += 1) {
        // eslint-disable-next-line no-await-in-loop
        await getAssetThumbnailURL(createAsset(index));
      }

      expect(await hasCachedThumbnail(first.sha)).toBe(false);
      expect(await hasCachedThumbnail('sha-500')).toBe(true);
      expect(transformImageMock).toHaveBeenCalledTimes(501);
    });

    it('should move a thumbnail asked for again up the generation queue', async () => {
      _resetThumbnailStore();
      mockBackend.repository = undefined;

      const { transformImage } = await import('$lib/services/utils/media/image/transform');
      const transformImageMock = vi.mocked(transformImage);
      /** @type {string[]} */
      const started = [];
      /** @type {(() => void)[]} */
      const finishers = [];

      transformImageMock.mockClear();
      transformImageMock.mockImplementation(async (/** @type {any} */ file) => {
        started.push(file.name);
        await new Promise((resolve) => {
          finishers.push(() => resolve(undefined));
        });

        return new Blob(['thumbnail'], { type: 'image/webp' });
      });

      /**
       * Create an asset with the given name.
       * @param {string} name Name.
       * @returns {any} Asset.
       */
      const createAsset = (name) => ({
        ...mockAsset,
        sha: `sha-${name}`,
        file: new File(['content'], name, { type: 'image/jpeg' }),
      });

      const [first, second, ...rest] = ['a', 'b', 'c', 'd', 'e', 'f'].map(createAsset);
      // The four slots are taken, then `e` and `f` are queued, `f` going first
      const requests = [first, second, ...rest].map((asset) => getAssetThumbnailURL(asset));

      await vi.waitFor(() => expect(started).toEqual(['a', 'b', 'c', 'd']));

      // `e` is asked for again, e.g. by a row now on screen, so it goes before `f`
      requests.push(getAssetThumbnailURL(rest[2]));
      finishers.shift()?.();
      await vi.waitFor(() => expect(started).toHaveLength(5));
      expect(started.at(-1)).toBe('e');
      // The request to the site is moved up as well
      expect(prioritizeSiteThumbnail).toHaveBeenCalledExactlyOnceWith('sha-e');

      // The rest finishes in turn
      while (finishers.length || started.length < 6) {
        finishers.shift()?.();
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }

      await Promise.all(requests);
      expect(started).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
      transformImageMock.mockReset();
    });

    it('should return a cached thumbnail in cache-only mode', async () => {
      // The preceding tests leave the database disabled
      _resetThumbnailStore();
      mockBackend.repository = { databaseName: 'test-db' };

      const cachedBlob = new Blob(['cached'], { type: 'image/webp' });

      mockIndexedDB.get.mockResolvedValue(cachedBlob);

      const result = await getAssetThumbnailURL(mockAsset, { cacheOnly: true });

      expect(result).toBe('blob:mock-url');
    });

    it('should share one resolution between concurrent requests for the same asset', async () => {
      mockIndexedDB.get.mockResolvedValue(undefined);

      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      const assetWithFile = { ...mockAsset, file };
      const { transformImage } = await import('$lib/services/utils/media/image/transform');
      const transformImageMock = vi.mocked(transformImage);
      const thumbnailBlob = new Blob(['thumbnail'], { type: 'image/webp' });

      transformImageMock.mockClear();
      transformImageMock.mockResolvedValue(thumbnailBlob);

      // The second caller joins the in-flight resolution started by the first, including a
      // `cacheOnly` one, which would otherwise have given up
      const results = await Promise.all([
        getAssetThumbnailURL(assetWithFile),
        getAssetThumbnailURL(assetWithFile),
        getAssetThumbnailURL(assetWithFile, { cacheOnly: true }),
      ]);

      expect(transformImageMock).toHaveBeenCalledTimes(1);
      expect(results).toEqual(['blob:mock-url', 'blob:mock-url', 'blob:mock-url']);

      // The in-flight entry is released once settled, so a later request starts a fresh resolution
      await getAssetThumbnailURL(assetWithFile);
      expect(transformImageMock).toHaveBeenCalledTimes(2);
    });

    it('should generate at most four thumbnails at the same time', async () => {
      mockIndexedDB.get.mockResolvedValue(undefined);

      const { transformImage } = await import('$lib/services/utils/media/image/transform');
      const thumbnailBlob = new Blob(['thumbnail'], { type: 'image/webp' });
      /** @type {(() => void)[]} */
      const pendingTransforms = [];

      // Hold every transformation until released, so the thumbnails in flight can be counted
      vi.mocked(transformImage).mockImplementation(
        () =>
          new Promise((resolve) => {
            pendingTransforms.push(() => resolve(thumbnailBlob));
          }),
      );

      const results = Promise.all(
        [...Array(6).keys()].map((index) =>
          getAssetThumbnailURL({
            ...mockAsset,
            sha: `sha-${index}`,
            file: new File(['content'], `test-${index}.jpg`, { type: 'image/jpeg' }),
          }),
        ),
      );

      await vi.waitFor(() => expect(pendingTransforms).toHaveLength(4));
      pendingTransforms.splice(0).forEach((release) => release());
      await vi.waitFor(() => expect(pendingTransforms).toHaveLength(2));
      pendingTransforms.splice(0).forEach((release) => release());

      expect(await results).toEqual(Array(6).fill('blob:mock-url'));
    });

    it('should return undefined when the thumbnail cannot be generated', async () => {
      mockIndexedDB.get.mockResolvedValue(undefined);

      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      const assetWithFile = { ...mockAsset, file };
      const { transformImage } = await import('$lib/services/utils/media/image/transform');

      // @ts-expect-error - Intentionally returning no blob
      vi.mocked(transformImage).mockResolvedValue(undefined);

      const result = await getAssetThumbnailURL(assetWithFile);

      expect(result).toBe(undefined);
    });

    describe('thumbnail source', () => {
      /** @type {any} */
      let transformImageMock;
      const thumbnailBlob = new Blob(['thumbnail'], { type: 'image/webp' });

      beforeEach(async () => {
        const { transformImage } = await import('$lib/services/utils/media/image/transform');

        mockIndexedDB.get.mockResolvedValue(undefined);
        transformImageMock = vi.mocked(transformImage);
        transformImageMock.mockClear();
        transformImageMock.mockResolvedValue(thumbnailBlob);
      });

      it('should not cache a downloaded original on the asset', async () => {
        const asset = { ...mockAsset };

        mockBackend.fetchBlob.mockResolvedValue(new Blob(['data']));

        await getAssetThumbnailURL(asset);

        const [[source]] = transformImageMock.mock.calls;

        // The MIME type is still derived from the file name
        expect(source.type).toBe('image/jpeg');
        expect(asset.blobURL).toBeUndefined();
        // The only object URL is the thumbnail’s own
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        expect(URL.createObjectURL).toHaveBeenCalledWith(thumbnailBlob);
      });

      it('should not cache a file read from a handle on the asset', async () => {
        const file = new File(['data'], 'test.jpg', { type: 'image/jpeg' });
        const asset = { ...mockAsset, handle: { getFile: vi.fn(async () => file) } };

        await getAssetThumbnailURL(asset);

        expect(transformImageMock).toHaveBeenCalledWith(file, expect.any(Object));
        expect(asset.blobURL).toBeUndefined();
      });

      it('should not create an object URL for an unsaved file', async () => {
        const file = new File(['data'], 'test.jpg', { type: 'image/jpeg' });
        const asset = { ...mockAsset, file };

        await getAssetThumbnailURL(asset);

        expect(transformImageMock).toHaveBeenCalledWith(file, expect.any(Object));
        expect(asset.blobURL).toBeUndefined();
      });

      it('should read the blob behind an existing object URL', async () => {
        const asset = { ...mockAsset, blobURL: 'blob:existing' };

        await getAssetThumbnailURL(asset);

        expect(global.fetch).toHaveBeenCalledWith('blob:existing');
        expect(transformImageMock).toHaveBeenCalledWith(mockBlob, expect.any(Object));
        expect(mockBackend.fetchBlob).not.toHaveBeenCalled();
      });

      it('should join a download already in flight rather than start another', async () => {
        const asset = { ...mockAsset };
        /** @type {any} */
        let resolveDownload;

        mockBackend.fetchBlob.mockReturnValue(
          new Promise((resolve) => {
            resolveDownload = resolve;
          }),
        );

        // A caller that wants the full-size file starts the download first
        const blobPromise = getAssetBlob(asset);
        const urlPromise = getAssetThumbnailURL(asset);

        resolveDownload(new Blob(['data']));
        await Promise.all([blobPromise, urlPromise]);

        expect(mockBackend.fetchBlob).toHaveBeenCalledTimes(1);
        expect(transformImageMock).toHaveBeenCalledWith(await blobPromise, expect.any(Object));
      });

      it('should reject when the handle cannot be read', async () => {
        const asset = {
          ...mockAsset,
          handle: { getFile: vi.fn(async () => Promise.reject(new Error('NotFoundError'))) },
        };

        await expect(getAssetThumbnailURL(asset)).rejects.toThrow(
          'Failed to retrieve blob from file handle',
        );
      });

      it('should reject when the backend returns no blob', async () => {
        mockBackend.fetchBlob.mockResolvedValue(null);

        await expect(getAssetThumbnailURL({ ...mockAsset })).rejects.toThrow(
          'Failed to retrieve blob',
        );
      });
    });

    describe('site thumbnail', () => {
      const siteBlob = new Blob(['site'], { type: 'image/webp' });
      /** @type {any} */
      let transformImageMock;

      beforeEach(async () => {
        const { transformImage } = await import('$lib/services/utils/media/image/transform');

        _resetThumbnailStore();
        mockBackend.repository = { databaseName: 'test-db' };
        mockIndexedDB.get.mockResolvedValue(undefined);
        transformImageMock = vi.mocked(transformImage);
        transformImageMock.mockReset();
        transformImageMock.mockResolvedValue(new Blob(['generated'], { type: 'image/webp' }));
      });

      afterEach(() => {
        vi.mocked(fetchSiteThumbnail).mockReset();
      });

      it('should cache it without downloading the original', async () => {
        vi.mocked(fetchSiteThumbnail).mockResolvedValue(siteBlob);

        await expect(getAssetThumbnailURL(mockAsset)).resolves.toBe('blob:mock-url');
        expect(fetchSiteThumbnail).toHaveBeenCalledExactlyOnceWith(mockAsset);
        expect(mockIndexedDB.set).toHaveBeenCalledExactlyOnceWith('abc123', siteBlob);
        expect(URL.createObjectURL).toHaveBeenCalledExactlyOnceWith(siteBlob);
        expect(mockBackend.fetchBlob).not.toHaveBeenCalled();
        expect(transformImageMock).not.toHaveBeenCalled();
      });

      it('should generate one when the site has none', async () => {
        vi.mocked(fetchSiteThumbnail).mockResolvedValue(undefined);
        mockBackend.fetchBlob.mockResolvedValue(new Blob(['data']));

        await getAssetThumbnailURL({ ...mockAsset });

        expect(mockBackend.fetchBlob).toHaveBeenCalledOnce();
        expect(transformImageMock).toHaveBeenCalledOnce();
      });

      it('should not ask the site for a cached one', async () => {
        mockIndexedDB.get.mockResolvedValue(siteBlob);

        await getAssetThumbnailURL(mockAsset);

        expect(fetchSiteThumbnail).not.toHaveBeenCalled();
      });

      it('should not ask the site while the original is being downloaded', async () => {
        const asset = { ...mockAsset };
        const { promise, resolve } = Promise.withResolvers();

        vi.mocked(fetchSiteThumbnail).mockResolvedValue(siteBlob);
        mockBackend.fetchBlob.mockReturnValue(promise);

        const blobPromise = getAssetBlob(asset);
        const urlPromise = getAssetThumbnailURL(asset);

        resolve(new Blob(['data']));
        await Promise.all([blobPromise, urlPromise]);

        expect(fetchSiteThumbnail).not.toHaveBeenCalled();
        expect(transformImageMock).toHaveBeenCalledOnce();
      });
    });

    describe('hasCachedThumbnail', () => {
      it('should report a thumbnail in the cache', async () => {
        mockIndexedDB.get.mockResolvedValue(new Blob(['cached'], { type: 'image/webp' }));

        await expect(hasCachedThumbnail('abc123')).resolves.toBe(true);
        expect(mockIndexedDB.get).toHaveBeenCalledWith('abc123');

        mockIndexedDB.get.mockResolvedValue(undefined);

        await expect(hasCachedThumbnail('abc123')).resolves.toBe(false);
      });

      it('should wait for a thumbnail being generated', async () => {
        mockIndexedDB.get.mockResolvedValue(undefined);

        const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
        const assetWithFile = { ...mockAsset, file };
        const { transformImage } = await import('$lib/services/utils/media/image/transform');
        const { promise, resolve } = Promise.withResolvers();

        vi.mocked(transformImage).mockReturnValue(/** @type {any} */ (promise));

        const urlPromise = getAssetThumbnailURL(assetWithFile);
        const checkPromise = hasCachedThumbnail('abc123');

        resolve(new Blob(['thumbnail'], { type: 'image/webp' }));

        await expect(checkPromise).resolves.toBe(true);
        await urlPromise;
      });

      it('should report a failed generation as no thumbnail', async () => {
        mockIndexedDB.get.mockResolvedValue(undefined);

        const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
        const assetWithFile = { ...mockAsset, file };
        const { transformImage } = await import('$lib/services/utils/media/image/transform');
        const { promise, reject } = Promise.withResolvers();

        vi.mocked(transformImage).mockReturnValue(/** @type {any} */ (promise));

        const urlPromise = getAssetThumbnailURL(assetWithFile).catch(() => undefined);
        const checkPromise = hasCachedThumbnail('abc123');

        reject(new Error('Failed to decode image'));

        await expect(checkPromise).resolves.toBe(false);
        await urlPromise;
      });
    });
  });

  describe('getAssetPublicURL', () => {
    beforeEach(async () => {
      const { getAssetFoldersByPath } = await import('$lib/services/assets/folders');
      const { createPathRegEx } = await import('$lib/services/utils/file');
      const { escapeRegExp } = await import('@sveltia/utils/string');

      vi.mocked(getAssetFoldersByPath).mockReturnValue([]);
      vi.mocked(escapeRegExp).mockImplementation((str) => str);

      // Mock createPathRegEx to execute the callback and build a real regex
      vi.mocked(createPathRegEx).mockImplementation((basePath, callback) => {
        const segments = basePath.split('/').filter(Boolean);
        const regexParts = segments.map((segment) => callback(segment));

        return new RegExp(`^${regexParts.join('/')}`);
      });

      mockBackendState.current = mockBackend;
      mockCmsConfigState.current = mockCmsConfig;
      mockGlobalAssetFolder.current = mockAsset.folder;
    });

    it('should generate public URL for global asset', () => {
      const result = getAssetPublicURL(mockAsset);

      expect(result).toBe('https://example.com/assets/images/test.jpg');
    });

    it('should keep special replacement patterns in the public path as they are', () => {
      const result = getAssetPublicURL(mockAsset, {
        pathOnly: true,
        folder: { ...mockAsset.folder, publicPath: '/img/$&' },
      });

      expect(result).toBe('/img/$&/test.jpg');
    });

    it('should use the public path of the given folder', () => {
      const result = getAssetPublicURL(mockAsset, {
        pathOnly: true,
        allowSpecial: true,
        folder: { ...mockAsset.folder, publicPath: '../media' },
      });

      expect(result).toBe('../media/test.jpg');
    });

    it('should return path only when pathOnly is true', () => {
      const result = getAssetPublicURL(mockAsset, { pathOnly: true });

      expect(result).toBe('/assets/images/test.jpg');
    });

    it('should return undefined for entry-relative assets without entry', () => {
      const entryRelativeAsset = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          entryRelative: true,
        },
      };

      const result = getAssetPublicURL(entryRelativeAsset);

      expect(result).toBe(undefined);
    });

    it('should resolve entry-relative path via internalPath+internalSubPath when no entry provided', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');
      const { createPath } = await import('$lib/services/utils/file');

      vi.mocked(getPathInfo).mockReturnValue({
        dirname: 'content/posts/images',
        basename: 'photo.jpg',
        filename: 'photo',
        extension: '.jpg',
      });

      const entryRelativeAsset = {
        ...mockAsset,
        path: 'content/posts/images/photo.jpg',
        name: 'photo.jpg',
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          internalPath: 'content/posts',
          internalSubPath: 'images',
          entryRelative: true,
        },
      };

      // createPath(['content/posts', 'images', 'photo.jpg']) should match the asset path
      vi.mocked(createPath).mockReturnValue('content/posts/images/photo.jpg');

      const result = getAssetPublicURL(entryRelativeAsset, { pathOnly: true });

      expect(result).toBe('images/photo.jpg');
      expect(createPath).toHaveBeenCalledWith(['content/posts', 'images', 'photo.jpg']);
    });

    it('should return undefined when internalPath+internalSubPath does not match asset path and no entry', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');
      const { createPath } = await import('$lib/services/utils/file');

      vi.mocked(getPathInfo).mockReturnValue({
        dirname: 'content/posts/other',
        basename: 'photo.jpg',
        filename: 'photo',
        extension: '.jpg',
      });

      const entryRelativeAsset = {
        ...mockAsset,
        path: 'content/posts/other/photo.jpg',
        name: 'photo.jpg',
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          internalPath: 'content/posts',
          internalSubPath: 'images',
          entryRelative: true,
        },
      };

      // createPath returns a path that does NOT match asset.path
      vi.mocked(createPath).mockReturnValue('content/posts/images/photo.jpg');

      const result = getAssetPublicURL(entryRelativeAsset, { pathOnly: true });

      expect(result).toBe(undefined);
    });

    it('should return asset name for entry-relative asset with same directory', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');
      const getPathInfoMock = vi.mocked(getPathInfo);

      getPathInfoMock.mockImplementation(() => ({
        dirname: 'assets/images',
        basename: 'file',
        filename: 'file',
        extension: '.ext',
      }));

      const entryRelativeAsset = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          entryRelative: true,
        },
      };

      const mockEntry = /** @type {any} */ ({
        id: 'test',
        slug: 'test',
        subPath: 'test',
        locales: {
          en: { path: 'assets/images/entry.md' },
        },
      });

      const result = getAssetPublicURL(entryRelativeAsset, {
        pathOnly: true,
        entry: mockEntry,
      });

      expect(result).toBe('test.jpg');
    });

    it('should return the path relative to the given locale’s entry file', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');

      vi.mocked(getPathInfo).mockImplementation(
        (path) => /** @type {any} */ ({ dirname: path.slice(0, path.lastIndexOf('/')) }),
      );

      // With the `multiple_folders` i18n structure, each locale’s entry file has a folder of its
      // own, which the locale’s entry-relative assets are stored in
      const entryRelativeAsset = {
        ...mockAsset,
        path: 'content/posts/fr/hello/photo-fr.jpg',
        name: 'photo-fr.jpg',
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          internalPath: 'content/posts',
          entryRelative: true,
        },
      };

      const mockEntry = /** @type {any} */ ({
        id: 'hello',
        slug: 'hello',
        subPath: 'hello/index',
        locales: {
          en: { path: 'content/posts/en/hello/index.md' },
          fr: { path: 'content/posts/fr/hello/index.md' },
        },
      });

      expect(
        getAssetPublicURL(entryRelativeAsset, { pathOnly: true, entry: mockEntry, locale: 'fr' }),
      ).toBe('photo-fr.jpg');
      // The default locale’s folder doesn’t hold the asset
      expect(
        getAssetPublicURL(entryRelativeAsset, { pathOnly: true, entry: mockEntry }),
      ).toBeUndefined();
    });

    it('should return the path relative to the folder named after an entry in subfolders', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');
      const { getAssetFoldersByPath } = await import('$lib/services/assets/folders');
      const { getCollection } = await import('$lib/services/contents/collection');

      vi.mocked(getPathInfo).mockImplementation(
        (path) => /** @type {any} */ ({ dirname: path.slice(0, path.lastIndexOf('/')) }),
      );

      const folder = /** @type {any} */ ({
        collectionName: 'posts',
        internalPath: 'content/posts',
        internalSubPath: '',
        publicPath: '',
        entryRelative: true,
      });

      vi.mocked(getAssetFoldersByPath).mockReturnValue([folder]);
      // The `path` option puts the entry in subfolders, so its relative assets are saved to a
      // folder named after it, next to the entry file
      vi.mocked(getCollection).mockReturnValue(
        /** @type {any} */ ({
          name: 'posts',
          _type: 'entry',
          _file: { basePath: 'content/posts', subPath: '{{year}}/{{month}}/{{slug}}' },
        }),
      );

      const mockEntry = /** @type {any} */ ({
        id: 'my-post',
        slug: 'my-post',
        locales: { _default: { path: 'content/posts/2025/06/my-post.md' } },
      });

      const ownAsset = {
        ...mockAsset,
        path: 'content/posts/2025/06/my-post/cover.png',
        name: 'cover.png',
        folder,
      };

      expect(getAssetPublicURL(ownAsset, { pathOnly: true, entry: mockEntry })).toBe('cover.png');
      expect(getCollection).toHaveBeenCalledWith('posts');

      // An asset next to the entry file isn’t in the entry’s folder, so the reader wouldn’t find it
      // for a relative value
      const siblingAsset = { ...ownAsset, path: 'content/posts/2025/06/cover.png' };

      expect(getAssetPublicURL(siblingAsset, { pathOnly: true, entry: mockEntry })).toBeUndefined();
    });

    describe('with an absolute public path of an entry-relative folder', () => {
      // `media_folder: images` with `public_folder: /blog/{{slug}}/images`; the path itself is
      // tested in `entry-relative.test.js`
      const asset = {
        ...mockAsset,
        path: 'content/posts/hello/images/my photo.jpg',
        name: 'my photo.jpg',
        folder: /** @type {any} */ ({
          collectionName: 'posts',
          internalPath: 'content/posts',
          internalSubPath: 'images',
          publicPath: '/blog/{{slug}}/images',
          entryRelative: true,
        }),
      };

      const entry = /** @type {any} */ ({ id: 'hello', slug: 'hello', locales: {} });

      beforeEach(async () => {
        const { getAssetFoldersByPath } = await import('$lib/services/assets/folders');
        const { encodeFilePath } = await import('$lib/services/utils/file');

        vi.mocked(getAssetFoldersByPath).mockReturnValue([asset.folder]);
        vi.mocked(encodeFilePath).mockImplementation((path) => encodeURI(path));
      });

      it('should return the path given for the asset and the entry', async () => {
        const { getEntryRelativePublicPath } = await import('$lib/services/assets/entry-relative');

        vi.mocked(getEntryRelativePublicPath).mockReturnValueOnce(
          '/blog/hello/images/my photo.jpg',
        );

        expect(getAssetPublicURL(asset, { pathOnly: true, entry, locale: 'fr' })).toBe(
          '/blog/hello/images/my photo.jpg',
        );
        expect(getEntryRelativePublicPath).toHaveBeenCalledWith({
          asset,
          folder: asset.folder,
          entry,
          locale: 'fr',
        });
        // No public URL can be given for a link
        expect(getAssetPublicURL(asset, { entry })).toBeUndefined();
      });

      it('should only encode an absolute path with the `encode_file_path` option', async () => {
        const { getEntryRelativePublicPath } = await import('$lib/services/assets/entry-relative');

        mockCmsConfig.output.encode_file_path = true;
        vi.mocked(getEntryRelativePublicPath).mockReturnValueOnce(
          '/blog/hello/images/my photo.jpg',
        );

        expect(getAssetPublicURL(asset, { pathOnly: true, entry })).toBe(
          '/blog/hello/images/my%20photo.jpg',
        );

        // A relative path is stored as is
        vi.mocked(getEntryRelativePublicPath).mockReturnValueOnce('images/my photo.jpg');

        expect(getAssetPublicURL(asset, { pathOnly: true, entry })).toBe('images/my photo.jpg');

        vi.mocked(getEntryRelativePublicPath).mockReturnValueOnce(undefined);

        expect(getAssetPublicURL(asset, { pathOnly: true, entry })).toBeUndefined();
      });
    });

    it('should return relative path for entry-relative asset in sub-folder', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');
      const getPathInfoMock = vi.mocked(getPathInfo);

      // Mock different directories for asset and entry paths
      getPathInfoMock.mockImplementation((path) => {
        if (path.includes('images/photos/photo.jpg')) {
          return {
            dirname: 'assets/images/photos',
            basename: 'photo.jpg',
            filename: 'photo',
            extension: '.jpg',
          };
        }

        return {
          dirname: 'assets/images',
          basename: 'entry.md',
          filename: 'entry',
          extension: '.md',
        };
      });

      const entryRelativeAsset = {
        ...mockAsset,
        path: 'assets/images/photos/photo.jpg',
        name: 'photo.jpg',
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          entryRelative: true,
        },
      };

      const mockEntry = /** @type {any} */ ({
        id: 'test',
        slug: 'test',
        subPath: 'test',
        locales: {
          en: { path: 'assets/images/entry.md' },
        },
      });

      const result = getAssetPublicURL(entryRelativeAsset, {
        pathOnly: true,
        entry: mockEntry,
      });

      expect(result).toBe('photos/photo.jpg');
    });

    it('should return undefined for an asset at the root outside the entry folder', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');
      const getPathInfoMock = vi.mocked(getPathInfo);

      getPathInfoMock.mockImplementation((path) => ({
        dirname: path === 'photo.jpg' ? undefined : 'assets/images',
        basename: 'photo.jpg',
        filename: 'photo',
        extension: '.jpg',
      }));

      const entryRelativeAsset = {
        ...mockAsset,
        path: 'photo.jpg',
        name: 'photo.jpg',
        folder: { ...mockAsset.folder, publicPath: 'images', entryRelative: true },
      };

      const mockEntry = /** @type {any} */ ({
        id: 'test',
        slug: 'test',
        locales: { en: { path: 'assets/images/entry.md' } },
      });

      const result = getAssetPublicURL(entryRelativeAsset, { pathOnly: true, entry: mockEntry });

      expect(result).toBe(undefined);
    });

    it('should resolve a path relative to an entry at the repository root', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');
      const getPathInfoMock = vi.mocked(getPathInfo);

      getPathInfoMock.mockImplementation((path) => ({
        dirname: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : undefined,
        basename: 'photo.jpg',
        filename: 'photo',
        extension: '.jpg',
      }));

      const entryRelativeAsset = {
        ...mockAsset,
        path: 'images/sub/photo.jpg',
        name: 'photo.jpg',
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          internalPath: '',
          entryRelative: true,
        },
      };

      const mockEntry = /** @type {any} */ ({
        id: 'test',
        slug: 'test',
        locales: { en: { path: 'entry.md' } },
      });

      const options = { pathOnly: true, entry: mockEntry };

      expect(getAssetPublicURL(entryRelativeAsset, options)).toBe('images/sub/photo.jpg');

      // An asset next to the entry
      entryRelativeAsset.path = 'photo.jpg';

      expect(getAssetPublicURL(entryRelativeAsset, options)).toBe('photo.jpg');
    });

    it('should resolve a path in an entry-relative folder at the root without an entry', async () => {
      const { createPath } = await import('$lib/services/utils/file');

      vi.mocked(createPath).mockReturnValue('images/photo.jpg');

      const entryRelativeAsset = {
        ...mockAsset,
        path: 'images/photo.jpg',
        name: 'photo.jpg',
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          internalPath: '',
          internalSubPath: 'images',
          entryRelative: true,
        },
      };

      expect(getAssetPublicURL(entryRelativeAsset, { pathOnly: true })).toBe('images/photo.jpg');
    });

    it('should return undefined for entry-relative asset when pathOnly is false', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');
      const getPathInfoMock = vi.mocked(getPathInfo);

      getPathInfoMock.mockImplementation(() => ({
        dirname: 'assets/images',
        basename: 'file',
        filename: 'file',
        extension: '.ext',
      }));

      const entryRelativeAsset = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          entryRelative: true,
        },
      };

      const mockEntry = /** @type {any} */ ({
        id: 'test',
        slug: 'test',
        locales: {
          en: { path: 'assets/images/entry.md' },
        },
      });

      const result = getAssetPublicURL(entryRelativeAsset, {
        pathOnly: false,
        entry: mockEntry,
      });

      expect(result).toBe(undefined);
    });

    it('should handle template tags in path', async () => {
      const templateAsset = {
        ...mockAsset,
        path: 'assets/images/post-slug/test.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'assets/images/{{slug}}',
          publicPath: '/public/{{slug}}',
          hasTemplateTags: true,
        },
      };

      const result = getAssetPublicURL(templateAsset, { pathOnly: true });

      expect(result).toBe('/public/post-slug/test.jpg');
    });

    it('should preserve the slash between slug folder and filename with template tags', () => {
      // Regression: the slash separating the slug-named folder from the filename must not
      // be consumed during path replacement, e.g. `/@assets/images/666-test/photo.jpg`
      // and not `/@assets/images/666-testphoto.jpg`.
      const templateAsset = {
        ...mockAsset,
        path: 'src/assets/images/666-test/my-image.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'src/assets/images/{{slug}}',
          publicPath: '/@assets/images/{{slug}}',
          hasTemplateTags: true,
        },
      };

      const result = getAssetPublicURL(templateAsset, { pathOnly: true });

      expect(result).toBe('/@assets/images/666-test/my-image.jpg');
    });

    it('should keep the literal text around a template tag in a path segment', () => {
      const templateAsset = {
        ...mockAsset,
        path: 'static/images/post-hello/a.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'static/images/post-{{slug}}',
          publicPath: '/images/post-{{slug}}',
          hasTemplateTags: true,
        },
      };

      expect(getAssetPublicURL(templateAsset, { pathOnly: true })).toBe('/images/post-hello/a.jpg');
    });

    it('should handle several template tags, repeated or with a transformation', () => {
      const templateAsset = {
        ...mockAsset,
        path: 'static/2024-hello/hello/a.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'static/{{year}}-{{slug | lower}}/{{slug | lower}}',
          publicPath: '/{{slug | lower}}/{{year}}',
          hasTemplateTags: true,
        },
      };

      expect(getAssetPublicURL(templateAsset, { pathOnly: true })).toBe('/hello/2024/a.jpg');
    });

    it('should leave a tag only found in the public path as is', () => {
      const templateAsset = {
        ...mockAsset,
        path: 'static/hello/a.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'static/{{slug}}',
          publicPath: '/{{locale}}/{{slug}}',
          hasTemplateTags: true,
        },
      };

      expect(getAssetPublicURL(templateAsset, { pathOnly: true })).toBe('/{{locale}}/hello/a.jpg');
    });

    it('should prefix the public path to an asset in a root media folder', () => {
      const rootAsset = {
        ...mockAsset,
        path: 'photo.jpg',
        name: 'photo.jpg',
        folder: { ...mockAsset.folder, internalPath: '', publicPath: '/' },
      };

      expect(getAssetPublicURL(rootAsset, { pathOnly: true })).toBe('/photo.jpg');

      rootAsset.folder = { ...rootAsset.folder, publicPath: '/uploads' };

      expect(getAssetPublicURL(rootAsset, { pathOnly: true })).toBe('/uploads/photo.jpg');
    });

    it('should return a bare path for an empty public folder, which is special', () => {
      const asset = {
        ...mockAsset,
        path: 'static/images/sub/photo.jpg',
        name: 'photo.jpg',
        folder: { ...mockAsset.folder, internalPath: 'static/images', publicPath: '' },
      };

      const options = { pathOnly: true, allowSpecial: true };

      expect(getAssetPublicURL(asset, options)).toBe('sub/photo.jpg');
      expect(getAssetPublicURL(asset, { pathOnly: true })).toBeUndefined();

      // A root media folder
      asset.path = 'photo.jpg';
      asset.folder = { ...asset.folder, internalPath: '' };

      expect(getAssetPublicURL(asset, options)).toBe('photo.jpg');
    });

    it('should encode file path when encoding is enabled', async () => {
      const { encodeFilePath } = await import('$lib/services/utils/file');

      vi.mocked(encodeFilePath).mockReturnValue('/encoded/path/test.jpg');

      mockCmsConfig.output.encode_file_path = true;

      const result = getAssetPublicURL(mockAsset, { pathOnly: true });

      expect(vi.mocked(encodeFilePath)).toHaveBeenCalled();
      expect(result).toBe('/encoded/path/test.jpg');
    });

    it('should return undefined for non-linkable paths unless allowSpecial is true', () => {
      const specialAsset = {
        ...mockAsset,
        path: '@special/test.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: '@special',
          publicPath: '@public',
        },
      };

      const resultWithoutSpecial = getAssetPublicURL(specialAsset);
      const resultWithSpecial = getAssetPublicURL(specialAsset, { allowSpecial: true });

      expect(resultWithoutSpecial).toBe(undefined);
      expect(resultWithSpecial).toBe('https://example.com@public/test.jpg');
    });

    it('should search for asset folder by collection when collectionName is defined (line 166)', async () => {
      const { getAssetFoldersByPath } = await import('$lib/services/assets/folders');

      const collectionFolder = createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'posts/media',
        publicPath: '/posts/media',
      });

      vi.mocked(getAssetFoldersByPath).mockReturnValue([collectionFolder]);

      const assetWithCollection = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          collectionName: 'posts', // Force the search path
        },
      };

      const result = getAssetPublicURL(assetWithCollection, { pathOnly: true });

      // Verify that getAssetFoldersByPath was called to search for the folder
      expect(getAssetFoldersByPath).toHaveBeenCalledWith(assetWithCollection.path);
      expect(result).toBeDefined();
    });
  });

  describe('getAssetDetails', () => {
    beforeEach(async () => {
      const { getMediaMetadata } = await import('$lib/services/utils/media');

      vi.mocked(getMediaMetadata).mockResolvedValue({
        dimensions: { width: 800, height: 600 },
        duration: undefined,
        createdDate: undefined,
        coordinates: undefined,
      });
    });

    it('should return asset details with metadata for media files', async () => {
      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      const result = await getAssetDetails(assetWithHandle);

      expect(result).toEqual({
        coordinates: undefined,
        createdDate: undefined,
        dimensions: { width: 800, height: 600 },
        duration: undefined,
        publicURL: 'https://example.com/assets/images/test.jpg',
        repoBlobURL: 'https://example.com/blobs/assets/images/test.jpg',
      });
    });

    it('should not fetch metadata for non-media files', async () => {
      const { getMediaMetadata } = await import('$lib/services/utils/media');

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.txt', { type: 'text/plain' })),
      };

      const textAsset = {
        ...mockAsset,
        name: 'test.txt',
        kind: 'document',
        handle: mockHandle,
      };

      await getAssetDetails(textAsset);

      expect(vi.mocked(getMediaMetadata)).not.toHaveBeenCalled();
    });

    it('should handle missing repository blobBaseURL', async () => {
      mockBackend.repository.blobBaseURL = undefined;

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      const result = await getAssetDetails(assetWithHandle);

      expect(result.repoBlobURL).toBe(undefined);
    });

    it('should skip the metadata when no blob URL can be created', async () => {
      const { getMediaMetadata } = await import('$lib/services/utils/media');

      // @ts-ignore
      vi.mocked(URL.createObjectURL).mockReturnValue(undefined);

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const result = await getAssetDetails({ ...mockAsset, handle: mockHandle });

      expect(vi.mocked(getMediaMetadata)).not.toHaveBeenCalled();
      expect(result.publicURL).toBe('https://example.com/assets/images/test.jpg');
    });

    it('should collect the metadata only once per file', async () => {
      const { getMediaMetadata } = await import('$lib/services/utils/media');

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithHandle = { ...mockAsset, handle: mockHandle };

      const [details1, details2] = await Promise.all([
        getAssetDetails(assetWithHandle),
        getAssetDetails(assetWithHandle),
      ]);

      await getAssetDetails(assetWithHandle);

      expect(details2).toEqual(details1);
      expect(vi.mocked(getMediaMetadata)).toHaveBeenCalledTimes(1);
    });

    it('should resolve the URLs per call rather than caching them with the metadata', async () => {
      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const original = { ...mockAsset, handle: mockHandle };
      // A copy of the same file elsewhere in the repository shares its SHA but not its URLs
      const copy = { ...original, path: 'assets/images/copy.jpg', name: 'copy.jpg' };
      const details1 = await getAssetDetails(original);
      const details2 = await getAssetDetails(copy);

      expect(details1.dimensions).toEqual(details2.dimensions);
      expect(details1.publicURL).toBe('https://example.com/assets/images/test.jpg');
      expect(details2.publicURL).toBe('https://example.com/assets/images/copy.jpg');
      expect(details2.repoBlobURL).toBe('https://example.com/blobs/assets/images/copy.jpg');
    });

    it('should collect the metadata of an asset without a SHA every time', async () => {
      const { getMediaMetadata } = await import('$lib/services/utils/media');

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithoutSHA = { ...mockAsset, sha: undefined, handle: mockHandle };

      await getAssetDetails(assetWithoutSHA);
      await getAssetDetails(assetWithoutSHA);

      expect(vi.mocked(getMediaMetadata)).toHaveBeenCalledTimes(2);
    });

    it('should not cache a failed metadata collection', async () => {
      const { getMediaMetadata } = await import('$lib/services/utils/media');
      const assetWithoutHandle = { ...mockAsset, handle: undefined, blobURL: undefined };

      mockBackend.fetchBlob.mockResolvedValueOnce(null);
      mockBackend.fetchBlob.mockResolvedValueOnce(new Blob(['test'], { type: 'image/jpeg' }));

      const error = vi.spyOn(console, 'error').mockImplementation(() => {});

      // The media metadata is left out
      expect((await getAssetDetails(assetWithoutHandle)).dimensions).toBeUndefined();
      expect(error).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Failed to retrieve blob' }),
      );

      const result = await getAssetDetails(assetWithoutHandle);

      expect(result.dimensions).toEqual({ width: 800, height: 600 });
      expect(vi.mocked(getMediaMetadata)).toHaveBeenCalledTimes(1);
    });
  });

  describe('defaultAssetDetails', () => {
    it('should have correct default values', () => {
      expect(defaultAssetDetails).toEqual({
        publicURL: undefined,
        repoBlobURL: undefined,
        dimensions: undefined,
        duration: undefined,
        usedEntries: [],
      });
    });
  });

  describe('uncovered edge cases', () => {
    it('should throw error when file handle getFile fails (line 56)', async () => {
      const mockHandle = {
        getFile: vi.fn(async () => {
          throw new Error('Handle error');
        }),
      };

      const assetWithFailingHandle = {
        ...mockAsset,
        file: undefined,
        blobURL: undefined,
        handle: mockHandle,
      };

      await expect(getAssetBlob(assetWithFailingHandle)).rejects.toThrow(
        'Failed to retrieve blob from file handle',
      );
    });

    it('should throw the same error when the SVG file from a handle cannot be read', async () => {
      const { createInertSVG } = await import('$lib/services/utils/media/image/svg');
      const file = new File(['<svg/>'], 'test.svg', { type: 'image/svg+xml' });

      vi.mocked(createInertSVG).mockRejectedValue(new DOMException('Gone', 'NotFoundError'));

      await expect(
        getAssetBlob({
          ...mockAsset,
          name: 'test.svg',
          file: undefined,
          blobURL: undefined,
          handle: { getFile: vi.fn(async () => file) },
        }),
      ).rejects.toThrow('Failed to retrieve blob from file handle');
    });

    it('should handle undefined thumbnail DB gracefully', async () => {
      mockBackend.repository.databaseName = undefined;

      const result = await getAssetThumbnailURL(mockAsset, { cacheOnly: true });

      expect(result).toBe(undefined);
    });

    it('should handle missing publicPath in getAssetPublicURL', () => {
      const assetWithoutPublicPath = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          publicPath: undefined,
        },
      };

      const result = getAssetPublicURL(assetWithoutPublicPath, { pathOnly: true });

      expect(result).toBeDefined();
      expect(result).toContain('test.jpg');
    });

    it('should handle root public path (/) in getAssetPublicURL', () => {
      const assetWithRootPublicPath = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          publicPath: '/',
        },
      };

      const result = getAssetPublicURL(assetWithRootPublicPath, { pathOnly: true });

      expect(result).toBeDefined();
      expect(result).toContain('test.jpg');
    });

    it('should handle mime.getType returning null', async () => {
      const { default: mime } = await import('$lib/services/utils/mime');
      const mimeMock = vi.mocked(mime);

      mimeMock.getType.mockReturnValue(null);

      const remoteBlobData = new Uint8Array([1, 2, 3, 4]);
      const remoteBlob = new Blob([remoteBlobData], { type: 'application/octet-stream' });

      mockBackend.fetchBlob.mockResolvedValue(remoteBlob);

      const result = await getAssetBlob(mockAsset);

      expect(result).toBeInstanceOf(Blob);
      expect(result.type).toBe('application/octet-stream');
    });

    it('should handle backend.fetchBlob returning undefined', async () => {
      mockBackend.fetchBlob.mockResolvedValue(undefined);

      const assetWithoutHandle = {
        ...mockAsset,
        handle: undefined,
        blobURL: undefined,
      };

      await expect(getAssetBlob(assetWithoutHandle)).rejects.toThrow('Failed to retrieve blob');
    });

    it('should get media metadata for audio files', async () => {
      const { getMediaMetadata } = await import('$lib/services/utils/media');

      vi.mocked(getMediaMetadata).mockResolvedValue({
        duration: 120,
        dimensions: undefined,
        createdDate: undefined,
        coordinates: undefined,
      });

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'audio.mp3', { type: 'audio/mpeg' })),
      };

      const audioAsset = {
        ...mockAsset,
        name: 'audio.mp3',
        kind: 'audio',
        handle: mockHandle,
      };

      const result = await getAssetDetails(audioAsset);

      expect(vi.mocked(getMediaMetadata)).toHaveBeenCalled();
      expect(result.duration).toBe(120);
    });

    it('should return undefined blobURL when getAssetBlob returns without setting blobURL', async () => {
      const { getAssetByPath } = await import('$lib/services/assets');

      // Disable Cloudinary to test asset blob retrieval
      // @ts-ignore
      vi.mocked(cloudStorageModule.allCloudStorageServices.cloudinary.isEnabled).mockReturnValue(
        false,
      );

      // Create an asset that would fail blobURL generation
      const assetWithNoBlob = {
        ...mockAsset,
        file: undefined,
        handle: undefined,
        blobURL: undefined,
      };

      mockBackend.fetchBlob.mockResolvedValue(null);

      vi.mocked(getAssetByPath).mockReturnValue(assetWithNoBlob);

      await expect(
        getMediaFieldURL({
          value: 'test.jpg',
          collectionName: 'posts',
        }),
      ).rejects.toThrow('Failed to retrieve blob');
    });

    it('should handle missing mime type in blob creation', async () => {
      const { default: mime } = await import('$lib/services/utils/mime');

      vi.mocked(mime).getType.mockReturnValue('application/octet-stream');

      const remoteBlobData = new Uint8Array([1, 2, 3]);
      const remoteBlob = new Blob([remoteBlobData], { type: 'application/octet-stream' });

      mockBackend.fetchBlob.mockResolvedValue(remoteBlob);

      const result = await getAssetBlob(mockAsset);

      expect(result).toBeInstanceOf(Blob);
      expect(result).not.toBeNull();
    });

    it('should use fallback to global asset folder when collection folder not found', async () => {
      const { getAssetFoldersByPath } = await import('$lib/services/assets/folders');

      // Return empty array to force fallback to global folder
      vi.mocked(getAssetFoldersByPath).mockReturnValue([]);

      const assetWithCollection = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          collectionName: 'posts',
        },
      };

      const result = getAssetPublicURL(assetWithCollection, { pathOnly: true });

      expect(result).toBeDefined();
    });

    it('should use the asset’s own folder when neither a collection nor a global folder is found', async () => {
      const { getAssetFoldersByPath } = await import('$lib/services/assets/folders');

      // Without the global `media_folder` option, there is no global folder
      vi.mocked(getAssetFoldersByPath).mockReturnValue([]);
      mockGlobalAssetFolder.current = undefined;

      const assetWithCollection = {
        ...mockAsset,
        path: 'static/posts/test.jpg',
        folder: {
          ...mockAsset.folder,
          collectionName: 'posts',
          internalPath: 'static/posts',
          publicPath: '/posts',
        },
      };

      expect(getAssetPublicURL(assetWithCollection, { pathOnly: true })).toBe('/posts/test.jpg');
    });

    it('should handle undefined baseURL in cmsConfig', () => {
      mockCmsConfig._baseURL = undefined;

      const result = getAssetPublicURL(mockAsset);

      expect(result).toBeDefined();
      expect(result).toContain('assets/images/test.jpg');
    });

    it('should handle empty baseURL in cmsConfig', () => {
      mockCmsConfig._baseURL = '';

      const result = getAssetPublicURL(mockAsset, { pathOnly: true });

      expect(result).toBe('/assets/images/test.jpg');
    });

    it('should handle undefined output config in cmsConfig', () => {
      mockCmsConfig.output = undefined;

      const result = getAssetPublicURL(mockAsset, { pathOnly: true });

      expect(result).toBeDefined();
    });

    it('should handle asset with null/undefined internal path', () => {
      const assetWithoutInternalPath = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          internalPath: undefined,
        },
      };

      const result = getAssetPublicURL(assetWithoutInternalPath, { pathOnly: true });

      expect(result).toBeDefined();
    });

    it('should look up the entries by the asset itself in an entry-relative folder', async () => {
      const { getEntriesByAssets } = await import('$lib/services/assets/references');

      vi.mocked(getEntriesByAssets).mockResolvedValue([[]]);

      const entryRelativeAsset = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          entryRelative: true,
        },
      };

      const result = await getAssetUsedEntries(entryRelativeAsset);

      // A path relative to the entry would match the same path in any entry, so a value only
      // refers to the asset when it resolves to it
      expect(result).toEqual([]);
      expect(vi.mocked(getEntriesByAssets)).toHaveBeenCalledWith([{ asset: entryRelativeAsset }], {
        entries: expect.any(Array),
      });
    });

    it('should look up the used entries by the public path of the asset', async () => {
      const { getEntriesByAssets } = await import('$lib/services/assets/references');

      const mockUsedEntry = /** @type {any} */ ({
        id: 'entry-1',
        slug: 'test-entry',
        subPath: 'test',
        locales: { en: { path: 'en/entry.md' } },
      });

      vi.mocked(getEntriesByAssets).mockResolvedValue([[mockUsedEntry]]);

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      const result = await getAssetUsedEntries(assetWithHandle);

      expect(vi.mocked(getEntriesByAssets)).toHaveBeenCalledWith([{ url: expect.any(String) }], {
        entries: expect.any(Array),
      });
      expect(result).toContain(mockUsedEntry);
    });

    it('should return public URL when blobURL is undefined', async () => {
      const { getAssetByPath } = await import('$lib/services/assets');

      const assetWithoutBlobURL = {
        ...mockAsset,
        file: undefined,
        handle: undefined,
        blobURL: undefined,
      };

      // Mock to prevent actual blob generation
      mockBackend.fetchBlob.mockResolvedValue(null);

      vi.mocked(getAssetByPath).mockReturnValue(assetWithoutBlobURL);

      try {
        await getMediaFieldURL({
          value: 'test.jpg',
          collectionName: 'posts',
        });
      } catch {
        // Expected to fail due to null blob
      }
    });

    it('should return thumbnail or fallback to public URL', async () => {
      const { getAssetByPath } = await import('$lib/services/assets');
      const { transformImage } = await import('$lib/services/utils/media/image/transform');

      // Disable Cloudinary to test thumbnail generation for relative paths
      // @ts-ignore
      vi.mocked(cloudStorageModule.allCloudStorageServices.cloudinary.isEnabled).mockReturnValue(
        false,
      );

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      vi.mocked(transformImage).mockResolvedValue(new Blob(['thumbnail']));

      vi.mocked(getAssetByPath).mockReturnValue(assetWithHandle);

      const result = await getMediaFieldURL({
        value: 'test.jpg',
        collectionName: 'posts',
        thumbnail: true,
      });

      expect(result).toBe('blob:mock-url');
    });

    it('should handle video asset thumbnail generation', async () => {
      const mockIndexedDB = {
        get: vi.fn().mockResolvedValue(undefined),
        set: vi.fn(),
      };

      const { IndexedDB } = await import('@sveltia/utils/storage');

      /** @type {any} */
      class MockIndexedDB {
        /**
         * Creates a mock IndexedDB instance.
         */
        constructor() {
          Object.assign(this, mockIndexedDB);
        }
      }

      // @ts-expect-error - Constructor signature mismatch
      vi.mocked(IndexedDB).mockImplementation(MockIndexedDB);

      const { transformImage } = await import('$lib/services/utils/media/image/transform');

      vi.mocked(transformImage).mockResolvedValue(new Blob(['thumbnail']));

      const mockHandle = {
        getFile: vi.fn(async () => new File(['video content'], 'test.mp4', { type: 'video/mp4' })),
      };

      const videoAsset = {
        ...mockAsset,
        name: 'test.mp4',
        kind: 'video',
        handle: mockHandle,
      };

      const result = await getAssetThumbnailURL(videoAsset);

      expect(result).toBe('blob:mock-url');
      expect(vi.mocked(transformImage)).toHaveBeenCalled();
    });

    it('should handle asset with collection name from folder', async () => {
      const { getAssetFoldersByPath } = await import('$lib/services/assets/folders');

      const collectionFolder = createMockAssetFolder({
        collectionName: 'blog',
        internalPath: 'blog/media',
        publicPath: '/blog/media',
      });

      // Mock to find a folder with collectionName
      vi.mocked(getAssetFoldersByPath).mockReturnValue([collectionFolder]);

      const assetWithCollectionFolder = {
        ...mockAsset,
        path: 'blog/media/image.jpg',
        folder: {
          ...mockAsset.folder,
          collectionName: 'blog',
          internalPath: 'blog/media',
          publicPath: '/blog/media',
        },
      };

      const result = getAssetPublicURL(assetWithCollectionFolder, { pathOnly: true });

      expect(result).toBeDefined();
      expect(getAssetFoldersByPath).toHaveBeenCalledWith(assetWithCollectionFolder.path);
    });

    it('should handle special path without allowSpecial flag', () => {
      const specialAsset = {
        ...mockAsset,
        path: '@alias/test.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: '@alias',
          publicPath: '@public',
        },
      };

      const result = getAssetPublicURL(specialAsset);

      expect(result).toBeUndefined();
    });

    it('should include baseURL in the final URL', () => {
      mockCmsConfig._baseURL = 'https://custom.example.com';

      const result = getAssetPublicURL(mockAsset);

      expect(result).toContain('https://custom.example.com');
    });

    it('should return path only without baseURL when pathOnly is true', () => {
      mockCmsConfig._baseURL = 'https://custom.example.com';

      const result = getAssetPublicURL(mockAsset, { pathOnly: true });

      expect(result).not.toContain('https://');
      expect(result).toContain('/assets/images/test.jpg');
    });

    it('should handle missing repository in backend', async () => {
      mockBackend.repository = undefined;

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      const result = await getAssetDetails(assetWithHandle);

      expect(result.repoBlobURL).toBeUndefined();
    });

    it('should handle missing databaseName in backend repository', async () => {
      mockBackend.repository.databaseName = null;

      const result = await getAssetThumbnailURL(mockAsset, { cacheOnly: true });

      expect(result).toBeUndefined();
    });

    it('should execute template tag replacement correctly', async () => {
      const templateAsset = {
        ...mockAsset,
        path: 'assets/images/my-post/featured.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'assets/images/{{slug}}',
          publicPath: '/images/{{slug}}',
          hasTemplateTags: true,
        },
      };

      const result = getAssetPublicURL(templateAsset, { pathOnly: true });

      expect(result).toBeDefined();
      expect(result).toContain('featured.jpg');
    });

    it('should return asset name for matching entry-relative path', async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');

      // Mock getPathInfo to return matching dirname
      vi.mocked(getPathInfo).mockImplementation((path) => {
        if (path === 'assets/images/test.jpg') {
          return {
            dirname: 'assets/images',
            basename: 'test.jpg',
            filename: 'test',
            extension: '.jpg',
          };
        }

        return {
          dirname: 'assets/images',
          basename: 'entry.md',
          filename: 'entry',
          extension: '.md',
        };
      });

      const entryRelativeAsset = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          entryRelative: true,
        },
      };

      const mockEntry = /** @type {any} */ ({
        id: 'test-entry',
        slug: 'test',
        subPath: 'test',
        locales: {
          en: { path: 'assets/images/entry.md' },
        },
      });

      const result = getAssetPublicURL(entryRelativeAsset, {
        pathOnly: true,
        entry: mockEntry,
      });

      expect(result).toBe('test.jpg');
    });

    it('should return public URL without baseURL for path-only requests', () => {
      mockCmsConfig._baseURL = 'https://example.org';

      const result = getAssetPublicURL(mockAsset, { pathOnly: true });

      expect(result).not.toContain('example.org');
    });

    it('should preserve trailing slash in internal path matching', () => {
      const assetInSubdir = {
        ...mockAsset,
        path: 'assets/images/subfolder/file.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'assets/images',
          publicPath: '/media',
        },
      };

      const result = getAssetPublicURL(assetInSubdir, { pathOnly: true });

      expect(result).toBeDefined();
    });

    it('should resolve the used entries looked up asynchronously', async () => {
      const { getEntriesByAssets } = await import('$lib/services/assets/references');

      const usedEntries = /** @type {any} */ ([
        {
          id: 'entry-1',
          slug: 'post-1',
          subPath: 'test',
          locales: { en: { path: 'en/post.md', slug: 'post', content: {} } },
        },
      ]);

      vi.mocked(getEntriesByAssets).mockResolvedValue([usedEntries]);

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      const result = await getAssetUsedEntries(assetWithHandle);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('entry-1');
    });

    it('should handle asset blob caching', async () => {
      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithBlobURL = {
        ...mockAsset,
        blobURL: 'blob:existing-url',
        handle: mockHandle,
      };

      // First call returns blob from blobURL
      const result1 = await getAssetBlobURL(assetWithBlobURL);

      expect(result1).toBe('blob:existing-url');
      // getFile should not be called when blobURL exists
      expect(mockHandle.getFile).not.toHaveBeenCalled();
    });

    it('should not encode path when encoding is disabled', async () => {
      const { encodeFilePath } = await import('$lib/services/utils/file');

      mockCmsConfig.output.encode_file_path = false;

      const result = getAssetPublicURL(mockAsset, { pathOnly: true });

      expect(vi.mocked(encodeFilePath)).not.toHaveBeenCalled();
      expect(result).toContain('/assets/images/test.jpg');
    });

    it('should handle defaultAssetDetails export', () => {
      expect(defaultAssetDetails).toHaveProperty('publicURL');
      expect(defaultAssetDetails).toHaveProperty('repoBlobURL');
      expect(defaultAssetDetails).toHaveProperty('dimensions');
      expect(defaultAssetDetails).toHaveProperty('duration');
      expect(defaultAssetDetails).toHaveProperty('usedEntries');
      expect(defaultAssetDetails.usedEntries).toEqual([]);
    });

    it('should handle document-type asset with metadata', async () => {
      const { getMediaMetadata } = await import('$lib/services/utils/media');

      vi.mocked(getMediaMetadata).mockResolvedValue({
        dimensions: undefined,
        duration: undefined,
        createdDate: undefined,
        coordinates: undefined,
      });

      const mockHandle = {
        getFile: vi.fn(
          async () => new File(['content'], 'document.pdf', { type: 'application/pdf' }),
        ),
      };

      const documentAsset = {
        ...mockAsset,
        name: 'document.pdf',
        kind: 'document',
        handle: mockHandle,
      };

      await getAssetDetails(documentAsset);

      expect(vi.mocked(getMediaMetadata)).not.toHaveBeenCalled();
    });

    it('should handle replaceAll in template tag replacement', async () => {
      const templateAsset = {
        ...mockAsset,
        path: 'assets/images/post1/test.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'assets/images/{{slug}}',
          publicPath: '/media/{{slug}}/files',
          hasTemplateTags: true,
        },
      };

      const result = getAssetPublicURL(templateAsset, { pathOnly: true });

      expect(result).toBeDefined();
      expect(result).toContain('test.jpg');
    });

    it('should handle optional chaining with undefined repository', async () => {
      mockBackend.repository = undefined;

      const mockHandle = {
        getFile: vi.fn(async () => new File(['content'], 'test.jpg', { type: 'image/jpeg' })),
      };

      const assetWithHandle = {
        ...mockAsset,
        handle: mockHandle,
      };

      const result = await getAssetDetails(assetWithHandle);

      expect(result.repoBlobURL).toBeUndefined();
      expect(result.publicURL).toBeDefined();
    });

    it('should return undefined for entry-relative asset without pathOnly', () => {
      const entryRelativeAsset = {
        ...mockAsset,
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          entryRelative: true,
        },
      };

      const result = getAssetPublicURL(entryRelativeAsset, { entry: undefined });

      expect(result).toBeUndefined();
    });

    it('should handle external media URLs in getMediaFieldURL', async () => {
      const httpUrl = 'https://cdn.example.com/image.jpg';
      const dataUrl = 'data:image/png;base64,abc';

      const httpResult = await getMediaFieldURL({
        value: httpUrl,
        collectionName: 'test',
      });

      expect(httpResult).toBe(httpUrl);

      const dataResult = await getMediaFieldURL({
        value: dataUrl,
        collectionName: 'test',
      });

      expect(dataResult).toBe(dataUrl);
    });

    it('should return undefined when entry-relative asset path is outside entry folder', async () => {
      // Covers L189 false branch: asset.path.startsWith(prefix) ? ... : undefined
      // This happens when assetFolderPath !== entryFolderPath but the asset path
      // does NOT start with `${entryFolderPath}/`
      const { getPathInfo } = await import('@sveltia/utils/file');
      const getPathInfoMock = vi.mocked(getPathInfo);

      getPathInfoMock.mockImplementation((path) => {
        if (path.includes('other/assets/photo.jpg')) {
          return {
            dirname: 'other/assets',
            basename: 'photo.jpg',
            filename: 'photo',
            extension: '.jpg',
          };
        }

        return {
          dirname: 'blog/posts',
          basename: 'entry.md',
          filename: 'entry',
          extension: '.md',
        };
      });

      const disjointAsset = {
        ...mockAsset,
        path: 'other/assets/photo.jpg',
        folder: {
          ...mockAsset.folder,
          publicPath: 'images',
          entryRelative: true,
        },
      };

      const mockEntry = /** @type {any} */ ({
        id: 'test',
        slug: 'test',
        locales: {
          en: { path: 'blog/posts/entry.md' },
        },
      });

      const result = getAssetPublicURL(disjointAsset, {
        pathOnly: true,
        entry: mockEntry,
      });

      // 'other/assets/photo.jpg' does NOT start with 'blog/posts/' → returns undefined
      expect(result).toBeUndefined();
    });

    it('should use empty string fallback when internalPath is undefined with template tags', () => {
      // Covers L202 false branch: asset.folder.internalPath ?? ''
      const templateAssetNoInternalPath = {
        ...mockAsset,
        path: '/public/my-post/photo.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: undefined,
          publicPath: '/public/{{slug}}',
          hasTemplateTags: true,
        },
      };

      // Should not throw and return a defined value
      const result = getAssetPublicURL(templateAssetNoInternalPath, { pathOnly: true });

      expect(result).toBeDefined();
    });

    it('should use empty string fallback when publicPath is undefined with template tags', () => {
      // Covers L207 false branch: publicPath?.replaceAll(...) ?? ''
      const templateAssetNoPublicPath = {
        ...mockAsset,
        path: 'assets/images/my-post/photo.jpg',
        folder: {
          ...mockAsset.folder,
          internalPath: 'assets/images/{{slug}}',
          publicPath: undefined,
          hasTemplateTags: true,
        },
      };

      // Should not throw; publicPath is undefined so the replacement target is ''
      const result = getAssetPublicURL(templateAssetNoPublicPath, {
        pathOnly: true,
        allowSpecial: true,
      });

      expect(result).toBeDefined();
    });

    it('should fall back to public URL when getAssetBlobURL returns undefined', async () => {
      // Covers L293 false branch: (...) ?? getAssetPublicURL(asset)
      // getAssetBlobURL returns undefined when URL.createObjectURL returns undefined
      const { getAssetByPath } = await import('$lib/services/assets');

      // @ts-ignore
      global.URL = {
        createObjectURL: vi.fn().mockReturnValue(undefined),
        revokeObjectURL: vi.fn(),
      };

      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const assetWithFile = {
        ...mockAsset,
        file: mockFile,
        blobURL: undefined,
      };

      vi.mocked(getAssetByPath).mockReturnValue(assetWithFile);

      const result = await getMediaFieldURL({
        value: 'test.jpg',
        collectionName: 'posts',
      });

      // blobURL is undefined (createObjectURL returned undefined), falls back to publicURL
      expect(result).toBe('https://example.com/assets/images/test.jpg');
    });
  });

  describe('encodePublicPath', () => {
    it('should return the path as is unless the encoding is enabled', async () => {
      const { encodeFilePath } = await import('$lib/services/utils/file');

      mockCmsConfigState.current = {};
      expect(encodePublicPath('/images/a b.jpg')).toBe('/images/a b.jpg');
      expect(encodeFilePath).not.toHaveBeenCalled();
    });

    it('should encode the path if the encoding is enabled', async () => {
      const { encodeFilePath } = await import('$lib/services/utils/file');

      vi.mocked(encodeFilePath).mockReturnValueOnce('/images/a%20b.jpg');
      mockCmsConfigState.current = { output: { encode_file_path: true } };
      expect(encodePublicPath('/images/a b.jpg')).toBe('/images/a%20b.jpg');
      expect(encodeFilePath).toHaveBeenCalledWith('/images/a b.jpg');
    });
  });

  describe('getFolderPublicPath', () => {
    /** @type {any} */
    const folder = { internalPath: 'static/images', publicPath: '/images' };

    beforeEach(() => {
      mockCmsConfigState.current = {};
    });

    it('should return the public path of the folder root', () => {
      expect(getFolderPublicPath({ folder, subfolderPath: '' })).toBe('/images');
    });

    it('should append the subfolder path', () => {
      expect(getFolderPublicPath({ folder, subfolderPath: 'gallery/2024' })).toBe(
        '/images/gallery/2024',
      );
    });

    it('should drop a trailing slash of the public path', () => {
      expect(
        getFolderPublicPath({ folder: { ...folder, publicPath: '/images/' }, subfolderPath: 'a' }),
      ).toBe('/images/a');
    });

    it('should return the root path for a folder published at the root', () => {
      expect(
        getFolderPublicPath({ folder: { ...folder, publicPath: '/' }, subfolderPath: '' }),
      ).toBe('/');
      expect(
        getFolderPublicPath({ folder: { ...folder, publicPath: '/' }, subfolderPath: 'gallery' }),
      ).toBe('/gallery');
    });

    it('should handle a folder without a public path', () => {
      expect(
        getFolderPublicPath({ folder: { ...folder, publicPath: undefined }, subfolderPath: '' }),
      ).toBe('/');
    });

    it('should encode the path when `encode_file_path` is enabled', async () => {
      const { encodeFilePath } = await import('$lib/services/utils/file');

      vi.mocked(encodeFilePath).mockReturnValue('/images/my%20gallery');
      mockCmsConfigState.current = { output: { encode_file_path: true } };

      expect(getFolderPublicPath({ folder, subfolderPath: 'my gallery' })).toBe(
        '/images/my%20gallery',
      );
      expect(vi.mocked(encodeFilePath)).toHaveBeenCalledWith('/images/my gallery');
    });
  });

  describe('revokeAssetBlobURLIfNeeded', () => {
    /** @type {any} */
    let mockAssets;
    /**
     * Build a stand-in for the `NodeList` returned by `querySelectorAll`.
     * @param {string[]} srcs Blob URLs the elements are displaying.
     * @returns {any} Element list.
     */
    const mockElements = (srcs) => srcs.map((src) => ({ getAttribute: () => src }));

    beforeEach(() => {
      vi.clearAllMocks();
      // The mocked animation frame doesn’t reliably drain the queue, so start each case clean
      _resetRevocationQueue();

      // Create mock assets for store
      mockAssets = [
        { blobURL: 'blob:url-1', path: 'assets/1.jpg', name: '1.jpg' },
        { blobURL: 'blob:url-2', path: 'assets/2.jpg', name: '2.jpg' },
        { blobURL: 'blob:url-3', path: 'assets/3.jpg', name: '3.jpg' },
      ];

      // Mock window.requestAnimationFrame to execute callback immediately
      // @ts-ignore
      global.window = {
        requestAnimationFrame: vi.fn((callback) => {
          callback();
          return 1;
        }),
      };

      // Mock document.querySelectorAll, which the batched flush uses to find the blob URLs that
      // are still on screen
      global.document = /** @type {any} */ ({
        querySelectorAll: vi.fn(() => /** @type {any} */ ([])),
      });

      // Read `mockAssets` lazily, because some tests reassign it
      Object.defineProperty(mockAllAssets, 'current', {
        configurable: true,
        get: () => mockAssets,
        set: (assets) => {
          mockAssets = assets;
        },
      });
    });

    afterEach(() => {
      // @ts-ignore
      delete global.window;
      // @ts-ignore
      delete global.document;
    });

    it('should do nothing if asset does not have a blobURL', () => {
      const assetWithoutBlobURL = /** @type {any} */ ({
        path: 'assets/test.jpg',
        name: 'test.jpg',
      });

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(assetWithoutBlobURL);

      expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();
    });

    it('should not revoke the blobURL of an unsaved asset', () => {
      // The URL belongs to the entry draft, which uses it as the field value
      const unsavedAsset = /** @type {any} */ ({
        blobURL: 'blob:draft-file',
        path: 'assets/new.jpg',
        name: 'new.jpg',
        unsaved: true,
      });

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(unsavedAsset);

      expect(global.window.requestAnimationFrame).not.toHaveBeenCalled();
      expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();
    });

    it('should do nothing if element with blobURL exists in DOM', () => {
      const asset = /** @type {any} */ ({
        blobURL: 'blob:url-1',
        path: 'assets/1.jpg',
        name: '1.jpg',
      });

      // The URL is still displayed by an element
      // @ts-ignore
      vi.mocked(global.document.querySelectorAll).mockReturnValue(mockElements(['blob:url-1']));

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(asset);

      expect(global.document.querySelectorAll).toHaveBeenCalledWith('[src^="blob:"]');
      expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();
    });

    it('should revoke blobURL and remove from store if element is not in DOM', () => {
      const asset = /** @type {any} */ ({
        blobURL: 'blob:url-2',
        path: 'assets/2.jpg',
        name: '2.jpg',
      });

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(asset);

      expect(global.document.querySelectorAll).toHaveBeenCalledWith('[src^="blob:"]');
      expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-2');
      // Check that the asset was removed from store
      expect(
        mockAssets.find((/** @type {any} */ a) => a.blobURL === 'blob:url-2')?.blobURL,
      ).toBeUndefined();
    });

    it('should schedule callback with requestAnimationFrame', () => {
      const asset = /** @type {any} */ ({
        blobURL: 'blob:url-3',
        path: 'assets/3.jpg',
        name: '3.jpg',
      });

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(asset);

      expect(global.window.requestAnimationFrame).toHaveBeenCalled();
    });

    it('should handle quotes in the blobURL without building a selector from it', () => {
      const assetWithQuote = /** @type {any} */ ({
        blobURL: 'blob:url-with"quote',
        path: 'assets/test.jpg',
        name: 'test.jpg',
      });

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(assetWithQuote);

      // The URL is compared as a string, so it never has to be escaped into a selector
      expect(global.document.querySelectorAll).toHaveBeenCalledWith('[src^="blob:"]');
      expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-with"quote');
    });

    it('should work with proxy objects', () => {
      const realAsset = /** @type {any} */ ({ blobURL: 'blob:url-1', path: 'assets/1.jpg' });

      // Simulate a proxy by wrapping the object
      const proxyAsset = new Proxy(realAsset, {
        get: (target, prop) => target[/** @type {any} */ (prop)],
      });

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(proxyAsset);

      expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-1');
    });

    it('should update the store even if asset is a proxy', () => {
      // Create an asset in the store
      const storeAsset = /** @type {any} */ ({ blobURL: 'blob:url-1', path: 'assets/1.jpg' });

      mockAssets[0] = storeAsset;

      // Create a proxy to simulate how the function receives the asset
      const proxyAsset = new Proxy(storeAsset, {
        get: (target, prop) => target[/** @type {any} */ (prop)],
      });

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(proxyAsset);

      // Verify the blobURL was deleted from the store
      const foundAsset = mockAssets.find((/** @type {any} */ a) => a === storeAsset);

      expect(foundAsset?.blobURL).toBeUndefined();
    });

    it('should handle assets with special characters in blobURL', () => {
      const assetWithSpecialChars = /** @type {any} */ ({
        blobURL: 'blob:special!@#$%^&*()',
        path: 'assets/test.jpg',
        name: 'test.jpg',
      });

      // @ts-ignore
      revokeAssetBlobURLIfNeeded(assetWithSpecialChars);

      expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:special!@#$%^&*()');
    });

    it('should batch concurrent requests into one frame and one document query', () => {
      mockAssets = [
        { blobURL: 'blob:url-1', path: 'assets/1.jpg' },
        { blobURL: 'blob:url-2', path: 'assets/2.jpg' },
        { blobURL: 'blob:url-3', path: 'assets/3.jpg' },
      ];

      // Hold the frame so all three requests land in the same batch, as they do in a real browser
      /** @type {(() => void) | undefined} */
      let frame;

      // @ts-ignore
      vi.mocked(global.window.requestAnimationFrame).mockImplementation((callback) => {
        frame = /** @type {() => void} */ (callback);

        return 1;
      });

      // The second asset is still on screen, so only the other two get revoked
      // @ts-ignore
      vi.mocked(global.document.querySelectorAll).mockReturnValue(mockElements(['blob:url-2']));

      // Every preview in a grid asks as it unmounts
      revokeAssetBlobURLIfNeeded(mockAssets[0]);
      revokeAssetBlobURLIfNeeded(mockAssets[1]);
      revokeAssetBlobURLIfNeeded(mockAssets[2]);

      expect(global.window.requestAnimationFrame).toHaveBeenCalledTimes(1);
      expect(global.document.querySelectorAll).not.toHaveBeenCalled();

      frame?.();

      expect(global.document.querySelectorAll).toHaveBeenCalledTimes(1);
      expect(global.URL.revokeObjectURL).toHaveBeenCalledTimes(2);
      expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-1');
      expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-3');
      expect(mockAssets[0].blobURL).toBeUndefined();
      expect(mockAssets[1].blobURL).toBe('blob:url-2');
      expect(mockAssets[2].blobURL).toBeUndefined();
    });

    it('should start a new frame for requests made after a flush', () => {
      // The mocked frame runs synchronously, so each request is drained before the next arrives
      revokeAssetBlobURLIfNeeded(/** @type {any} */ ({ blobURL: 'blob:url-1' }));
      revokeAssetBlobURLIfNeeded(/** @type {any} */ ({ blobURL: 'blob:url-2' }));

      expect(global.window.requestAnimationFrame).toHaveBeenCalledTimes(2);
      expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-1');
      expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-2');
    });

    it('should remove only the matching asset from store by blobURL', () => {
      const assetToRevoke = /** @type {any} */ ({ blobURL: 'blob:url-1', path: 'assets/1.jpg' });
      const otherAsset1 = /** @type {any} */ ({ blobURL: 'blob:url-2', path: 'assets/2.jpg' });
      const otherAsset2 = /** @type {any} */ ({ blobURL: 'blob:url-3', path: 'assets/3.jpg' });

      mockAssets = [assetToRevoke, otherAsset1, otherAsset2];

      revokeAssetBlobURLIfNeeded(assetToRevoke);

      // Verify only the correct asset was modified
      expect(mockAssets[0].blobURL).toBeUndefined();
      expect(mockAssets[1].blobURL).toBe('blob:url-2');
      expect(mockAssets[2].blobURL).toBe('blob:url-3');
    });

    describe('revokeBlobURLIfNeeded', () => {
      it('should do nothing without a URL', () => {
        revokeBlobURLIfNeeded(undefined);

        expect(global.window.requestAnimationFrame).not.toHaveBeenCalled();
        expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();
      });

      it('should ignore a URL that is not an object URL', () => {
        // A preview can fall back to a public URL, which must not reach the revocation queue
        revokeBlobURLIfNeeded('https://example.com/assets/1.jpg');

        expect(global.window.requestAnimationFrame).not.toHaveBeenCalled();
        expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();
      });

      it('should revoke a thumbnail URL that no element is displaying', () => {
        // A thumbnail URL belongs to one preview only, so it’s never stored on an asset
        revokeBlobURLIfNeeded('blob:thumbnail-1');

        expect(global.document.querySelectorAll).toHaveBeenCalledWith('[src^="blob:"]');
        expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail-1');
      });

      it('should keep a thumbnail URL that an element is still displaying', () => {
        // An image that hasn’t finished decoding still holds the URL, so it has to stay valid
        // @see https://github.com/sveltia/sveltia-cms/issues/944
        // @ts-ignore
        vi.mocked(global.document.querySelectorAll).mockReturnValue(
          mockElements(['blob:thumbnail-1']),
        );

        revokeBlobURLIfNeeded('blob:thumbnail-1');

        expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();
      });
    });

    describe('preloadAssets', () => {
      /** @type {any[]} */
      let images;
      /** @type {any} */
      let decode;

      /**
       * Wait for the preloading started in the background to finish.
       * @returns {Promise<void>} Result.
       */
      const settle = () =>
        new Promise((resolve) => {
          setTimeout(resolve, 0);
        });

      beforeEach(() => {
        images = [];
        decode = vi.fn().mockResolvedValue(undefined);

        // @ts-ignore
        global.Image = class {
          constructor() {
            this.src = '';
            this.decode = decode;
            images.push(this);
          }
        };
      });

      afterEach(() => {
        preloadAssets([]);
        // @ts-ignore
        delete global.Image;
      });

      it('should decode a preloaded image and keep its URL until it’s released', async () => {
        const [asset] = mockAssets;

        asset.kind = 'image';
        preloadAssets([asset]);
        await settle();

        expect(images).toHaveLength(1);
        expect(images[0].src).toBe('blob:url-1');
        expect(decode).toHaveBeenCalledOnce();

        // Nothing displays the URL, yet a revocation leaves it alone while it’s preloaded
        revokeAssetBlobURLIfNeeded(asset);
        expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();
        expect(asset.blobURL).toBe('blob:url-1');

        preloadAssets([]);
        expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-1');
        expect(asset.blobURL).toBeUndefined();
      });

      it('should only release the assets that aren’t preloaded any more', async () => {
        const [first, second, third] = mockAssets;

        preloadAssets([first, second]);
        await settle();
        preloadAssets([second, third]);
        await settle();

        expect(global.URL.revokeObjectURL).toHaveBeenCalledOnce();
        expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-1');
      });

      it('should keep the URL of an asset to keep without loading it', async () => {
        const [first, second] = mockAssets;

        first.kind = 'image';
        second.kind = 'image';
        preloadAssets([first], { keep: [second] });
        await settle();

        expect(images).toHaveLength(1);
        expect(images[0].src).toBe('blob:url-1');

        // The kept URL survives a revocation, until the asset is no longer kept
        revokeAssetBlobURLIfNeeded(second);
        expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();

        preloadAssets([first]);
        expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-2');
      });

      it('should keep an asset whose URL hasn’t been created yet', async () => {
        const asset = /** @type {any} */ ({ path: 'assets/new.jpg', name: 'new.jpg' });

        mockAssets = [asset];
        preloadAssets([], { keep: [asset] });
        await settle();
        preloadAssets([]);

        expect(global.URL.revokeObjectURL).not.toHaveBeenCalled();
      });

      it('should not load an asset again while it stays preloaded', async () => {
        const [first, second] = mockAssets;

        first.kind = 'image';
        second.kind = 'image';
        preloadAssets([first]);
        await settle();
        preloadAssets([first, second]);
        await settle();

        expect(images.map(({ src }) => src)).toEqual(['blob:url-1', 'blob:url-2']);
      });

      it('should not decode an asset other than an image', async () => {
        const [asset] = mockAssets;

        asset.kind = 'video';
        preloadAssets([asset]);
        await settle();

        expect(images).toHaveLength(0);
      });

      it('should release an asset that is no longer wanted once its blob has been read', async () => {
        const asset = /** @type {any} */ ({
          path: 'assets/new.jpg',
          name: 'new.jpg',
          kind: 'image',
          file: new Blob(['x'], { type: 'image/jpeg' }),
        });

        mockAssets = [asset];
        global.URL.createObjectURL = vi.fn().mockReturnValue('blob:new');
        preloadAssets([asset]);
        preloadAssets([]);
        await settle();

        expect(images).toHaveLength(0);
        expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:new');
      });

      it('should skip an asset whose URL can’t be created', async () => {
        const asset = /** @type {any} */ ({
          path: 'assets/new.jpg',
          name: 'new.jpg',
          kind: 'image',
          file: new Blob(['x'], { type: 'image/jpeg' }),
        });

        global.URL.createObjectURL = vi.fn().mockReturnValue(undefined);
        preloadAssets([asset]);
        await settle();

        expect(images).toHaveLength(0);
      });

      it('should ignore an image that fails to decode', async () => {
        const [asset] = mockAssets;

        asset.kind = 'image';
        decode.mockRejectedValue(new Error('EncodingError'));
        preloadAssets([asset]);
        await settle();

        expect(decode).toHaveBeenCalledOnce();
      });
    });
  });
});
