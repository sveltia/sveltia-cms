import { describe, expect, it } from 'vitest';

import { readContent } from './jsx-content.js';

describe('readContent()', () => {
  it.each([
    ['\n\na\n\n', 'a'],
    ['\n  a\n    b\n', 'a\n  b'],
    ['\n> ```js\n> a\n> ```\nb\n', '> ```js\n> a\n> ```\nb'],
    ['\n> > ~~~\n> > a\n> > ~~~~\n\n> b\n', '> > ~~~\n> > a\n> > ~~~~\n\n> b'],
    ['\n````md\n> ```js\na\n````\n', '````md\n> ```js\na\n````'],
    ['\n> {a\n> + b}\n', '> {a\n> + b}'],
    ['\n# a <B c="d" />\n', '# a <B c="d" />'],
    ['\n| {a \\| b} |\n', '| {a \\| b} |'],
    ['\n{a | b}\n', '{a | b}'],
  ])('reads %j', (content, children) => {
    expect(readContent(content)).toBe(children);
  });

  it.each([
    '\n> ```js\na\n```\n',
    '\n> - ```js\na\n```\n',
    '\n> > ```\n> a\n> ```\n',
    '\n> {a\n+ b}\n',
    '\n## a <B\n  c="d"\n/>\n',
    '\n| {a | b} |\n',
    '\n  {`a\n    b`}\n',
  ])('rejects %j', (content) => {
    expect(readContent(content)).toBeUndefined();
  });
});
