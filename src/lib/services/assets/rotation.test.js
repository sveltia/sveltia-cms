import { describe, expect, test } from 'vitest';

import { getTrigonometry, rotatePoint } from './rotation';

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

describe('rotatePoint()', () => {
  test('rotates a point clockwise', () => {
    expect(rotatePoint({ x: 10, y: 0 }, 90)).toEqual({ x: 0, y: 10 });
    expect(rotatePoint({ x: 10, y: 5 }, 180)).toEqual({ x: -10, y: -5 });
  });
});
