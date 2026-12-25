import { describe, expect, it } from 'vitest';

import { toPlainContent } from './plain-content';

describe('toPlainContent', () => {
  it('should unflatten the content without sharing arrays with it', () => {
    const tags = /** @type {string[]} */ ([]);
    const date = new Date();
    const content = { title: 'Hello', tags, 'a.b': 'c', date };
    const result = toPlainContent(content);

    expect(result).toEqual({ title: 'Hello', tags: [], a: { b: 'c' }, date });
    expect(result.tags).not.toBe(tags);
    expect(result.date).toBe(date);
  });

  it('should return an empty object for empty content', () => {
    expect(toPlainContent({})).toEqual({});
  });
});
