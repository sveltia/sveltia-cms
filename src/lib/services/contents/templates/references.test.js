// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';

import { removeBlobURLs, removeRichTextReferences } from './references';

const BLOB = `blob:${window.location.origin}/5a9f4c1e-4a1b-4a8e-9a39-0f6c4f3a2b11`;
/**
 * Tell whether a URL is to be removed.
 * @param {string} url URL.
 * @returns {boolean} Result.
 */
const isUnsavable = (url) => url.startsWith('blob:') || url.startsWith('own/');

/**
 * Remove references from a value.
 * @param {string} value Value.
 * @param {'markdown' | 'html'} [format] Format.
 * @returns {string} New value.
 */
const remove = (value, format = 'markdown') =>
  removeRichTextReferences({ value, format, isUnsavable });

describe('contents/templates/references', () => {
  test('removes blob URLs', () => {
    expect(removeBlobURLs(`{{< figure src="${BLOB}" >}}`)).toBe('{{< figure src="" >}}');
    expect(remove(`{{< figure src="${BLOB}" >}}`)).toBe('{{< figure src="" >}}');
  });

  test.each([
    ['A ![one](own/a.jpg) B ![two](/shared/b.jpg "T") C', 'A  B ![two](/shared/b.jpg "T") C'],
    [`![](${BLOB})`, ''],
    ['![a](<own/my image.png>)', ''],
    ['[![a](own/a.jpg)](https://example.com)', ''],
    ['[![a](own/a.jpg) Caption](https://example.com)', '[ Caption](https://example.com)'],
    ['[![a](/shared/b.jpg)](own/doc.pdf)', '![a](/shared/b.jpg)'],
    ['Get [the **report** [1]](own/doc.pdf "PDF") now', 'Get the **report** [1] now'],
    ['Wow!![a](own/a.jpg)[PDF](own/doc.pdf)', 'Wow!PDF'],
    ['[![a](own/a.jpg) ![b](own/b.jpg)](own/doc.pdf)', ''],
    ['A <img src="own/a.jpg" alt="a"> B', 'A  B'],
    ['<video src="own/a.mp4" controls></video>', '<video controls></video>'],
    ['<video><source src="own/a.mp4"></video>', '<video></video>'],
    [
      '<img src="/shared/b.jpg" srcset="own/a.jpg 2x, /shared/c.jpg 1x">',
      '<img src="/shared/b.jpg" srcset="/shared/c.jpg 1x">',
    ],
    ['A <a class="x" href="own/doc.pdf">**file**</a> B', 'A **file** B'],
  ])('removes references from Markdown: %s', (value, expected) => {
    expect(remove(value)).toBe(expected);
  });

  test.each([
    'Plain text [link](../other-post/) ![b](/shared/b.jpg) <a href="/about">a</a> <img src="x.png">',
    'An escaped \\[link](own/doc.pdf) and []() and ![]()',
    '<a name="x">anchor</a> <span title=\'<a href="own/a">\'>t</span>',
  ])('keeps the rest as written: %s', (value) => {
    expect(remove(value)).toBe(value);
  });

  test('removes references from HTML', () => {
    expect(remove('<p>A <img src="own/a.jpg"> B</p>', 'html')).toBe('<p>A  B</p>');
    expect(remove('<p><a href="/x"><img src="own/a.jpg"></a></p>', 'html')).toBe('');
    expect(remove('<p><a href="/x"><img src="own/a.jpg">Cap</a></p>', 'html')).toBe(
      '<p><a href="/x">Cap</a></p>',
    );
    expect(remove('<p><a href="own/doc.pdf"><b>file</b></a></p>', 'html')).toBe(
      '<p><b>file</b></p>',
    );
    expect(remove('<video poster="own/a.jpg" src="/b.mp4"></video>', 'html')).toBe(
      '<video src="/b.mp4"></video>',
    );
  });

  test('returns HTML as is if there’s nothing to remove', () => {
    expect(remove('<p>Text</p>', 'html')).toBe('<p>Text</p>');
    expect(remove("<p><a href='/x'><img src='/b.jpg'></a></p>", 'html')).toBe(
      "<p><a href='/x'><img src='/b.jpg'></a></p>",
    );
  });
});
