import { describe, expect, test } from 'vitest';

import { findMatches, matchBlockAtStart, selectOutermostMatches } from './matches';

/** @type {any} */
const TAG = { id: 'x-a', pattern: /\{a (\w+)\}/ };

describe('findMatches()', () => {
  test('finds every instance, even with a non-global or sticky pattern', () => {
    expect([...findMatches('{a b} {a c}', { ...TAG, pattern: /\{a (\w+)\}/y })]).toHaveLength(2);
  });

  test('only matches a pattern-based inline component where its trigger is found', () => {
    const def = { ...TAG, pattern: /\w+/, inlinePattern: { trigger: '@' } };

    expect([...findMatches('a @b', def)].map(([match]) => match)).toEqual([]);
    expect([...findMatches('a @b', { ...def, pattern: /@\w+/ })].map(([m]) => m)).toEqual(['@b']);
  });
});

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

describe('matchBlockAtStart()', () => {
  const def = /** @type {any} */ ({ id: 'x-a', pattern: /<a>([^]*?)<\/a>\n*/ });

  test('matches an instance at the start, more than once, with only whitespace after it', () => {
    ['<a>1\n2</a>  \nb', '<a>1\n2</a>', '<a>1\n2</a>\n\nb'].forEach((text) => {
      expect(matchBlockAtStart(text, def)?.match?.[1]).toBe('1\n2');
    });
  });

  test('doesn’t match an instance with text before or after it', () => {
    expect(matchBlockAtStart('b <a>1</a>', def)).toBeUndefined();
    expect(matchBlockAtStart('<a>1</a> b', def)).toBeUndefined();
  });
});
