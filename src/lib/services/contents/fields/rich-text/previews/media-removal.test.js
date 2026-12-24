// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';

import { removeRichTextMedia } from '$lib/services/contents/fields/rich-text/previews/media-removal';

/**
 * Remove the media in the `old` folder.
 * @param {string} value Value.
 * @param {'markdown' | 'html'} [format] Format.
 * @returns {string} New value.
 */
const remove = (value, format = 'markdown') =>
  removeRichTextMedia({
    value,
    format,
    /**
     * Check whether a URL is in the `old` folder.
     * @param {{ path: string }} source URL.
     * @returns {boolean} Result.
     */
    isRemovable: ({ path }) => path.startsWith('old/'),
  });

describe('removeRichTextMedia()', () => {
  test.each([
    ['A\n\n![a](old/a.png)\n\nB', 'A\n\nB'],
    ['A ![a](old/a.png#x) B', 'A  B'],
    ['A [![a](old/a.png)](/x_(1)) B', 'A  B'],
    // Several images, spaces and raw HTML in a link
    ['A [ ![a](old/a.png) ![b](old/b.png) ](/x) B', 'A  B'],
    ['A [<img src="old/a.png">](/x) B', 'A  B'],
    ['A\n\n[\n![a](old/a.png)\n![b](old/b.png)\n](/x)\n\nB', 'A\n\nB'],
    // Something else is left in the link
    ['[![a](old/a.png) Text](/x)', '[ Text](/x)'],
    ['[![a](old/a.png) ![b](/b.png)](/x)', '[ ![b](/b.png)](/x)'],
    // Not a link
    ['[![a](old/a.png)] x', '[] x'],
    ['\\[![a](old/a.png)](/x)', '\\[](/x)'],
  ])('removes media from Markdown: %s', (value, expected) => {
    expect(remove(value)).toBe(expected);
  });

  test.each(['![a]() []() ![b](/b.png)', '[ ](/x) <img src="/a.png">'])(
    'keeps the rest as written: %s',
    (value) => {
      expect(remove(value)).toBe(value);
    },
  );

  test('removes media from HTML', () => {
    expect(remove('<p>A</p><p><a href="/x"><img src="old/a.png"></a></p>', 'html')).toBe(
      '<p>A</p>',
    );
    expect(remove("<p><img src='/a.png'></p>", 'html')).toBe("<p><img src='/a.png'></p>");
  });
});
