import { describe, expect, test } from 'vitest';

import { hashString } from './hash';

describe('hashString()', () => {
  test('hashes a string to a stable hex string', () => {
    expect(hashString('')).toBe('811c9dc5');
    expect(hashString('a')).toBe(hashString('a'));
    expect(hashString('a')).not.toBe(hashString('b'));
  });

  test('tells characters sharing a high surrogate apart', () => {
    expect(hashString('😀')).not.toBe(hashString('😁'));
    expect(hashString('$𝑥$')).not.toBe(hashString('$𝑦$'));
  });
});
