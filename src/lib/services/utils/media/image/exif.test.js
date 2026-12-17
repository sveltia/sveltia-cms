import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { extractExifData, readExifData } from './exif';

// Mock exifr
vi.mock('exifr', () => ({
  parse: vi.fn(),
}));

// Mock loadModule
vi.mock('$lib/services/app/dependencies', () => ({
  loadModule: vi.fn(),
}));

// Mock toFixed utility
vi.mock('$lib/services/utils/number', () => ({
  toFixed: vi.fn((num, decimals) => parseFloat(num.toFixed(decimals))),
}));

// Mock getAssetBlob
vi.mock('$lib/services/assets/info', () => ({
  getAssetBlob: vi.fn(),
}));

describe('extractExifData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('should return undefined for non-image assets', async () => {
    const mockAsset = /** @type {any} */ ({});
    const { getAssetBlob } = await import('$lib/services/assets/info');
    const result = await extractExifData(mockAsset, 'video');

    expect(result).toEqual({
      createdDate: undefined,
      coordinates: undefined,
    });
    // getAssetBlob should not be called for non-image assets
    expect(getAssetBlob).not.toHaveBeenCalled();
  });

  test('should return undefined when getAssetBlob returns null', async () => {
    const mockAsset = /** @type {any} */ ({});
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(/** @type {any} */ (null));

    const result = await extractExifData(mockAsset, 'image');

    expect(result).toEqual({
      createdDate: undefined,
      coordinates: undefined,
    });
  });

  test('should extract date and coordinates from EXIF data', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });

    const mockExifData = {
      DateTimeOriginal: new Date('2023-10-01T12:34:56Z'),
      CreateDate: new Date('2023-10-01T12:34:57Z'),
      latitude: 37.7749,
      longitude: -122.4194,
    };

    const mockParse = vi.fn().mockResolvedValue(mockExifData);
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });

    const { toFixed } = await import('$lib/services/utils/number');

    vi.mocked(toFixed).mockReturnValueOnce(37.7749).mockReturnValueOnce(-122.4194);

    const result = await extractExifData(mockAsset, 'image');

    expect(result).toEqual({
      createdDate: new Date('2023-10-01T12:34:57Z'), // CreateDate takes priority
      coordinates: {
        latitude: 37.7749,
        longitude: -122.4194,
      },
    });

    expect(toFixed).toHaveBeenCalledWith(37.7749, 7);
    expect(toFixed).toHaveBeenCalledWith(-122.4194, 7);
    expect(loadModule).toHaveBeenCalledWith('exifr', 'dist/lite.esm.mjs');
    expect(getAssetBlob).toHaveBeenCalledWith(mockAsset);
  });

  test('should prefer CreateDate over DateTimeOriginal', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });

    const mockExifData = {
      DateTimeOriginal: new Date('2023-10-01T12:34:56Z'),
      CreateDate: new Date('2023-10-01T12:34:57Z'),
    };

    const mockParse = vi.fn().mockResolvedValue(mockExifData);
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });

    const result = await extractExifData(mockAsset, 'image');

    expect(result.createdDate).toEqual(new Date('2023-10-01T12:34:57Z'));
  });

  test('should use DateTimeOriginal when CreateDate is not available', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });

    const mockExifData = {
      DateTimeOriginal: new Date('2023-10-01T12:34:56Z'),
    };

    const mockParse = vi.fn().mockResolvedValue(mockExifData);
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });

    const result = await extractExifData(mockAsset, 'image');

    expect(result.createdDate).toEqual(new Date('2023-10-01T12:34:56Z'));
  });

  test('should handle invalid date format', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });

    const mockExifData = {
      CreateDate: 'invalid-date-format', // Non-Date object
    };

    const mockParse = vi.fn().mockResolvedValue(mockExifData);
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });

    const result = await extractExifData(mockAsset, 'image');

    expect(result.createdDate).toBeUndefined();
  });

  test('should handle invalid coordinates', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });

    const mockExifData = {
      latitude: Number.NaN,
      longitude: Number.POSITIVE_INFINITY,
    };

    const mockParse = vi.fn().mockResolvedValue(mockExifData);
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });

    const result = await extractExifData(mockAsset, 'image');

    expect(result.coordinates).toBeUndefined();
  });

  test('should ignore zeros written without a GPS fix, but not a single zero', async () => {
    const blob = new Blob([''], { type: 'image/jpeg' });
    const mockParse = vi.fn().mockResolvedValue({ latitude: 0, longitude: 0 });
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { toFixed } = await import('$lib/services/utils/number');

    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });
    expect((await readExifData(blob)).coordinates).toBeUndefined();

    mockParse.mockResolvedValue({ latitude: 0, longitude: -73.6 });
    vi.mocked(toFixed).mockReturnValueOnce(0).mockReturnValueOnce(-73.6);
    expect((await readExifData(blob)).coordinates).toEqual({ latitude: 0, longitude: -73.6 });
  });

  test('should handle missing GPS data', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });

    const mockExifData = {
      // No latitude/longitude properties
    };

    const mockParse = vi.fn().mockResolvedValue(mockExifData);
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });

    const result = await extractExifData(mockAsset, 'image');

    expect(result.coordinates).toBeUndefined();
  });

  test('should handle exifr parse failure', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });
    const mockParse = vi.fn().mockRejectedValue(new Error('Failed to parse EXIF'));
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });

    const result = await extractExifData(mockAsset, 'image');

    expect(result).toEqual({
      createdDate: undefined,
      coordinates: undefined,
    });
  });

  test('should handle exifr parse returning nothing', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });
    const mockParse = vi.fn().mockResolvedValue(undefined);
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    vi.mocked(loadModule).mockResolvedValue({ parse: mockParse });

    const result = await extractExifData(mockAsset, 'image');

    expect(result).toEqual({
      createdDate: undefined,
      coordinates: undefined,
    });
  });

  test('should handle a failed exifr module load', async () => {
    const mockAsset = /** @type {any} */ ({});
    const mockBlob = new Blob([''], { type: 'image/jpeg' });
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(mockBlob);
    // A network issue or an ad blocker can prevent the UNPKG module from being loaded
    vi.mocked(loadModule).mockRejectedValue(
      new Error('Failed to fetch dynamically imported module'),
    );

    const result = await extractExifData(mockAsset, 'image');

    expect(result).toEqual({
      createdDate: undefined,
      coordinates: undefined,
    });
  });

  test('should ignore a blank date', async () => {
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { getAssetBlob } = await import('$lib/services/assets/info');

    vi.mocked(getAssetBlob).mockResolvedValue(new Blob([''], { type: 'image/jpeg' }));
    // What the library gives for `0000:00:00 00:00:00`
    vi.mocked(loadModule).mockResolvedValue({
      parse: vi.fn().mockResolvedValue({ CreateDate: new Date(0, -1, 0) }),
    });

    expect((await extractExifData(/** @type {any} */ ({}), 'image')).createdDate).toBeUndefined();
  });
});
