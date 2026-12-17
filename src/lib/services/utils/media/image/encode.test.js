/* eslint-disable max-classes-per-file */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import * as encodeModule from './encode';

const { exportCanvasAsBlob, exportCanvasAsFormat } = encodeModule;

// Mock dependencies
vi.mock('$lib/services/app/dependencies', () => ({
  loadModule: vi.fn(),
}));

vi.mock('$lib/services/utils/media/image', () => ({
  RASTER_IMAGE_CONVERSION_FORMATS: ['webp', 'jpeg', 'png', 'avif'],
}));

// Mock the checkIfEncodingIsSupported function
// We'll mock this inline in tests as needed

describe('exportCanvasAsBlob', () => {
  /** @type {any} */
  let mockCanvas;
  /** @type {any} */
  let mockContext;

  beforeEach(() => {
    vi.clearAllMocks();

    mockContext = {
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(4),
        width: 1,
        height: 1,
      })),
    };

    mockCanvas = {
      width: 100,
      height: 100,
      getContext: vi.fn(() => mockContext),
      convertToBlob: vi.fn(),
    };

    // Mock OffscreenCanvas globally
    // @ts-ignore - Mock implementation doesn't need all properties
    /**
     * Mock OffscreenCanvas class for testing.
     */
    class MockOffscreenCanvas {
      /**
       * Constructor for MockOffscreenCanvas.
       */
      constructor() {
        this.getContext = vi.fn(() => mockContext);
        this.convertToBlob = vi.fn(() => Promise.resolve(new Blob([''], { type: 'image/webp' })));
      }
    }

    // @ts-ignore - Assigning mock class to global
    global.OffscreenCanvas = MockOffscreenCanvas;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('should use native canvas encoding when supported', async () => {
    const mockBlob = new Blob(['test'], { type: 'image/webp' });

    mockCanvas.convertToBlob.mockResolvedValue(mockBlob);

    const result = await exportCanvasAsBlob(mockCanvas, { format: 'webp', quality: 85 });

    expect(result).toBe(mockBlob);
    expect(mockCanvas.convertToBlob).toHaveBeenCalledWith({
      type: 'image/webp',
      quality: 0.85,
    });
  });

  test('should use default options when none provided', async () => {
    const mockBlob = new Blob(['test'], { type: 'image/webp' });

    mockCanvas.convertToBlob.mockResolvedValue(mockBlob);

    const result = await exportCanvasAsBlob(mockCanvas);

    expect(result).toBe(mockBlob);
    expect(mockCanvas.convertToBlob).toHaveBeenCalledWith({
      type: 'image/webp',
      quality: 0.85, // 85 / 100
    });
  });

  test('should handle jSquash fallback flow', async () => {
    const mockBlob = new Blob(['webp result'], { type: 'image/webp' });

    // Mock canvas to return a blob
    mockCanvas.convertToBlob.mockResolvedValue(mockBlob);

    // Test that the function returns a blob for webp format
    const result = await exportCanvasAsBlob(mockCanvas, { format: 'webp', quality: 90 });

    expect(result).toBeInstanceOf(Blob);
    expect(result.type).toBe('image/webp');
  });

  test('should use jSquash encoding when native encoding is not supported', async () => {
    const { loadModule } = await import('$lib/services/app/dependencies');
    const mockEncodedBuffer = new Uint8Array([1, 2, 3, 4]);
    // Mock jSquash encode function
    const mockEncode = vi.fn(() => Promise.resolve(mockEncodedBuffer));

    vi.mocked(loadModule).mockResolvedValue({ default: mockEncode });

    // Create a new OffscreenCanvas mock that returns wrong type
    const wrongTypeContext = {
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(400),
        width: 10,
        height: 10,
      })),
    };

    // Mock OffscreenCanvas to return wrong type for AVIF (simulating unsupported encoding)
    // @ts-ignore - Mock implementation doesn't need all properties
    /**
     * Mock OffscreenCanvas class for testing unsupported encoding.
     */
    class MockOffscreenCanvasWithWrongType {
      /**
       * Constructor for MockOffscreenCanvasWithWrongType.
       * @param {number} width Canvas width.
       * @param {number} height Canvas height.
       */
      constructor(width, height) {
        if (width === 1 && height === 1) {
          // This is the check canvas - return wrong type
          this.getContext = vi.fn(() => wrongTypeContext);
          this.convertToBlob = vi.fn(() => Promise.resolve(new Blob([''], { type: 'image/png' })));
        } else {
          // This is the actual canvas
          this.getContext = vi.fn(() => mockContext);
          this.convertToBlob = vi.fn(() => Promise.resolve(new Blob([''], { type: 'image/avif' })));
        }
      }
    }

    // @ts-ignore - Assigning mock class to global
    global.OffscreenCanvas = MockOffscreenCanvasWithWrongType;

    const mockImageData = {
      data: new Uint8ClampedArray(400),
      width: 10,
      height: 10,
    };

    mockContext.getImageData.mockReturnValue(mockImageData);
    mockCanvas.width = 10;
    mockCanvas.height = 10;

    const result = await exportCanvasAsBlob(mockCanvas, { format: 'avif', quality: 90 });

    expect(loadModule).toHaveBeenCalledWith('@jsquash/avif', 'encode.js?module');
    expect(mockEncode).toHaveBeenCalledWith(mockImageData, { quality: 90 });
    expect(result).toBeInstanceOf(Blob);
    expect(result.type).toBe('image/avif');
    expect(await result.arrayBuffer()).toEqual(mockEncodedBuffer.buffer);

    await exportCanvasAsBlob(mockCanvas, { format: 'avif', lossless: true });
    expect(mockEncode).toHaveBeenLastCalledWith(mockImageData, {
      lossless: 1,
      quality: 75,
      method: 0,
    });
  });

  test('should use the highest quality for a lossless image with native encoding', async () => {
    mockCanvas.convertToBlob.mockResolvedValue(new Blob([''], { type: 'image/webp' }));
    await exportCanvasAsBlob(mockCanvas, { format: 'webp', lossless: true });

    expect(mockCanvas.convertToBlob).toHaveBeenLastCalledWith({ type: 'image/webp', quality: 1 });
  });

  describe('with `nativeOnly`, for a format the browser can’t encode', () => {
    beforeEach(() => {
      /**
       * Mock OffscreenCanvas class whose check canvas can’t encode the requested format.
       */
      class MockOffscreenCanvasWithoutJXL {
        /**
         * Constructor.
         */
        constructor() {
          this.getContext = vi.fn(() => mockContext);
          this.convertToBlob = vi.fn(() => Promise.resolve(new Blob([''], { type: 'image/png' })));
        }
      }

      // @ts-ignore - Assigning mock class to global
      global.OffscreenCanvas = MockOffscreenCanvasWithoutJXL;
    });

    /**
     * Fill the canvas with pixels of the given alpha.
     * @param {number[]} alphas Alpha of each pixel.
     */
    const setPixels = (alphas) => {
      mockContext.getImageData.mockReturnValue({
        data: new Uint8ClampedArray(alphas.flatMap((alpha) => [0, 0, 0, alpha])),
      });
    };

    test('should encode an opaque image as JPEG, without loading an encoder', async () => {
      const { loadModule } = await import('$lib/services/app/dependencies');

      setPixels([255, 255]);
      await exportCanvasAsBlob(mockCanvas, { format: 'jxl', quality: 80, nativeOnly: true });

      expect(mockCanvas.convertToBlob).toHaveBeenCalledWith({ type: 'image/jpeg', quality: 0.8 });
      expect(loadModule).not.toHaveBeenCalled();
    });

    test('should encode an image with transparency as PNG', async () => {
      setPixels([255, 0]);
      await exportCanvasAsBlob(mockCanvas, { format: 'jxl', quality: 80, nativeOnly: true });

      expect(mockCanvas.convertToBlob).toHaveBeenCalledWith({ type: 'image/png', quality: 0.8 });
    });
  });

  test('should handle jSquash fallback scenario', async () => {
    const mockLoadModule = vi.fn(() => Promise.reject(new Error('jSquash load failed')));
    const mockBlob = new Blob(['fallback'], { type: 'image/png' });
    const { loadModule } = await import('$lib/services/app/dependencies');

    vi.mocked(loadModule).mockImplementation(mockLoadModule);

    // Mock canvas to return the fallback blob when jSquash fails
    mockCanvas.convertToBlob.mockResolvedValue(mockBlob);

    const result = await exportCanvasAsBlob(mockCanvas, { format: 'webp', quality: 95 });

    expect(result).toBeInstanceOf(Blob);
    expect(result.type).toBe('image/png');
  });

  test('should handle PNG format', async () => {
    const mockBlob = new Blob(['test'], { type: 'image/png' });

    mockCanvas.convertToBlob.mockResolvedValue(mockBlob);

    const result = await exportCanvasAsBlob(mockCanvas, { format: 'png', quality: 100 });

    expect(result).toBe(mockBlob);
    expect(mockCanvas.convertToBlob).toHaveBeenCalledWith({
      type: 'image/png',
      quality: 1.0,
    });
  });

  test('should handle JPEG format', async () => {
    const mockBlob = new Blob(['test'], { type: 'image/jpeg' });

    mockCanvas.convertToBlob.mockResolvedValue(mockBlob);

    const result = await exportCanvasAsBlob(mockCanvas, { format: 'jpeg', quality: 75 });

    expect(result).toBe(mockBlob);
    expect(mockCanvas.convertToBlob).toHaveBeenCalledWith({
      type: 'image/jpeg',
      quality: 0.75,
    });
  });

  test('should skip jSquash for unsupported formats', async () => {
    const mockBlob = new Blob(['test'], { type: 'image/bmp' });

    mockCanvas.convertToBlob.mockResolvedValue(mockBlob);

    const result = await exportCanvasAsBlob(mockCanvas, { format: 'bmp', quality: 85 });

    expect(result).toBe(mockBlob);
    expect(mockCanvas.convertToBlob).toHaveBeenCalledWith({
      type: 'image/bmp',
      quality: 0.85,
    });
  });
});

describe('exportCanvasAsFormat', () => {
  const convertToBlob = vi.fn();
  const canvas = /** @type {any} */ ({ convertToBlob });

  beforeEach(() => {
    vi.stubGlobal(
      'OffscreenCanvas',
      vi.fn(
        /**
         * Mock the constructor.
         * @this {any}
         */
        function mockCanvas() {
          this.getContext = vi.fn();
          this.convertToBlob = vi.fn(async () => new Blob([''], { type: 'image/webp' }));
        },
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('should return an image in the given format', async () => {
    const blob = new Blob(['test'], { type: 'image/webp' });

    convertToBlob.mockResolvedValue(blob);

    expect(await exportCanvasAsFormat(canvas, { format: 'webp', quality: 92 })).toBe(blob);
    expect(convertToBlob).toHaveBeenCalledWith({ type: 'image/webp', quality: 0.92 });
  });

  test('should throw if the image comes in another format', async () => {
    convertToBlob.mockResolvedValue(new Blob(['test'], { type: 'image/png' }));

    await expect(exportCanvasAsFormat(canvas, { format: 'webp' })).rejects.toThrow(
      'Failed to encode the image as webp',
    );
  });
});
