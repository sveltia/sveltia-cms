// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest';

import {
  decodeHTMLEntities,
  isInsideTag,
  parseHTMLFragment,
  parseStartTag,
  replaceAttributeValue,
  updateStartTag,
} from '$lib/services/utils/html';

describe('isInsideTag()', () => {
  test('tells a tag in another tag’s attribute value from an element', () => {
    const value = '<a title=\'<img src="a.png">\'>x</a> a < b <img src="b.png">';

    expect(isInsideTag(value, value.indexOf('<img'))).toBe(true);
    expect(isInsideTag(value, value.lastIndexOf('<img'))).toBe(false);
    expect(isInsideTag('<img src="a.png">', 0)).toBe(false);
    expect(isInsideTag('text <', 6)).toBe(false);
  });
});

describe('parseHTMLFragment()', () => {
  test('parses the HTML into the content of a template', () => {
    const template = parseHTMLFragment('<p>a</p><img src="a.png">');

    expect(template.localName).toBe('template');
    expect(template.content.childElementCount).toBe(2);
  });
});

describe('parseStartTag() and updateStartTag()', () => {
  /**
   * Change a start tag.
   * @param {string} tag Start tag.
   * @param {Record<string, string | null>} attributes New attributes, or `null` to remove one.
   * @returns {string} Start tag.
   */
  const update = (tag, attributes) => {
    const element = parseStartTag(tag);

    Object.entries(attributes).forEach(([name, value]) => {
      if (value === null) {
        element.removeAttribute(name);
      } else {
        element.setAttribute(name, value);
      }
    });

    return updateStartTag(tag, element);
  };

  test('parses the start tag of a void element', () => {
    const element = parseStartTag('<img src="a.png" alt=\'b\'>');

    expect(element.localName).toBe('img');
    expect(element.getAttribute('src')).toBe('a.png');
  });

  test('changes only the attributes in question', () => {
    expect(update('<img src="a.png" alt=\'b\'>', {})).toBe('<img src="a.png" alt=\'b\'>');
    expect(update("<video SRC = 'a.mp4' poster=b.jpg controls>", { src: 'c"&amp;' })).toBe(
      '<video SRC = "c&quot;&amp;amp;" poster=b.jpg controls>',
    );
    expect(update('<video src="a.mp4" controls>', { src: null })).toBe('<video controls>');
    expect(update('<img src alt="">', { src: 'a.png' })).toBe('<img src="a.png" alt="">');
    expect(update('<img src="a.png" src="b.png">', { src: 'c.png' })).toBe(
      '<img src="c.png" src="b.png">',
    );
  });

  test('doesn’t take text in an attribute value for an attribute', () => {
    expect(update('<img/alt="see src=b.png" src="a.png">', { src: 'c.png' })).toBe(
      '<img/alt="see src=b.png" src="c.png">',
    );
    expect(update('<img alt="b"title=" src=\'d\' "src=a.png>', { src: 'c.png' })).toBe(
      '<img alt="b"title=" src=\'d\' "src="c.png">',
    );
  });

  test('keeps the attributes apart when one is removed', () => {
    expect(update('<video src="a.mp4"controls>', { src: null })).toBe('<video controls>');
    expect(update('<video src="a.mp4"/>', { src: null })).toBe('<video/>');
  });

  test('keeps JSX as it is', () => {
    expect(
      update('<img src="a.png" className="b" style={{ width: 10 }} />', { src: 'c.png' }),
    ).toBe('<img src="c.png" className="b" style={{ width: 10 }} />');
  });
});

describe('replaceAttributeValue()', () => {
  /**
   * Replace the `href` value in a tag with `x`.
   * @param {string} tag Start tag.
   * @returns {string} Start tag.
   */
  const replace = (tag) => replaceAttributeValue(tag, 'href', () => 'x');

  test.each([
    ['<a href="a">', '<a href="x">'],
    ["<a href='a'>", "<a href='x'>"],
    ['<a href=a>', '<a href=x>'],
    ['<A  HREF = "a" >', '<A  HREF = "x" >'],
    ['<a data-href="b" href="a" href="c">', '<a data-href="b" href="x" href="c">'],
    ['<a title=\'href="b"\' href="a">', '<a title=\'href="b"\' href="x">'],
    ['<a name="a">', '<a name="a">'],
  ])('rewrites %s', (tag, expected) => {
    expect(replace(tag)).toBe(expected);
  });

  test.each([
    ['<a href="a">', '"'],
    ["<a href='a'>", "'"],
    ['<a href=a>', ''],
  ])('passes the value and the quote of %s', (tag, quote) => {
    const getNewValue = vi.fn();

    expect(replaceAttributeValue(tag, 'href', getNewValue)).toBe(tag);
    expect(getNewValue).toHaveBeenCalledExactlyOnceWith('a', quote);
  });
});

describe('decodeHTMLEntities()', () => {
  test('decodes each reference once', () => {
    expect(decodeHTMLEntities('&lt;a&gt; &quot;b&quot; &apos;c&#39; &#x41; &amp;amp;')).toBe(
      '<a> "b" \'c\' A &amp;',
    );
  });

  test('leaves an unknown or invalid reference as is', () => {
    expect(decodeHTMLEntities('&copy; &#x110000; & a')).toBe('&copy; &#x110000; & a');
  });
});
