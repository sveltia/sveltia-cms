import { describe, expect, test } from 'vitest';

import {
  getEditedImageMetadata,
  getFocalPointAt,
  getFocalPointInRegion,
  getStoredFocalPoint,
  getUnsizedImageWidth,
  isCenterFocalPoint,
  moveFocalPoint,
  normalizeFocalPoint,
  parseFocalPoint,
} from '$lib/services/assets/focal-point';

describe('getFocalPointAt()', () => {
  const rect = { left: 100, top: 50, width: 200, height: 100 };

  test('gets the point at the given position on the image', () => {
    expect(getFocalPointAt({ clientX: 160, clientY: 120, rect })).toEqual({ x: 30, y: 70 });
    // Outside the image, e.g. while dragging past an edge
    expect(getFocalPointAt({ clientX: 50, clientY: 300, rect })).toEqual({ x: 0, y: 100 });
  });

  test('gets nothing while the image has no size', () => {
    expect(getFocalPointAt({ clientX: 160, clientY: 120, rect: { ...rect, width: 0 } })).toBe(
      undefined,
    );
  });
});

describe('getUnsizedImageWidth()', () => {
  test('fits the image in the picker, up to the largest height', () => {
    expect(getUnsizedImageWidth(2)).toBe('min(100cqi, 480px)');
    expect(getUnsizedImageWidth(0.5)).toBe('min(100cqi, 120px)');
  });
});

describe('getStoredFocalPoint()', () => {
  test('gets nothing for the center', () => {
    expect(getStoredFocalPoint({ x: 30, y: 70 })).toEqual({ x: 30, y: 70 });
    expect(getStoredFocalPoint({ x: 50, y: 50 })).toBe(undefined);
    expect(getStoredFocalPoint(undefined)).toBe(undefined);
  });
});

describe('moveFocalPoint()', () => {
  test('moves the point with the arrow keys, Home and End', () => {
    const focus = { x: 30, y: 70 };

    expect(moveFocalPoint(focus, { key: 'ArrowLeft' })).toEqual({ x: 29, y: 70 });
    expect(moveFocalPoint(focus, { key: 'ArrowRight', shiftKey: true })).toEqual({ x: 40, y: 70 });
    expect(moveFocalPoint(focus, { key: 'ArrowUp' })).toEqual({ x: 30, y: 69 });
    expect(moveFocalPoint(focus, { key: 'ArrowDown', shiftKey: true })).toEqual({ x: 30, y: 80 });
    expect(moveFocalPoint(focus, { key: 'Home' })).toEqual({ x: 0, y: 70 });
    expect(moveFocalPoint(focus, { key: 'End' })).toEqual({ x: 100, y: 70 });
    // From the center, and kept within the image
    expect(moveFocalPoint(undefined, { key: 'ArrowRight' })).toEqual({ x: 51, y: 50 });
    expect(moveFocalPoint({ x: 0, y: 0 }, { key: 'ArrowUp' })).toEqual({ x: 0, y: 0 });
  });

  test('leaves the point alone for any other key', () => {
    expect(moveFocalPoint({ x: 30, y: 70 }, { key: 'Enter' })).toBe(undefined);
    // Left to browser and system shortcuts
    expect(moveFocalPoint({ x: 30, y: 70 }, { key: 'ArrowLeft', ctrlKey: true })).toBe(undefined);
    expect(moveFocalPoint({ x: 30, y: 70 }, { key: 'ArrowLeft', altKey: true })).toBe(undefined);
    expect(moveFocalPoint({ x: 30, y: 70 }, { key: 'Home', metaKey: true })).toBe(undefined);
  });
});

describe('normalizeFocalPoint()', () => {
  test('rounds to one decimal place and keeps the point within the image', () => {
    expect(normalizeFocalPoint({ x: 30.456, y: 70.04 })).toEqual({ x: 30.5, y: 70 });
    expect(normalizeFocalPoint({ x: -5, y: 120 })).toEqual({ x: 0, y: 100 });
  });
});

describe('isCenterFocalPoint()', () => {
  test('tells the center apart', () => {
    expect(isCenterFocalPoint({ x: 50, y: 50 })).toBe(true);
    expect(isCenterFocalPoint({ x: 50, y: 50.1 })).toBe(false);
  });
});

describe('parseFocalPoint()', () => {
  test('gets a point with both positions within the image', () => {
    expect(parseFocalPoint({ x: 30.5, y: 70 })).toEqual({ x: 30.5, y: 70 });
    expect(parseFocalPoint({ x: 0, y: 100 })).toEqual({ x: 0, y: 100 });
  });

  test('gets nothing for anything else', () => {
    [undefined, '30% 70%', [30, 70], { x: 30 }, { x: '30', y: 70 }, { x: -1, y: 50 }].forEach(
      (value) => {
        expect(parseFocalPoint(value)).toBe(undefined);
      },
    );
  });
});

describe('getFocalPointInRegion()', () => {
  const size = { width: 400, height: 200 };
  const whole = { x: 0, y: 0, ...size, angle: 0 };

  test('keeps the point if the image is only scaled', () => {
    expect(getFocalPointInRegion({ x: 80, y: 20 }, { size, region: whole })).toEqual({
      x: 80,
      y: 20,
    });
    expect(getFocalPointInRegion({ x: 100, y: 0 }, { size, region: whole })).toEqual({
      x: 100,
      y: 0,
    });
  });

  test('follows the spot in a cropped image', () => {
    // The right half
    const region = { x: 100, y: 0, width: 200, height: 200, angle: 0 };

    expect(getFocalPointInRegion({ x: 80, y: 20 }, { size, region })).toEqual({ x: 60, y: 20 });
    // Now the center
    expect(getFocalPointInRegion({ x: 75, y: 50 }, { size, region })).toBeUndefined();
    // Cropped out
    expect(getFocalPointInRegion({ x: 20, y: 20 }, { size, region })).toBeUndefined();
    expect(
      getFocalPointInRegion({ x: 75, y: 90 }, { size, region: { ...region, height: 100 } }),
    ).toBeUndefined();
  });

  test('follows the spot in a rotated image', () => {
    const region = { x: 0, y: 0, width: 200, height: 400, angle: 90 };

    // The top right corner goes to the bottom right
    expect(getFocalPointInRegion({ x: 100, y: 0 }, { size, region })).toEqual({ x: 100, y: 100 });
    expect(getFocalPointInRegion({ x: 80, y: 20 }, { size, region })).toEqual({ x: 80, y: 80 });
  });
});

describe('getEditedImageMetadata()', () => {
  const size = { width: 400, height: 200 };
  const edit = { size, region: { x: 0, y: 0, width: 200, height: 200, angle: 0 } };

  test('keeps the metadata with the focal point over the same spot', () => {
    expect(getEditedImageMetadata({ credit: 'Jane', focus: { x: 60, y: 20 } }, edit)).toEqual({
      credit: 'Jane',
      focus: { x: 70, y: 20 },
    });
  });

  test('removes the focal point if the spot has been cropped out', () => {
    expect(getEditedImageMetadata({ credit: 'Jane', focus: { x: 10, y: 20 } }, edit)).toEqual({
      credit: 'Jane',
    });
  });

  test('gives nothing if there was only a focal point', () => {
    expect(getEditedImageMetadata({ focus: { x: 10, y: 20 } }, edit)).toBeUndefined();
  });

  test('leaves the metadata without a focal point', () => {
    expect(getEditedImageMetadata({ credit: 'Jane' }, edit)).toEqual({ credit: 'Jane' });
  });
});
