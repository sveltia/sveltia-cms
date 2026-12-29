import { describe, expect, test } from 'vitest';

import { firecrawl } from './firecrawl';

describe('firecrawl', () => {
  test('matches a Firecrawl API key only', () => {
    expect(firecrawl.apiKeyPattern.test(`fc-${'a1'.repeat(16)}`)).toBe(true);
    ['', 'fc-', 'fc-short', `sk-${'a'.repeat(32)}`, ` fc-${'a'.repeat(32)}`].forEach((key) => {
      expect(firecrawl.apiKeyPattern.test(key)).toBe(false);
    });
  });
});
