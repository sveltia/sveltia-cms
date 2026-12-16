import { describe, expect, test } from 'vitest';

import {
  alignCrop,
  clampAround,
  cropRegion,
  getBounds,
  getLargestCrop,
  getTrigonometry,
  isSameCrop,
  limitCrop,
  normalizeAngle,
  placeCrop,
  resizeCrop,
  rotatePoint,
  snapAngle,
} from './geometry';

/**
 * @import { Rect } from './geometry';
 */

const base = { width: 400, height: 200 };

/**
 * Check that every corner of a crop is in the rotated image.
 * @param {Rect} crop Crop.
 * @param {number} angle Angle in degrees.
 */
const expectInside = ({ x, y, width, height }, angle) => {
  [-0.5, 0.5].forEach((h) => {
    [-0.5, 0.5].forEach((v) => {
      const corner = rotatePoint({ x: x + width * h, y: y + height * v }, -angle);

      expect(Math.abs(corner.x)).toBeLessThanOrEqual(base.width / 2 + 0.001);
      expect(Math.abs(corner.y)).toBeLessThanOrEqual(base.height / 2 + 0.001);
    });
  });
};

describe('getTrigonometry()', () => {
  test('is exact for a right angle', () => {
    expect(getTrigonometry(0)).toEqual({ sin: 0, cos: 1 });
    expect(getTrigonometry(90)).toEqual({ sin: 1, cos: 0 });
    expect(getTrigonometry(180)).toEqual({ sin: 0, cos: -1 });
    expect(getTrigonometry(-90)).toEqual({ sin: -1, cos: 0 });
  });

  test('calculates the values for another angle', () => {
    expect(getTrigonometry(30).sin).toBeCloseTo(0.5);
    expect(getTrigonometry(60).cos).toBeCloseTo(0.5);
  });
});

describe('normalizeAngle()', () => {
  test('keeps an angle in the range as it is', () => {
    expect(normalizeAngle(0)).toBe(0);
    expect(normalizeAngle(18.2)).toBe(18.2);
    expect(normalizeAngle(180)).toBe(180);
    expect(normalizeAngle(-179)).toBe(-179);
  });

  test('brings another angle into the range', () => {
    expect(normalizeAngle(-180)).toBe(180);
    expect(normalizeAngle(190)).toBe(-170);
    expect(normalizeAngle(370)).toBe(10);
    expect(normalizeAngle(-370)).toBe(-10);
  });
});

describe('snapAngle()', () => {
  test('rounds the angle to a tenth of a degree', () => {
    expect(snapAngle(18.1999)).toBe(18.2);
    expect(snapAngle(341.8)).toBe(-18.2);
  });

  test('snaps to a right angle', () => {
    expect(snapAngle(0.9)).toBe(0);
    expect(snapAngle(89.2)).toBe(90);
    expect(snapAngle(-180.4)).toBe(180);
    expect(snapAngle(1.1)).toBe(1.1);
  });

  test('rounds the angle to 15 degrees on request', () => {
    expect(snapAngle(20, true)).toBe(15);
    expect(snapAngle(200, true)).toBe(-165);
  });
});

describe('rotatePoint()', () => {
  test('rotates a point clockwise', () => {
    expect(rotatePoint({ x: 10, y: 0 }, 90)).toEqual({ x: 0, y: 10 });
    expect(rotatePoint({ x: 10, y: 5 }, 180)).toEqual({ x: -10, y: -5 });
  });
});

describe('getBounds()', () => {
  test('gets the box around a rotated rectangle', () => {
    expect(getBounds(base, 0)).toEqual(base);
    expect(getBounds(base, -90)).toEqual({ width: 200, height: 400 });
    expect(getBounds({ width: 100, height: 100 }, 45).width).toBeCloseTo(141.42);
  });
});

describe('clampAround()', () => {
  test('limits a number', () => {
    expect(clampAround(5, 3)).toBe(3);
    expect(clampAround(-5, 3)).toBe(-3);
    expect(clampAround(2, 3)).toBe(2);
    expect(Math.abs(clampAround(2, -1))).toBe(0);
  });
});

describe('getLargestCrop()', () => {
  test('covers an upright image', () => {
    expect(getLargestCrop({ base, angle: 0 })).toEqual({ x: 0, y: 0, width: 400, height: 200 });
    expect(getLargestCrop({ base, angle: 90 })).toEqual({ x: 0, y: 0, width: 200, height: 400 });
  });

  test.each([5, 30, 45, 80, -20, 135])('stays in an image rotated by %d degrees', (angle) => {
    const crop = getLargestCrop({ base, angle });

    expect(crop.width * crop.height).toBeGreaterThan(5000);
    expectInside(crop, angle);
  });

  test('works with a portrait image', () => {
    const portrait = { width: 200, height: 400 };
    const crop = getLargestCrop({ base: portrait, angle: 45 });
    const rotated = getLargestCrop({ base, angle: 45 });

    expect(crop.width).toBeCloseTo(rotated.height);
    expect(crop.height).toBeCloseTo(rotated.width);
  });

  test('keeps the given aspect ratio', () => {
    expect(getLargestCrop({ base, angle: 0, ratio: 1 })).toEqual({
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    });

    const crop = getLargestCrop({ base, angle: 20, ratio: 1.5 });

    expect(crop.width / crop.height).toBeCloseTo(1.5);
    expectInside(crop, 20);
  });
});

describe('placeCrop()', () => {
  test('leaves a crop in the image alone', () => {
    const crop = { x: 10, y: -10, width: 100, height: 100 };

    expect(placeCrop({ base, angle: 0, crop })).toEqual(crop);
  });

  test('moves a crop back into the image', () => {
    expect(
      placeCrop({ base, angle: 0, crop: { x: 500, y: -500, width: 100, height: 50 } }),
    ).toEqual({ x: 150, y: -75, width: 100, height: 50 });
  });

  test('scales down a crop that’s too large', () => {
    expect(placeCrop({ base, angle: 0, crop: { x: 0, y: 0, width: 200, height: 400 } })).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 200,
    });
  });

  test('works with a rotated image', () => {
    expectInside(
      placeCrop({ base, angle: 30, crop: { x: 300, y: 50, width: 150, height: 150 } }),
      30,
    );
  });
});

describe('limitCrop()', () => {
  const from = { x: 0, y: 0, width: 100, height: 100 };

  test('takes a crop in the image as requested', () => {
    const to = { x: 20, y: 0, width: 140, height: 100 };

    expect(limitCrop({ base, angle: 0, from, to })).toEqual(to);
  });

  test('stops at the edge of the image', () => {
    expect(
      limitCrop({ base, angle: 0, from, to: { x: 0, y: 0, width: 300, height: 300 } }),
    ).toEqual({ x: 0, y: 0, width: 200, height: 200 });
    expectInside(
      limitCrop({ base, angle: 30, from, to: { x: 0, y: 0, width: 600, height: 100 } }),
      30,
    );
  });
});

describe('resizeCrop()', () => {
  const crop = { x: 0, y: 0, width: 100, height: 100 };
  const args = { base, angle: 0, crop, minSize: 20 };

  test('drags an edge while the opposite one stays', () => {
    expect(resizeCrop({ ...args, direction: { x: 1, y: 0 }, delta: { x: 50, y: 30 } })).toEqual({
      x: 25,
      y: 0,
      width: 150,
      height: 100,
    });
    expect(resizeCrop({ ...args, direction: { x: 0, y: -1 }, delta: { x: 50, y: 30 } })).toEqual({
      x: 0,
      y: 15,
      width: 100,
      height: 70,
    });
  });

  test('slides a corner along the edge of the image', () => {
    expect(resizeCrop({ ...args, direction: { x: 1, y: 1 }, delta: { x: 50, y: 500 } })).toEqual({
      x: 25,
      y: 25,
      width: 150,
      height: 150,
    });
  });

  test('keeps the aspect ratio', () => {
    expect(
      resizeCrop({ ...args, ratio: 1, direction: { x: 1, y: 1 }, delta: { x: 20, y: 10 } }),
    ).toEqual({ x: 10, y: 10, width: 120, height: 120 });
    // The other side grows on both ends with an edge
    expect(
      resizeCrop({ ...args, ratio: 1, direction: { x: 0, y: 1 }, delta: { x: 0, y: 20 } }),
    ).toEqual({ x: 0, y: 10, width: 120, height: 120 });
    expect(
      resizeCrop({ ...args, ratio: 1, direction: { x: 1, y: 1 }, delta: { x: 500, y: 0 } }),
    ).toEqual({ x: 25, y: 25, width: 150, height: 150 });
  });

  test('doesn’t go below the smallest size', () => {
    const direction = { x: 1, y: 1 };
    const delta = { x: -500, y: -500 };

    expect(resizeCrop({ ...args, direction, delta })).toMatchObject({ width: 20, height: 20 });
    expect(resizeCrop({ ...args, ratio: 1, direction, delta })).toMatchObject({
      width: 20,
      height: 20,
    });
    expect(resizeCrop({ ...args, minSize: 500, direction, delta })).toEqual(crop);
  });
});

describe('alignCrop()', () => {
  test('aligns a crop to the pixel grid', () => {
    expect(
      alignCrop({ base, angle: 0, crop: { x: 0.3, y: 0.2, width: 101.2, height: 99.7 } }),
    ).toEqual({ x: 0.5, y: 0, width: 101, height: 100 });
  });

  test('keeps a crop in the image and at least a pixel large', () => {
    expect(
      alignCrop({ base, angle: 90, crop: { x: 99.9, y: 0, width: 0.2, height: 400.4 } }),
    ).toEqual({ x: 99.5, y: 0, width: 1, height: 400 });
  });

  test('leaves the crop alone if the image is tilted', () => {
    const crop = { x: 0.3, y: 0.2, width: 10.2, height: 9.7 };

    expect(alignCrop({ base, angle: 10, crop })).toBe(crop);
  });
});

describe('isSameCrop()', () => {
  test('compares two crops', () => {
    const crop = { x: 0, y: 0, width: 100, height: 100 };

    expect(isSameCrop(crop, { ...crop, width: 100.5 })).toBe(true);
    expect(isSameCrop(crop, { ...crop, x: 1 })).toBe(false);
  });
});

describe('cropRegion()', () => {
  const original = { x: 0, y: 0, ...base, angle: 0 };

  test('gives the crop as a region of the image', () => {
    const crop = { x: 10, y: 20, width: 100, height: 50 };

    expect(cropRegion(original, { angle: 30, crop })).toEqual({ ...crop, angle: 30 });
  });

  test('combines one crop after another', () => {
    const first = cropRegion(original, {
      angle: 90,
      crop: { x: 10, y: 20, width: 100, height: 50 },
    });

    expect(cropRegion(first, { angle: 90, crop: { x: 1, y: 2, width: 30, height: 40 } })).toEqual({
      x: -19,
      y: 12,
      width: 30,
      height: 40,
      angle: 180,
    });
  });
});
