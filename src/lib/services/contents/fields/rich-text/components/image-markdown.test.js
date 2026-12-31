import { describe, expect, it } from 'vitest';

import { escapeAlt, escapeTitle, unescapeTitle } from './image-markdown';

describe('unescapeTitle', () => {
  it('should unescape the ASCII punctuation characters', () => {
    expect(unescapeTitle('T \\"q\\" \\\\ \\* \\(x\\)')).toBe('T "q" \\ * (x)');
  });

  it('should keep a backslash before any other character', () => {
    expect(unescapeTitle('C:\\Users\\me é\\é')).toBe('C:\\Users\\me é\\é');
  });

  it('should handle a title without escapes', () => {
    expect(unescapeTitle('')).toBe('');
    expect(unescapeTitle("It's a title")).toBe("It's a title");
  });
});

describe('escapeTitle', () => {
  it('should escape double quotes', () => {
    expect(escapeTitle('Hello "world"')).toBe('Hello \\"world\\"');
  });

  it('should escape a backslash before a punctuation character or at the end', () => {
    expect(escapeTitle('a\\" b\\* c\\')).toBe('a\\\\\\" b\\\\* c\\\\');
  });

  it('should keep a backslash before any other character as is', () => {
    expect(escapeTitle('C:\\Users\\me')).toBe('C:\\Users\\me');
  });

  it('should handle a title without quotes or backslashes', () => {
    expect(escapeTitle('')).toBe('');
    expect(escapeTitle("It's a title")).toBe("It's a title");
  });

  it('should be the counterpart of unescapeTitle', () => {
    ['T "q"', 'a\\"b', 'end\\', 'C:\\Users', '\\\\"', '"""'].forEach((title) => {
      expect(unescapeTitle(escapeTitle(title))).toBe(title);
    });
  });
});

describe('escapeAlt', () => {
  it('should escape brackets', () => {
    expect(escapeAlt('smile :] [1')).toBe('smile :\\] \\[1');
  });

  it('should escape a backslash before a punctuation character or at the end', () => {
    expect(escapeAlt('a\\] b\\* c\\')).toBe('a\\\\\\] b\\\\* c\\\\');
  });

  it('should keep other characters as is', () => {
    expect(escapeAlt('')).toBe('');
    expect(escapeAlt('C:\\Users "it\'s"')).toBe('C:\\Users "it\'s"');
  });

  it('should be the counterpart of unescapeTitle', () => {
    ['a]', '[b', 'end\\', 'C:\\Users', '\\]', '\\\\[', '![x](y)'].forEach((alt) => {
      expect(unescapeTitle(escapeAlt(alt))).toBe(alt);
    });
  });
});
