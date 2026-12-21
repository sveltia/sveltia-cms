import { describe, expect, test } from 'vitest';

import { calculateResize, resizeCanvas } from '$lib/services/utils/media/image/resize';

describe('Test calculateResize()', () => {
  test('scale-down', () => {
    const landscapeTarget = { width: 1024, height: 768 };
    const portraitTarget = { width: 768, height: 1024 };

    expect(
      calculateResize({ width: 1024, height: 768 }, { ...landscapeTarget, fit: 'scale-down' }),
    ).toMatchObject({
      scale: 1,
      width: 1024,
      height: 768,
    });
    expect(
      calculateResize({ width: 2048, height: 1536 }, { ...landscapeTarget, fit: 'scale-down' }),
    ).toMatchObject({
      scale: 0.5,
      width: 1024,
      height: 768,
    });
    expect(
      calculateResize({ width: 800, height: 600 }, { ...landscapeTarget, fit: 'scale-down' }),
    ).toMatchObject({
      scale: 1,
      width: 800,
      height: 600,
    });

    expect(
      calculateResize({ width: 1024, height: 768 }, { ...portraitTarget, fit: 'scale-down' }),
    ).toMatchObject({
      scale: 0.75,
      width: 768,
      height: 576,
    });
    expect(
      calculateResize({ width: 2048, height: 1536 }, { ...portraitTarget, fit: 'scale-down' }),
    ).toMatchObject({
      scale: 0.375,
      width: 768,
      height: 576,
    });
    expect(
      calculateResize({ width: 800, height: 600 }, { ...portraitTarget, fit: 'scale-down' }),
    ).toMatchObject({
      scale: 0.96,
      width: 768,
      height: 576,
    });
  });

  test('contain fit option', () => {
    // Landscape image in landscape target
    expect(
      calculateResize({ width: 200, height: 100 }, { width: 100, height: 50, fit: 'contain' }),
    ).toMatchObject({
      scale: 0.5,
      width: 100,
      height: 50,
    });

    // Portrait image in portrait target
    expect(
      calculateResize({ width: 100, height: 200 }, { width: 50, height: 100, fit: 'contain' }),
    ).toMatchObject({
      scale: 0.5,
      width: 50,
      height: 100,
    });

    // Portrait image in landscape target (targetWidth > targetHeight)
    expect(
      calculateResize({ width: 100, height: 200 }, { width: 100, height: 50, fit: 'contain' }),
    ).toMatchObject({
      scale: 0.25,
      width: 25,
      height: 50,
    });
  });

  test('scale-down converted to contain', () => {
    // Larger landscape image with landscape target - fits scale-down to contain
    expect(
      calculateResize(
        { width: 2048, height: 1536 },
        { width: 1024, height: 768, fit: 'scale-down' },
      ),
    ).toMatchObject({
      scale: 0.5,
      width: 1024,
      height: 768,
    });

    // Larger portrait image with portrait target - fits scale-down to contain
    expect(
      calculateResize(
        { width: 1536, height: 2048 },
        { width: 768, height: 1024, fit: 'scale-down' },
      ),
    ).toMatchObject({
      scale: 0.5,
      width: 768,
      height: 1024,
    });

    // Larger portrait image in landscape target - scale-down converts to contain
    expect(
      calculateResize({ width: 200, height: 400 }, { width: 300, height: 100, fit: 'scale-down' }),
    ).toMatchObject({
      scale: 0.25,
      width: 50,
      height: 100,
    });
  });

  test('only width exceeds target (issue #701)', () => {
    // 4000x2000 with 2560x2560 target — only width exceeds, should still resize
    expect(
      calculateResize(
        { width: 4000, height: 2000 },
        { width: 2560, height: 2560, fit: 'scale-down' },
      ),
    ).toMatchObject({
      scale: 0.64,
      width: 2560,
      height: 1280,
    });
  });

  test('only height exceeds target', () => {
    // 2000x4000 with 2560x2560 target — only height exceeds, should still resize
    expect(
      calculateResize(
        { width: 2000, height: 4000 },
        { width: 2560, height: 2560, fit: 'scale-down' },
      ),
    ).toMatchObject({
      scale: 0.64,
      width: 1280,
      height: 2560,
    });
  });

  test('square target with non-square image', () => {
    // Landscape in square target
    expect(
      calculateResize({ width: 400, height: 200 }, { width: 100, height: 100, fit: 'contain' }),
    ).toMatchObject({
      scale: 0.25,
      width: 100,
      height: 50,
    });

    // Portrait in square target
    expect(
      calculateResize({ width: 200, height: 400 }, { width: 100, height: 100, fit: 'contain' }),
    ).toMatchObject({
      scale: 0.25,
      width: 50,
      height: 100,
    });
  });

  test('landscape image in portrait target with contain', () => {
    expect(
      calculateResize({ width: 400, height: 200 }, { width: 100, height: 300, fit: 'contain' }),
    ).toMatchObject({
      scale: 0.25,
      width: 100,
      height: 50,
    });
  });

  test('keeps at least a pixel of a thin image', () => {
    const target = { width: 1600, height: 900 };

    expect(calculateResize({ width: 2000, height: 1 }, target)).toMatchObject({
      width: 1600,
      height: 1,
      area: [0, 0, 1600, 1],
    });
    expect(calculateResize({ width: 1, height: 3000 }, target)).toMatchObject({
      width: 1,
      height: 900,
    });
  });

  test('default parameters', () => {
    const source = { width: 100, height: 50 };

    // No target provided - should return original
    expect(calculateResize(source)).toMatchObject({
      scale: 1,
      width: 100,
      height: 50,
    });

    // Empty target - should use defaults
    expect(calculateResize(source, {})).toMatchObject({
      scale: 1,
      width: 100,
      height: 50,
    });

    // Unknown fit option - should be taken as the default
    expect(
      calculateResize(
        { width: 100, height: 50 },
        { width: 50, height: 25, fit: /** @type {'contain'} */ ('unknown') },
      ),
    ).toMatchObject({
      scale: 0.5,
      width: 50,
      height: 25,
    });
  });

  // The results given in the Cloudflare documentation
  test.each(
    /** @type {const} */ ([
      ['scale-down', [1080, 720], [500, 500], [500, 333]],
      ['scale-down', [1080, 720], [2000, 2000], [1080, 720]],
      ['contain', [1080, 720], [2160, 2160], [2160, 1440]],
      ['scale-up', [1080, 720], [2160, 2160], [2160, 1440]],
      ['scale-up', [1080, 720], [500, 500], [1080, 720]],
      ['cover', [1080, 720], [500, 500], [500, 500]],
      ['cover', [100, 100], [500, 300], [500, 300]],
      ['crop', [1080, 720], [500, 500], [500, 500]],
      ['crop', [1080, 720], [1296, 1296], [1080, 720]],
      // Larger on one side only
      ['crop', [2000, 500], [1000, 1000], [1000, 500]],
      ['aspect-crop', [1080, 720], [500, 500], [500, 500]],
      ['aspect-crop', [612, 613], [1920, 1120], [612, 357]],
      ['pad', [1080, 720], [1080, 1080], [1080, 1080]],
      ['squeeze', [1080, 720], [500, 500], [500, 500]],
    ]),
  )('%s: %o to %o', (fit, [w, h], [width, height], [newWidth, newHeight]) => {
    const result = calculateResize({ width: w, height: h }, { width, height, fit });

    expect(result).toMatchObject({ width: newWidth, height: newHeight });
  });

  test.each(
    /** @type {const} */ ([
      'scale-down',
      'contain',
      'cover',
      'crop',
      'aspect-crop',
      'pad',
      'squeeze',
    ]),
  )('%s keeps the aspect ratio with a single dimension', (fit) => {
    const source = { width: 800, height: 600 };

    expect(calculateResize(source, { width: 400, fit })).toMatchObject({ width: 400, height: 300 });
    expect(calculateResize(source, { height: 300, fit })).toMatchObject({
      width: 400,
      height: 300,
    });
  });

  test('same dimensions check', () => {
    const source = { width: 100, height: 100 };
    const target = { width: 100, height: 100 };

    expect(calculateResize(source, target)).toMatchObject({
      scale: 1,
      width: 100,
      height: 100,
    });
  });

  describe('area to draw the image in', () => {
    /**
     * Get the area for a 1080 × 720 image.
     * @param {number} size Width and height of the target.
     * @param {any} [fit] Fit option.
     * @returns {number[]} Area.
     */
    const getArea = (size, fit) =>
      calculateResize({ width: 1080, height: 720 }, { width: size, height: size, fit }).area;

    test('fills the canvas with the whole image', () => {
      expect(getArea(540)).toEqual([0, 0, 540, 360]);
      expect(getArea(540, 'contain')).toEqual([0, 0, 540, 360]);
      expect(getArea(540, 'squeeze')).toEqual([0, 0, 540, 540]);
    });

    test('crops the image around its center', () => {
      expect(getArea(360, 'cover')).toEqual([-90, 0, 540, 360]);
      expect(getArea(360, 'crop')).toEqual([-90, 0, 540, 360]);
      // Not scaled up
      expect(getArea(2000, 'aspect-crop')).toEqual([-180, 0, 1080, 720]);
    });

    test('centers the image in the added space', () => {
      expect(getArea(540, 'pad')).toEqual([0, 90, 540, 360]);
      expect(getArea(1280, 'pad')).toEqual([100, 280, 1080, 720]);
    });
  });
});

describe('Test resizeCanvas()', () => {
  test('should resize HTMLCanvasElement', () => {
    const mockCanvas = /** @type {any} */ ({
      width: 0,
      height: 0,
    });

    const source = { width: 200, height: 100 };
    const target = { width: 100, height: 50, fit: /** @type {'contain'} */ ('contain') };
    const result = resizeCanvas(mockCanvas, source, target);

    expect(mockCanvas.width).toBe(100);
    expect(mockCanvas.height).toBe(50);
    expect(result).toMatchObject({ scale: 0.5, width: 100, height: 50 });
  });

  test('should resize OffscreenCanvas', () => {
    const mockOffscreenCanvas = /** @type {any} */ ({
      width: 0,
      height: 0,
    });

    const source = { width: 400, height: 300 };
    const target = { width: 200, height: 150 };
    const result = resizeCanvas(mockOffscreenCanvas, source, target);

    expect(mockOffscreenCanvas.width).toBe(200);
    expect(mockOffscreenCanvas.height).toBe(150);
    expect(result.scale).toBeLessThan(1);
  });

  test.each(
    /** @type {const} */ ([
      ['scale-down', [871, 1307], [599, 900]],
      ['contain', [507, 380], [1200, 900]],
      ['crop', [2327, 1745], [1600, 900]],
    ]),
  )('isn’t a pixel short due to a rounding error with %s', (fit, [w, h], [width, height]) => {
    const mockCanvas = /** @type {any} */ ({ width: 0, height: 0 });

    resizeCanvas(mockCanvas, { width: w, height: h }, { width: 1600, height: 900, fit });
    expect(mockCanvas).toEqual({ width, height });
  });

  test('should handle no target dimensions', () => {
    const mockCanvas = /** @type {any} */ ({
      width: 0,
      height: 0,
    });

    const source = { width: 150, height: 100 };
    const result = resizeCanvas(mockCanvas, source);

    expect(mockCanvas.width).toBe(150);
    expect(mockCanvas.height).toBe(100);
    expect(result).toMatchObject({ scale: 1, width: 150, height: 100 });
  });
});
