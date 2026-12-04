import { describe, expect, test } from 'vitest';

import {
  getFocalPointAt,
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
