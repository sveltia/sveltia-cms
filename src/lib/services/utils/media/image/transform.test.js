/* eslint-disable max-classes-per-file */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// Mock dependencies
vi.mock('$lib/services/app/dependencies', () => ({
  loadModule: vi.fn(),
}));

vi.mock('$lib/services/utils/media/image/encode', () => ({
  exportCanvasAsBlob: vi.fn(),
}));

vi.mock('$lib/services/utils/media/image/heic', () => ({
  decodeHEIC: vi.fn(),
}));

vi.mock('$lib/services/utils/media/image/sniff', () => ({
  sniffRasterImageFormat: vi.fn(),
}));

vi.mock('$lib/services/utils/media/image/resize', () => ({
  resizeCanvas: vi.fn(),
}));

vi.mock('$lib/services/utils/media/image/decode', () => ({
  limitImageDecoding: vi.fn((/** @type {() => Promise<any>} */ task) => task()),
}));

/**
 * Create a mock element that fires `error` instead of the success event, simulating a file the
 * browser cannot decode, such as a HEIC image saved with a `.jpg` extension.
 * @returns {any} Mock element.
 */
function createUndecodableElement() {
  return {
    addEventListener: vi.fn((/** @type {string} */ event, /** @type {() => void} */ callback) => {
      if (event === 'error') {
        setTimeout(callback, 0);
      }
    }),
    style: {},
  };
}

/**
 * Mock `Image` class that always fails to decode.
 */
class UndecodableImage {
  /**
   * Create a mock image instance.
   */
  constructor() {
    Object.assign(this, createUndecodableElement());
  }
}

describe('Image Transform Functions', () => {
  beforeEach(async () => {
    vi.clearAllMocks();

    const { sniffRasterImageFormat } = await import('$lib/services/utils/media/image/sniff');

    // `clearAllMocks()` doesn’t reset implementations, so a test that makes this report HEIC would
    // otherwise leak into the next
    vi.mocked(sniffRasterImageFormat).mockResolvedValue(undefined);

    // Mock HTMLVideoElement first
    global.HTMLVideoElement = vi.fn();

    // Mock global URL object - need to provide a real URL-like implementation
    // Some code may use 'new URL()' so we need to support both static methods
    // and the constructor
    const RealURL = URL;

    /**
     * Mock URL class that delegates to real URL.
     */
    class MockURL {
      /**
       * Constructor for MockURL.
       * @param {string} url URL string.
       * @param {string} base Base URL.
       */
      constructor(url, base) {
        try {
          const realURL = new RealURL(url, base);

          this.href = realURL.href;
          this.origin = realURL.origin;
          this.pathname = realURL.pathname;
          this.hostname = realURL.hostname;
          this.searchParams = realURL.searchParams;
        } catch {
          // Fallback for mock URLs
          this.href = url;
          this.origin = 'https://example.com';
          this.pathname = '/';
          this.hostname = 'example.com';
        }
      }

      /**
       * Create a mock object URL.
       * @param {Blob} blob The blob to create a URL for.
       * @returns {string} Mock blob URL.
       */
      static createObjectURL(blob) {
        void blob;
        return 'blob:mock-url';
      }

      /**
       * Revoke a mock object URL.
       * @param {string} url The URL to revoke.
       */
      static revokeObjectURL(url) {
        void url;
        // Mock implementation
      }
    }

    // @ts-ignore - MockURL is compatible enough for these tests
    global.URL = MockURL;

    // Make static methods spyable
    MockURL.createObjectURL = vi.fn(MockURL.createObjectURL);
    MockURL.revokeObjectURL = vi.fn(MockURL.revokeObjectURL);

    /**
     * Mock Image class.
     */
    class MockImage {
      /**
       * Constructor for MockImage.
       */
      constructor() {
        this.addEventListener = vi.fn((event, callback) => {
          if (event === 'load') {
            setTimeout(callback, 0);
          }
        });
        this.naturalWidth = 800;
        this.naturalHeight = 600;
      }

      /**
       * Sets the src property to trigger image load.
       * @param {string} value The image source URL.
       */
      set src(value) {
        void value;
        // Trigger load event when src is set
      }
    }

    // Create a vi.fn that delegates to MockImage properly for 'new' calls
    /**
     * Wrapper function for MockImage constructor.
     * @returns {MockImage} A new MockImage instance.
     */
    function ImageConstructor() {
      return new MockImage();
    }

    // @ts-ignore - imageConstructor is compatible enough for these tests
    global.Image = vi.fn(ImageConstructor);

    // Mock document and createElement for video
    global.document = /** @type {any} */ ({
      createElement: vi.fn((tagName) => {
        if (tagName === 'video') {
          const videoElement = {
            addEventListener: vi.fn((event, callback) => {
              if (event === 'canplay') {
                setTimeout(callback, 0);
              }
            }),
            pause: vi.fn(),
            videoWidth: 1920,
            videoHeight: 1080,
            /**
             * Sets the src property to trigger video canplay.
             * @param {string} _value The video source URL.
             */
            set src(_value) {
              // Trigger canplay event when src is set
            },
            style: {},
            muted: false,
            autoplay: false,
            playsInline: false,
          };

          // Make it an instance of HTMLVideoElement
          Object.setPrototypeOf(videoElement, global.HTMLVideoElement.prototype);

          return videoElement;
        }

        return {};
      }),
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
    });

    // Mock global createImageBitmap
    global.createImageBitmap = vi.fn().mockResolvedValue({
      width: 800,
      height: 600,
      close: vi.fn(),
    });

    // Mock OffscreenCanvas
    /**
     * Mock OffscreenCanvas class.
     */
    class MockOffscreenCanvas {
      /**
       * Constructor for MockOffscreenCanvas.
       * @param {number} width Canvas width.
       * @param {number} height Canvas height.
       */
      constructor(width, height) {
        this.width = width;
        this.height = height;
        this.getContext = vi.fn(() => ({
          drawImage: vi.fn(),
          fillRect: vi.fn(),
        }));
      }
    }

    // @ts-ignore - MockOffscreenCanvas is compatible enough for tests
    global.OffscreenCanvas = MockOffscreenCanvas;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('should export required functions', async () => {
    const module = await import('./transform.js');

    expect(module.createImageSource).toBeDefined();
    expect(module.createVideoSource).toBeDefined();
    expect(module.createSource).toBeDefined();
    expect(module.transformImage).toBeDefined();
    expect(module.optimizeSVG).toBeDefined();
  });

  test('optimizeSVG should handle SVGO optimization', async () => {
    const originalSVG = '<svg><rect /></svg>';
    const optimizedSVG = '<svg><rect/></svg>';
    const mockBlob = new Blob([originalSVG], { type: 'image/svg+xml' });

    const mockSVGO = {
      optimize: vi.fn().mockReturnValue({ data: optimizedSVG }),
    };

    const { loadModule } = await import('$lib/services/app/dependencies');
    const { optimizeSVG } = await import('./transform.js');

    vi.mocked(loadModule).mockResolvedValue(mockSVGO);

    const result = await optimizeSVG(mockBlob);

    expect(loadModule).toHaveBeenCalledWith('svgo', 'dist/svgo.browser.js');
    expect(mockSVGO.optimize).toHaveBeenCalledWith(originalSVG);
    expect(result).toBeInstanceOf(Blob);
    expect(result.type).toBe('image/svg+xml');
  });

  test('optimizeSVG should return original blob when SVGO fails', async () => {
    const originalSVG = '<svg><rect /></svg>';
    const mockBlob = new Blob([originalSVG], { type: 'image/svg+xml' });
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { optimizeSVG } = await import('./transform.js');

    vi.mocked(loadModule).mockRejectedValue(new Error('SVGO failed'));

    const result = await optimizeSVG(mockBlob);

    expect(result).toBe(mockBlob);
  });

  test('optimizeSVG should handle text extraction errors', async () => {
    // Create a blob that will cause text extraction to fail
    const mockBlob = /** @type {any} */ ({
      type: 'image/svg+xml',
      text: vi.fn().mockRejectedValue(new Error('Text extraction failed')),
    });

    const { optimizeSVG } = await import('./transform.js');

    // Since the function doesn't handle text extraction errors,
    // it should reject with the original error
    await expect(optimizeSVG(mockBlob)).rejects.toThrow('Text extraction failed');
  });

  test('createImageSource should create image source from blob', async () => {
    const mockBlob = new Blob(['image data'], { type: 'image/png' });
    const { createImageSource } = await import('./transform.js');
    const result = await createImageSource({ blob: mockBlob });

    expect(global.URL.createObjectURL).toHaveBeenCalledWith(mockBlob);
    expect(result).toEqual({
      source: expect.any(Object),
      naturalWidth: 800,
      naturalHeight: 600,
    });
    expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  test('createVideoSource should create video source from blob', async () => {
    const mockBlob = new Blob(['video data'], { type: 'video/mp4' });
    const { createVideoSource } = await import('./transform.js');
    const result = await createVideoSource({ blob: mockBlob });

    expect(global.URL.createObjectURL).toHaveBeenCalledWith(mockBlob);
    expect(global.document.createElement).toHaveBeenCalledWith('video');
    expect(global.document.body.appendChild).toHaveBeenCalled();
    expect(result).toEqual({
      source: expect.any(Object),
      naturalWidth: 1920,
      naturalHeight: 1080,
    });
    expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  test('createImageSource should reject when the image cannot be decoded', async () => {
    // A HEIC image saved with a `.jpg` extension fires `error` instead of `load`
    // @ts-ignore - the mock is compatible enough for this test
    global.Image = UndecodableImage;

    const mockBlob = new Blob(['not an image'], { type: 'image/jpeg' });
    const { createImageSource } = await import('./transform.js');

    await expect(createImageSource({ blob: mockBlob })).rejects.toThrow('Failed to decode image');
    // The object URL is released rather than leaked
    expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  test('createVideoSource should reject when the video cannot be decoded', async () => {
    const videoElement = createUndecodableElement();

    global.document.createElement = vi.fn(() => videoElement);

    const mockBlob = new Blob(['not a video'], { type: 'video/mp4' });
    const { createVideoSource } = await import('./transform.js');

    await expect(createVideoSource({ blob: mockBlob })).rejects.toThrow('Failed to decode video');
    // The element is detached and the object URL released rather than leaked
    expect(global.document.body.removeChild).toHaveBeenCalledWith(videoElement);
    expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });

  test('createSource should delegate to createVideoSource for video blobs', async () => {
    const mockBlob = new Blob(['video data'], { type: 'video/mp4' });
    const { createSource } = await import('./transform.js');
    const result = await createSource(mockBlob);

    expect(global.document.createElement).toHaveBeenCalledWith('video');
    expect(result.naturalWidth).toBe(1920);
    expect(result.naturalHeight).toBe(1080);
  });

  test('createSource should delegate to createImageSource for image blobs', async () => {
    const mockBlob = new Blob(['image data'], { type: 'image/png' });
    const { createSource } = await import('./transform.js');
    const result = await createSource(mockBlob);

    expect(global.Image).toHaveBeenCalled();
    expect(result.naturalWidth).toBe(800);
    expect(result.naturalHeight).toBe(600);
  });

  test('transformImage should report the part of the image that’s kept', async () => {
    const blob = new Blob(['image data'], { type: 'image/png' });
    const { resizeCanvas } = await import('$lib/services/utils/media/image/resize');
    const { transformImage } = await import('./transform.js');
    const onCrop = vi.fn();
    const size = { width: 800, height: 600 };

    // Cropped to a square of half the height
    vi.mocked(resizeCanvas).mockReturnValue({
      scale: 0.5,
      width: 300,
      height: 300,
      area: [-50, 0, 400, 300],
    });
    await transformImage(blob, { fit: 'cover', onCrop });
    expect(onCrop).toHaveBeenCalledExactlyOnceWith({
      size,
      region: { x: 0, y: 0, width: 600, height: 600, angle: 0 },
    });

    // Padded at the top and bottom
    vi.mocked(resizeCanvas).mockReturnValue({
      scale: 0.5,
      width: 400,
      height: 400,
      area: [0, 50, 400, 300],
    });
    await transformImage(blob, { fit: 'pad', onCrop });
    expect(onCrop).toHaveBeenLastCalledWith({
      size,
      region: { x: 0, y: 0, width: 800, height: 800, angle: 0 },
    });

    // Less than a pixel is dropped by rounding the size
    vi.mocked(resizeCanvas).mockReturnValue({
      scale: 0.5,
      width: 400,
      height: 300,
      area: [0, -0.4, 400, 300.8],
    });
    await transformImage(blob, { fit: 'crop', onCrop });
    expect(onCrop).toHaveBeenCalledTimes(2);
  });

  test('transformImage should not report the part kept if the export fails', async () => {
    const { exportCanvasAsBlob } = await import('$lib/services/utils/media/image/encode');
    const { resizeCanvas } = await import('$lib/services/utils/media/image/resize');
    const { transformImage } = await import('./transform.js');
    const onCrop = vi.fn();

    vi.mocked(exportCanvasAsBlob).mockRejectedValueOnce(new Error('Failed to encode'));
    vi.mocked(resizeCanvas).mockReturnValue({
      scale: 0.5,
      width: 300,
      height: 300,
      area: [-50, 0, 400, 300],
    });

    await expect(transformImage(new Blob([]), { fit: 'cover', onCrop })).rejects.toThrow(
      'Failed to encode',
    );
    expect(onCrop).not.toHaveBeenCalled();
  });

  test('transformImage should transform image using createImageBitmap path', async () => {
    const mockBlob = new Blob(['image data'], { type: 'image/png' });
    const mockResultBlob = new Blob(['transformed'], { type: 'image/png' });
    const { exportCanvasAsBlob } = await import('$lib/services/utils/media/image/encode');
    const { resizeCanvas } = await import('$lib/services/utils/media/image/resize');
    const { transformImage } = await import('./transform.js');

    vi.mocked(exportCanvasAsBlob).mockResolvedValue(mockResultBlob);
    vi.mocked(resizeCanvas).mockReturnValue({
      scale: 1,
      width: 800,
      height: 600,
      area: [-10, 0, 820, 600],
    });

    const { limitImageDecoding } = await import('$lib/services/utils/media/image/decode');
    const result = await transformImage(mockBlob, { format: 'jpeg', quality: 90, fit: 'cover' });
    const bitmap = await vi.mocked(global.createImageBitmap).mock.results[0].value;

    // The decoding waits for its turn among the other full-size decodes
    expect(limitImageDecoding).toHaveBeenCalledOnce();
    expect(global.createImageBitmap).toHaveBeenCalledWith(mockBlob);
    // The decoded pixels are released once drawn
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(resizeCanvas).toHaveBeenCalledWith(
      expect.anything(),
      { width: bitmap.width, height: bitmap.height },
      { fit: 'cover', width: undefined, height: undefined },
    );

    const canvas = /** @type {any} */ (vi.mocked(exportCanvasAsBlob).mock.calls[0][0]);

    // JPEG has no transparency, so there’s a white background
    expect(canvas.getContext.mock.results[0].value.fillStyle).toBe('#fff');
    expect(canvas.getContext.mock.results[0].value.fillRect).toHaveBeenCalledWith(-10, 0, 820, 600);
    // The image is larger than the canvas, so it’s cropped
    expect(canvas.getContext.mock.results[0].value.drawImage).toHaveBeenCalledWith(
      bitmap,
      -10,
      0,
      820,
      600,
    );
    expect(exportCanvasAsBlob).toHaveBeenCalledWith(expect.any(Object), {
      format: 'jpeg',
      quality: 90,
      nativeOnly: false,
    });
    expect(result).toBe(mockResultBlob);
  });

  test('transformImage should fall back to createSource when createImageBitmap fails', async () => {
    const mockBlob = new Blob(['svg data'], { type: 'image/svg+xml' });
    const mockResultBlob = new Blob(['transformed'], { type: 'image/png' });
    const { exportCanvasAsBlob } = await import('$lib/services/utils/media/image/encode');
    const { resizeCanvas } = await import('$lib/services/utils/media/image/resize');
    const { transformImage } = await import('./transform.js');

    // Make createImageBitmap fail for SVG
    vi.mocked(global.createImageBitmap).mockRejectedValue(new Error('SVG not supported'));
    vi.mocked(exportCanvasAsBlob).mockResolvedValue(mockResultBlob);
    vi.mocked(resizeCanvas).mockReturnValue({
      scale: 1,
      width: 800,
      height: 600,
      area: [0, 0, 800, 600],
    });

    const result = await transformImage(mockBlob);

    expect(global.createImageBitmap).toHaveBeenCalledWith(mockBlob);
    expect(global.Image).toHaveBeenCalled(); // Fallback to createImageSource
    expect(result).toBe(mockResultBlob);
  });

  test('transformImage should decode a HEIC image with the library', async () => {
    const mockBlob = new Blob(['heic data'], { type: 'image/heic' });
    const mockResultBlob = new Blob(['transformed'], { type: 'image/webp' });
    const mockImageData = { width: 4032, height: 3024 };
    const mockBitmap = { width: 4032, height: 3024, close: vi.fn() };
    const { exportCanvasAsBlob } = await import('$lib/services/utils/media/image/encode');
    const { decodeHEIC } = await import('$lib/services/utils/media/image/heic');
    const { sniffRasterImageFormat } = await import('$lib/services/utils/media/image/sniff');
    const { resizeCanvas } = await import('$lib/services/utils/media/image/resize');
    const { transformImage } = await import('./transform.js');

    // Only Safari decodes HEIC natively
    vi.mocked(global.createImageBitmap)
      .mockRejectedValueOnce(new Error('Not supported'))
      .mockResolvedValueOnce(/** @type {any} */ (mockBitmap));
    vi.mocked(sniffRasterImageFormat).mockResolvedValue('heic');
    vi.mocked(decodeHEIC).mockResolvedValue(/** @type {any} */ (mockImageData));
    vi.mocked(exportCanvasAsBlob).mockResolvedValue(mockResultBlob);
    vi.mocked(resizeCanvas).mockReturnValue({
      scale: 1,
      width: 4032,
      height: 3024,
      area: [0, 0, 4032, 3024],
    });

    const result = await transformImage(mockBlob, { format: 'webp' });

    expect(global.createImageBitmap).toHaveBeenNthCalledWith(1, mockBlob);
    expect(sniffRasterImageFormat).toHaveBeenCalledWith(mockBlob);
    expect(decodeHEIC).toHaveBeenCalledWith(mockBlob);
    // The decoded pixels are turned into a bitmap, which is drawn and then released
    expect(global.createImageBitmap).toHaveBeenNthCalledWith(2, mockImageData);
    expect(resizeCanvas).toHaveBeenCalledWith(
      expect.anything(),
      { width: 4032, height: 3024 },
      expect.anything(),
    );
    expect(mockBitmap.close).toHaveBeenCalled();
    expect(global.Image).not.toHaveBeenCalled();
    expect(result).toBe(mockResultBlob);
  });

  test('transformImage should reject when a HEIC image cannot be decoded', async () => {
    const mockBlob = new Blob(['heic data'], { type: 'image/jpeg' });
    const { decodeHEIC } = await import('$lib/services/utils/media/image/heic');
    const { sniffRasterImageFormat } = await import('$lib/services/utils/media/image/sniff');
    const { transformImage } = await import('./transform.js');

    vi.mocked(global.createImageBitmap).mockRejectedValue(new Error('Not supported'));
    vi.mocked(sniffRasterImageFormat).mockResolvedValue('heic');
    vi.mocked(decodeHEIC).mockRejectedValue(new Error('Decoding error'));

    // No point trying `<img>`, which can’t decode it either
    await expect(transformImage(mockBlob)).rejects.toThrow('Decoding error');
    expect(global.Image).not.toHaveBeenCalled();
  });

  test('transformImage should reject when the fallback source cannot be decoded', async () => {
    // @ts-ignore - the mock is compatible enough for this test
    global.Image = UndecodableImage;

    const mockBlob = new Blob(['heic data'], { type: 'image/jpeg' });
    const { transformImage } = await import('./transform.js');

    vi.mocked(global.createImageBitmap).mockRejectedValue(new Error('Not supported'));

    // Both `createImageBitmap` and the `<img>` fallback fail, so there’s no source to draw
    await expect(transformImage(mockBlob)).rejects.toThrow('Failed to decode image');
  });

  test('transformImage should handle video source and clean up', async () => {
    const mockBlob = new Blob(['video data'], { type: 'video/mp4' });
    const mockResultBlob = new Blob(['transformed'], { type: 'image/png' });
    const { exportCanvasAsBlob } = await import('$lib/services/utils/media/image/encode');
    const { resizeCanvas } = await import('$lib/services/utils/media/image/resize');
    const { transformImage } = await import('./transform.js');

    // Make createImageBitmap fail to force createSource path
    vi.mocked(global.createImageBitmap).mockRejectedValue(new Error('Not supported'));
    vi.mocked(exportCanvasAsBlob).mockResolvedValue(mockResultBlob);
    vi.mocked(resizeCanvas).mockReturnValue({
      scale: 1,
      width: 1920,
      height: 1080,
      area: [0, 0, 1920, 1080],
    });

    const { limitImageDecoding } = await import('$lib/services/utils/media/image/decode');
    const result = await transformImage(mockBlob);

    // A video may never become playable in a background tab, so it doesn’t take a decoding slot
    expect(limitImageDecoding).not.toHaveBeenCalled();
    expect(global.createImageBitmap).toHaveBeenCalledWith(mockBlob);
    expect(global.document.createElement).toHaveBeenCalledWith('video');
    expect(global.document.body.appendChild).toHaveBeenCalled();
    expect(global.document.body.removeChild).toHaveBeenCalled();
    expect(result).toBe(mockResultBlob);
  });

  test('transformImage should use default options when none provided', async () => {
    const mockBlob = new Blob(['image data'], { type: 'image/png' });
    const mockResultBlob = new Blob(['transformed'], { type: 'image/png' });
    const { exportCanvasAsBlob } = await import('$lib/services/utils/media/image/encode');
    const { transformImage } = await import('./transform.js');

    vi.mocked(exportCanvasAsBlob).mockResolvedValue(mockResultBlob);

    const result = await transformImage(mockBlob);

    expect(exportCanvasAsBlob).toHaveBeenCalledWith(expect.any(Object), {
      format: 'png',
      quality: 85,
      nativeOnly: false,
    });
    expect(result).toBe(mockResultBlob);
  });

  test('optimizeSVG should handle SVGO optimization', async () => {
    const originalSVG = '<svg><rect /></svg>';
    const optimizedSVG = '<svg><rect/></svg>';
    const mockBlob = new Blob([originalSVG], { type: 'image/svg+xml' });

    const mockSVGO = {
      optimize: vi.fn().mockReturnValue({ data: optimizedSVG }),
    };

    const { loadModule } = await import('$lib/services/app/dependencies');
    const { optimizeSVG } = await import('./transform.js');

    vi.mocked(loadModule).mockResolvedValue(mockSVGO);

    const result = await optimizeSVG(mockBlob);

    expect(loadModule).toHaveBeenCalledWith('svgo', 'dist/svgo.browser.js');
    expect(mockSVGO.optimize).toHaveBeenCalledWith(originalSVG);
    expect(result).toBeInstanceOf(Blob);
    expect(result.type).toBe('image/svg+xml');
  });

  test('optimizeSVG should return original blob when SVGO fails', async () => {
    const originalSVG = '<svg><rect /></svg>';
    const mockBlob = new Blob([originalSVG], { type: 'image/svg+xml' });
    const { loadModule } = await import('$lib/services/app/dependencies');
    const { optimizeSVG } = await import('./transform.js');

    vi.mocked(loadModule).mockRejectedValue(new Error('SVGO failed'));

    const result = await optimizeSVG(mockBlob);

    expect(result).toBe(mockBlob);
  });

  test('optimizeSVG should handle text extraction errors', async () => {
    // Create a blob that will cause text extraction to fail
    const mockBlob = /** @type {any} */ ({
      type: 'image/svg+xml',
      text: vi.fn().mockRejectedValue(new Error('Text extraction failed')),
    });

    const { optimizeSVG } = await import('./transform.js');

    // Since the function doesn't handle text extraction errors,
    // it should reject with the original error
    await expect(optimizeSVG(mockBlob)).rejects.toThrow('Text extraction failed');
  });
});
