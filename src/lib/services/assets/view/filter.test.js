import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { filterUnusedAssets } from '$lib/services/assets/view/unused';
import { createMockAssetFolder } from '$lib/test/factories';

import { filterAssets } from './filter';

// Mock dependencies
vi.mock('$lib/services/assets/kinds', () => ({
  getAssetKind: vi.fn(),
}));

vi.mock('$lib/services/assets/view/unused', () => ({
  filterUnusedAssets: vi.fn((assets) => assets.slice(1)),
}));

vi.mock('$lib/services/utils/regex', () => ({
  getRegex: vi.fn(),
}));

describe('assets/view/filter', () => {
  /** @type {import('$lib/types/private').Asset[]} */
  let mockAssets;
  /** @type {import('vitest').MockedFunction<any>} */
  let getAssetKindMock;
  /** @type {import('vitest').MockedFunction<any>} */
  let getRegexMock;

  beforeEach(async () => {
    vi.clearAllMocks();

    const { getAssetKind } = await import('$lib/services/assets/kinds');
    const { getRegex } = await import('$lib/services/utils/regex');

    getAssetKindMock = /** @type {any} */ (vi.mocked(getAssetKind));
    getRegexMock = /** @type {any} */ (vi.mocked(getRegex));

    // Sample asset data with complete Asset structure
    mockAssets = [
      {
        path: '/images/photo1.jpg',
        name: 'photo1.jpg',
        sha: 'sha1',
        size: 1024000,
        kind: 'image',
        folder: createMockAssetFolder({ internalPath: '/images', publicPath: '/images' }),
        commitAuthor: { name: 'Test User', email: 'test@example.com' },
        commitDate: new Date('2023-01-01'),
      },
      {
        path: '/images/photo2.png',
        name: 'photo2.png',
        sha: 'sha2',
        size: 2048000,
        kind: 'image',
        folder: createMockAssetFolder({ internalPath: '/images', publicPath: '/images' }),
        commitAuthor: { name: 'Test User', email: 'test@example.com' },
        commitDate: new Date('2023-01-02'),
      },
      {
        path: '/videos/video1.mp4',
        name: 'video1.mp4',
        sha: 'sha3',
        size: 10240000,
        kind: 'video',
        folder: createMockAssetFolder({ internalPath: '/videos', publicPath: '/videos' }),
        commitAuthor: { name: 'Test User', email: 'test@example.com' },
        commitDate: new Date('2023-01-03'),
      },
      {
        path: '/docs/document.pdf',
        name: 'document.pdf',
        sha: 'sha4',
        size: 512000,
        kind: 'document',
        folder: createMockAssetFolder({ internalPath: '/docs', publicPath: '/docs' }),
        commitAuthor: { name: 'Test User', email: 'test@example.com' },
        commitDate: new Date('2023-01-04'),
      },
    ];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('filterAssets', () => {
    it('should return all assets when no field is provided', () => {
      const result = filterAssets(mockAssets);

      expect(result).toEqual(mockAssets);
    });

    it('should return all assets when field is empty string', () => {
      const result = filterAssets(mockAssets, { field: '', pattern: 'image' });

      expect(result).toEqual(mockAssets);
    });

    it('should filter by fileType using getAssetKind', () => {
      getAssetKindMock.mockImplementation((/** @type {string} */ path) => {
        if (String(path).includes('.jpg') || String(path).includes('.png')) return 'image';
        if (String(path).includes('.mp4')) return 'video';
        if (String(path).includes('.pdf')) return 'document';
        return 'other';
      });

      const result = filterAssets(mockAssets, { field: 'fileType', pattern: 'image' });

      expect(getAssetKindMock).toHaveBeenCalledTimes(4);
      expect(getAssetKindMock).toHaveBeenCalledWith('/images/photo1.jpg');
      expect(getAssetKindMock).toHaveBeenCalledWith('/images/photo2.png');
      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('photo1.jpg');
      expect(result[1].name).toBe('photo2.png');
    });

    it('should filter by field with regex pattern', () => {
      const mockRegex = /photo/i;

      getRegexMock.mockReturnValue(mockRegex);

      const result = filterAssets(mockAssets, { field: 'name', pattern: 'photo' });

      expect(getRegexMock).toHaveBeenCalledWith('photo');
      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('photo1.jpg');
      expect(result[1].name).toBe('photo2.png');
    });

    it('should filter by field with exact string match when no regex', () => {
      getRegexMock.mockReturnValue(null);

      const result = filterAssets(mockAssets, { field: 'name', pattern: 'photo1.jpg' });

      expect(getRegexMock).toHaveBeenCalledWith('photo1.jpg');
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('photo1.jpg');
    });

    it('should handle undefined field values with regex', () => {
      const mockRegex = /test/;

      getRegexMock.mockReturnValue(mockRegex);

      // Using any type for testing purposes since description is not in Asset type
      const assetsWithUndefined = /** @type {any[]} */ ([
        {
          path: '/test.jpg',
          name: 'test.jpg',
          sha: 'sha1',
          size: 1000,
          kind: 'image',
          folder: createMockAssetFolder({ internalPath: '/test', publicPath: '/test' }),
          description: undefined,
        },
        {
          path: '/test2.jpg',
          name: 'test2.jpg',
          sha: 'sha2',
          size: 2000,
          kind: 'image',
          folder: createMockAssetFolder({ internalPath: '/test', publicPath: '/test' }),
          description: 'test description',
        },
      ]);

      const result = filterAssets(assetsWithUndefined, { field: 'description', pattern: 'test' });

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('test2.jpg');
    });

    it('should handle undefined field values with exact match', () => {
      getRegexMock.mockReturnValue(null);

      // Using any type for testing purposes since description is not in Asset type
      const assetsWithUndefined = /** @type {any[]} */ ([
        {
          path: '/test.jpg',
          name: 'test.jpg',
          sha: 'sha1',
          size: 1000,
          kind: 'image',
          folder: createMockAssetFolder({ internalPath: '/test', publicPath: '/test' }),
          description: undefined,
        },
        {
          path: '/test2.jpg',
          name: 'test2.jpg',
          sha: 'sha2',
          size: 2000,
          kind: 'image',
          folder: createMockAssetFolder({ internalPath: '/test', publicPath: '/test' }),
          description: 'exact',
        },
      ]);

      const result = filterAssets(assetsWithUndefined, { field: 'description', pattern: 'exact' });

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('test2.jpg');
    });

    it('should convert values to string for regex testing', () => {
      const mockRegex = /1024/;

      getRegexMock.mockReturnValue(mockRegex);

      const result = filterAssets(mockAssets, { field: 'size', pattern: '1024' });

      expect(result).toHaveLength(2); // 1024000 and 10240000 both contain "1024"
    });

    it('should handle empty conditions object', () => {
      const result = filterAssets(mockAssets, /** @type {any} */ ({}));

      expect(result).toEqual(mockAssets);
    });

    it('should handle default parameter values', () => {
      const result = filterAssets(mockAssets);

      expect(result).toEqual(mockAssets);
    });

    it('should not look up the unused assets by default', () => {
      filterAssets(mockAssets, { field: '', pattern: '' });

      expect(filterUnusedAssets).not.toHaveBeenCalled();
    });

    it('should pick out the unused assets after applying the other conditions', () => {
      getAssetKindMock.mockImplementation((/** @type {string} */ path) =>
        path.startsWith('/images/') ? 'image' : 'other',
      );

      const result = filterAssets(
        mockAssets,
        { field: 'fileType', pattern: 'image' },
        { unused: true },
      );

      expect(filterUnusedAssets).toHaveBeenCalledWith([mockAssets[0], mockAssets[1]]);
      expect(result).toEqual([mockAssets[1]]);
    });
  });
});
