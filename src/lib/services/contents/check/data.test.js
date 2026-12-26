import { describe, expect, test } from 'vitest';

import { copyContent } from './data';

describe('copyContent()', () => {
  test('copies the content, with dates as strings', () => {
    const date = new Date('2026-01-02T03:04:05Z');
    const data = { a: date, b: [{ c: date }], d: new Date('nope'), e: null, f: 1n, g: undefined };
    const copy = copyContent(data);

    expect(copy).toEqual({
      a: '2026-01-02T03:04:05.000Z',
      b: [{ c: '2026-01-02T03:04:05.000Z' }],
      d: 'Invalid Date',
      e: null,
      f: 1n,
    });
    expect(copy.b).not.toBe(data.b);
    expect(data.a).toBe(date);
  });

  test('rejects circular content', () => {
    /** @type {Record<string, any>} */
    const data = {};

    data.self = data;

    expect(() => copyContent(data)).toThrow(TypeError);
  });
});
