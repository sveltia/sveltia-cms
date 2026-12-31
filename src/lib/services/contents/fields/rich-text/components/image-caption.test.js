// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';

import { restoreImageCaption, sanitizeImageCaption } from './image-caption';

describe('sanitizeImageCaption()', () => {
  it.each(['A & B', 'Photo by <a href="https://example.com/?a=1&b=2">Jane</a><br/>', 'a > b'])(
    'should keep %j as written',
    (caption) => {
      expect(sanitizeImageCaption(caption)).toBe(caption);
    },
  );

  it.each([
    ['<b onclick="x">C</b>', '<b>C</b>'],
    ['C<body onload="x">', 'C'],
    ['C<!-- x -->', 'C'],
    ['a < b', 'a &lt; b'],
  ])('should sanitize %j', (caption, expected) => {
    expect(sanitizeImageCaption(caption)).toBe(expected);
  });

  it.each([
    ['Cap {alert(1)}', 'Cap &#123;alert(1)&#125;'],
    ['{{ x }}', '&#123;&#123; x &#125;&#125;'],
    ['[x](javascript:1)', '[x]&#40;javascript:1)'],
    ['`<b>x</b>`', '&#96;<b>x</b>&#96;'],
    ['<a href="/{a}">b</a>', '<a href="/&#123;a&#125;">b</a>'],
    ['&lt;img&gt; {', '&lt;img&gt; &#123;'],
  ])('should write %j so it can’t be read as Markdown or MDX', (caption, expected) => {
    expect(sanitizeImageCaption(caption)).toBe(expected);
    expect(sanitizeImageCaption(expected)).toBe(expected);
    expect(restoreImageCaption(expected)).toBe(caption);
  });

  it('should drop an attribute holding what could be read as a tag', () => {
    expect(sanitizeImageCaption('<a title="<b onclick=x>" href="/">c</a>')).toBe(
      '<a href="/">c</a>',
    );
  });

  it('should drop a value that isn’t a string', () => {
    expect(sanitizeImageCaption(['<img src=x onerror=y>'])).toBe('');
    expect(sanitizeImageCaption(undefined)).toBe('');
  });
});

describe('captions a parser reads differently', () => {
  // The parser drops `<body>` and `<html>` tags and makes an element of `</br>`, so the number of
  // tags can stay the same
  it.each([
    '<body onload="alert(1)">x</br>',
    '<html onclick="alert(1)">x</br>',
    '<body onpageshow="alert(1)"><table><tr><td>x</td></tr></table>',
    '<body onload="alert(1)"/><table><tr><td>x</td></tr></table>',
    'x</figcaption></figure><div>',
  ])('should sanitize %j', (caption) => {
    expect(sanitizeImageCaption(caption)).not.toMatch(/\son|<\/fig/i);
  });

  it.each(['a<br />b & c', 'a<br/>b', '<b>a</b><hr />', 'a &amp; b<br>'])(
    'should keep %j as written',
    (caption) => {
      expect(sanitizeImageCaption(caption)).toBe(caption);
    },
  );
});
