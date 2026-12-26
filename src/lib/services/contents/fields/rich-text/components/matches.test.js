import { describe, expect, test } from 'vitest';

import { createDelimitedPattern } from './delimiters';
import { findMatches, matchBlockAtStart } from './matches';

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

describe('a component with `delimiters`', () => {
  const delimiters = { open: '<a>', close: '</a>' };
  const pattern = /^<a>([^]*?)<\/a>$/m;
  const source = '<a><a>1</a></a>';

  const def = /** @type {any} */ ({
    id: 'x-a',
    pattern: createDelimitedPattern(pattern, delimiters),
    delimiters,
  });

  test('finds the instances with the delimiters', () => {
    expect([...findMatches(`${source}\n${source}`, def)].map(([m]) => m)).toEqual([source, source]);
  });

  test('matches a block instance at the start', () => {
    expect(matchBlockAtStart(`${source}\n\nb`, def)?.match?.[1]).toBe('<a>1</a>');
    expect(matchBlockAtStart(`${source} b`, def)).toBeUndefined();
    expect(matchBlockAtStart(`b ${source}`, def)).toBeUndefined();
  });

  test('matches a block instance whose delimiter depends on what follows it', () => {
    const lookahead = { open: '<a>', close: /<\/a>(?=\n)/ };

    const { matchString, match } =
      matchBlockAtStart(
        '<a>1</a>\nb',
        /** @type {any} */ ({
          id: 'x-a',
          pattern: createDelimitedPattern(pattern, lookahead),
          delimiters: lookahead,
        }),
      ) ?? {};

    expect(matchString).toBe('<a>1</a>');
    expect(match?.[1]).toBe('1');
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
