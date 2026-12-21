import { describe, expect, test } from 'vitest';

import { getSourceFile, setSourceFile } from './source-file';

describe('getSourceFile()', () => {
  test('finds the original of a file changed several times', () => {
    const [original, edited, converted] = ['a.jpg', 'a.jpg', 'a.webp'].map((n) => new File([], n));

    setSourceFile(edited, original);
    setSourceFile(converted, edited);
    expect(getSourceFile(converted)).toBe(original);
    expect(getSourceFile(original)).toBe(original);
  });

  test('ignores a file made from itself', () => {
    const file = new File([], 'a.jpg');

    setSourceFile(file, file);
    expect(getSourceFile(file)).toBe(file);
  });
});
