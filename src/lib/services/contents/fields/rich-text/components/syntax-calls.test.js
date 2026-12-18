import { afterEach, describe, expect, it, vi } from 'vitest';

import { guardEscape, readTag, reportSyntaxError } from './syntax-calls.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('reportSyntaxError()', () => {
  it('reports once for each syntax and member', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const syntax = { name: 'a' };

    reportSyntaxError(syntax, 'tags', 1);
    reportSyntaxError(syntax, 'tags', 2);
    reportSyntaxError(syntax, 'onInsertComponent', 3);
    reportSyntaxError({ name: 'b' }, 'tags', 4);

    expect(error.mock.calls).toEqual([
      ['The “a” editor syntax has thrown an error in `tags`', 1],
      ['The “a” editor syntax has thrown an error in `onInsertComponent`', 3],
      ['The “b” editor syntax has thrown an error in `tags`', 4],
    ]);
  });
});

describe('guardEscape()', () => {
  it('keeps the text as it is if the function throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const escape = guardEscape({ name: 'e' }, (text, node) => {
      if (text === 'bad') {
        throw new Error('Broken');
      }

      return `${text}${node}`;
    });

    expect(escape('good', '!')).toBe('good!');
    expect(escape('bad', '!')).toBe('bad');
    expect(error).toHaveBeenCalledOnce();
  });
});

describe('readTag()', () => {
  it('gives nothing for a syntax without tags or a function that throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tag = { name: 'a' };

    const read = vi.fn((source) => {
      if (source === 'bad') {
        throw new Error('Broken');
      }

      return tag;
    });

    const syntax = /** @type {any} */ ({ name: 'c', tags: { read } });

    expect(readTag('good', syntax)).toBe(tag);
    expect(readTag('bad', syntax)).toBeUndefined();
    expect(readTag('good', /** @type {any} */ ({ name: 'd' }))).toBeUndefined();
    expect(error).toHaveBeenCalledOnce();
  });
});
