import { describe, expect, test } from 'vitest';

import { selectOutermostMatches } from './overlaps';

describe('selectOutermostMatches()', () => {
  test('keeps the first, longest and earliest of overlapping matches', () => {
    const candidates = [
      { index: 4, end: 6, order: 0 },
      { index: 0, end: 3, order: 1 },
      { index: 0, end: 5, order: 2 },
      { index: 0, end: 5, order: 1 },
      { index: 5, end: 6, order: 0 },
    ];

    expect(selectOutermostMatches(candidates)).toEqual([candidates[3], candidates[4]]);
  });
});
