import { describe, expect, it } from 'vitest';

import { copyContent, toPlainContent } from './plain-content';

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

describe('copyContent', () => {
  it('should copy the arrays and plain objects, including ones without a prototype', () => {
    const date = new Date();
    const object = Object.assign(Object.create(null), { date });
    const value = { list: [object] };
    const result = copyContent(value);

    expect(result).toEqual({ list: [{ date }] });
    expect(result.list).not.toBe(value.list);
    expect(result.list[0]).not.toBe(object);
    expect(result.list[0].date).toBe(date);
    expect(copyContent(undefined)).toBeUndefined();
  });
});
