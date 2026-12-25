import { describe, expect, test } from 'vitest';

import {
  BUILT_IN_SIZES,
  clampDimension,
  findSizeIndex,
  getFrameSize,
  getPreviewSizes,
  getScale,
  getSizeForDrag,
  getSizeForKey,
  getViewport,
  isValidDimension,
  isValidSize,
  MAX_SIZE,
  MIN_SIZE,
  rotateSize,
} from './preview-size';

describe('isValidDimension', () => {
  test('accepts integers within the limits', () => {
    expect([MIN_SIZE, 390, MAX_SIZE].every(isValidDimension)).toBe(true);
    expect([49, 5001, 390.5, '390', undefined, NaN].some(isValidDimension)).toBe(false);
  });
});

describe('isValidSize', () => {
  test('takes a label, a width and an optional height', () => {
    expect(isValidSize({ label: 'A', width: 390 })).toBe(true);
    expect(isValidSize({ label: 'A', width: 390, height: 844 })).toBe(true);
    expect(isValidSize(undefined)).toBe(false);
    expect(isValidSize({ width: 390 })).toBe(false);
    expect(isValidSize({ label: 'A', width: 10 })).toBe(false);
    expect(isValidSize({ label: 'A', width: 390, height: 10 })).toBe(false);
  });
});

describe('getPreviewSizes', () => {
  test('replaces the built-in sizes with the valid configured ones', () => {
    const size = { label: 'A', width: 390 };

    expect(getPreviewSizes([size, { label: 'B', width: 1 }])).toEqual([size]);
  });

  test.each([[undefined], [true], [[]], [[{ label: 'B', width: 1 }]]])(
    'falls back to the built-in sizes with %o',
    (configured) => {
      expect(getPreviewSizes(configured)).toBe(BUILT_IN_SIZES);
    },
  );
});

describe('clampDimension', () => {
  test('rounds and limits', () => {
    expect(clampDimension(390.6)).toBe(391);
    expect(clampDimension(1)).toBe(MIN_SIZE);
    expect(clampDimension(10000)).toBe(MAX_SIZE);
  });
});

describe('getViewport', () => {
  const sizes = [{ label: 'A', width: 300, height: 600 }];

  test('uses the first size when nothing is saved', () => {
    expect(getViewport(undefined, sizes)).toEqual({
      enabled: false,
      width: 300,
      height: 600,
      zoom: 'fit',
    });
  });

  test('keeps a saved state, including a size without height', () => {
    expect(getViewport({ enabled: true, width: 500, zoom: 0.5 }, sizes)).toEqual({
      enabled: true,
      width: 500,
      height: undefined,
      zoom: 0.5,
    });
  });

  test('corrects values that are out of date', () => {
    expect(getViewport({ enabled: 'yes', width: 9999, height: 1, zoom: 3 }, sizes)).toEqual({
      enabled: false,
      width: MAX_SIZE,
      height: MIN_SIZE,
      zoom: 'fit',
    });
    expect(getViewport({ width: 'x', height: 500 }, sizes).height).toBe(600);
  });
});

describe('rotateSize', () => {
  test('swaps the dimensions, unless there is no height', () => {
    expect(rotateSize({ width: 390, height: 844 })).toEqual({ width: 844, height: 390 });
    expect(rotateSize({ width: 390 })).toEqual({ width: 390, height: undefined });
  });
});

describe('findSizeIndex', () => {
  const sizes = [
    { label: 'A', width: 844, height: 390 },
    { label: 'B', width: 390, height: 844 },
    { label: 'C', width: 600 },
  ];

  test('prefers the exact orientation, then the other one', () => {
    expect(findSizeIndex(sizes, { width: 390, height: 844 })).toBe(1);
    expect(findSizeIndex([sizes[1]], { width: 844, height: 390 })).toBe(0);
    expect(findSizeIndex(sizes, { width: 600 })).toBe(2);
  });

  test('gives -1 for a custom size', () => {
    expect(findSizeIndex(sizes, { width: 500 })).toBe(-1);
    expect(findSizeIndex(sizes, { width: 500, height: 500 })).toBe(-1);
  });
});

describe('getScale', () => {
  const base = { width: 1000, height: 500, availableWidth: 500, availableHeight: 500 };

  test('fits the frame without enlarging it', () => {
    expect(getScale({ ...base, zoom: 'fit' })).toBe(0.5);
    expect(getScale({ ...base, zoom: 'fit', availableHeight: 100 })).toBe(0.2);
    expect(getScale({ ...base, zoom: 'fit', availableWidth: 5000 })).toBe(1);
    // Only the width counts without a height
    expect(getScale({ ...base, height: undefined, zoom: 'fit', availableHeight: 10 })).toBe(0.5);
  });

  test('uses a fixed zoom, and 1 before the area is measured', () => {
    expect(getScale({ ...base, zoom: 0.75 })).toBe(0.75);
    expect(getScale({ ...base, zoom: 'fit', availableWidth: 0 })).toBe(1);
    expect(getScale({ ...base, zoom: 'fit', availableHeight: -12 })).toBe(1);
  });
});

describe('getFrameSize', () => {
  test('scales the size down, rounding down', () => {
    expect(getFrameSize({ width: 390, height: 844, scale: 0.5, availableHeight: 0 })).toEqual({
      width: 390,
      height: 844,
      scaledWidth: 195,
      scaledHeight: 422,
    });
  });

  test('fills the height of the area without a height', () => {
    const size = getFrameSize({ width: 1000, scale: 0.3, availableHeight: 500 });

    expect(size.height).toBe(1666);
    expect(size.scaledHeight).toBeLessThanOrEqual(500);
    expect(getFrameSize({ width: 100, scale: 1, availableHeight: -12 }).height).toBe(0);
  });
});

describe('getSizeForDrag', () => {
  const start = {
    width: 400,
    height: 600,
    scale: 0.5,
    availableWidth: 600,
    rtl: false,
    dx: 10,
    dy: 20,
  };

  test('changes the width by twice the distance, over the scale', () => {
    expect(getSizeForDrag({ ...start, edge: 'side' })).toEqual({ width: 440 });
    expect(getSizeForDrag({ ...start, edge: 'side', rtl: true })).toEqual({ width: 360 });
  });

  test('changes the width by the distance once the frame no longer fits', () => {
    // As wide as the area, like a desktop size with the Fit zoom
    const full = { ...start, edge: /** @type {const} */ ('side'), width: 1200 };

    expect(getSizeForDrag(full)).toEqual({ width: 1220 });
    expect(getSizeForDrag({ ...full, dx: -10 })).toEqual({ width: 1160 });
    // Larger than the area, then small enough to be centered
    expect(getSizeForDrag({ ...full, width: 1300, dx: -10 })).toEqual({ width: 1280 });
    expect(getSizeForDrag({ ...full, width: 1300, dx: -60 })).toEqual({ width: 1160 });
    // The other way around
    expect(getSizeForDrag({ ...full, width: 1160, dx: 20 })).toEqual({ width: 1220 });
  });

  test('changes the height by the distance over the scale', () => {
    expect(getSizeForDrag({ ...start, edge: 'bottom' })).toEqual({ height: 640 });
  });

  test('changes both at the corner, within the limits', () => {
    expect(getSizeForDrag({ ...start, edge: 'corner' })).toEqual({ width: 440, height: 640 });
    expect(getSizeForDrag({ ...start, edge: 'corner', dx: -999, dy: 9999 })).toEqual({
      width: MIN_SIZE,
      height: MAX_SIZE,
    });
  });
});

describe('getSizeForKey', () => {
  const base = { shiftKey: false, rtl: false, width: 400, height: 600 };

  test.each([
    ['side', 'ArrowRight', {}, { width: 410 }],
    ['side', 'ArrowLeft', {}, { width: 390 }],
    ['side', 'ArrowLeft', { rtl: true }, { width: 410 }],
    ['side', 'ArrowRight', { rtl: true, shiftKey: true }, { width: 350 }],
    ['side', 'Home', {}, { width: MIN_SIZE }],
    ['side', 'End', {}, { width: MAX_SIZE }],
    ['bottom', 'ArrowDown', {}, { height: 610 }],
    ['bottom', 'ArrowUp', { shiftKey: true }, { height: 550 }],
    ['side', 'ArrowUp', {}, undefined],
    ['bottom', 'ArrowLeft', {}, undefined],
    ['bottom', 'Tab', {}, undefined],
  ])('%s handle, %s %o', (edge, key, args, expected) => {
    expect(getSizeForKey({ ...base, ...args, edge: /** @type {any} */ (edge), key })).toEqual(
      expected,
    );
  });
});
