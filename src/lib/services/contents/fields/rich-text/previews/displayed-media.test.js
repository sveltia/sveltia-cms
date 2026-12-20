// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest';

import { getDisplayedMediaURLs } from '$lib/services/contents/fields/rich-text/previews/displayed-media';

/**
 * Get the displayed media URLs as an array.
 * @param {string} value Field value.
 * @param {'markdown' | 'html'} [format] Value format.
 * @returns {string[]} URLs.
 */
const getURLs = (value, format = 'markdown') => [...getDisplayedMediaURLs(value, format)];

describe('getDisplayedMediaURLs', () => {
  test('finds nothing in a body without media', () => {
    expect(getURLs('Hello')).toEqual([]);
  });

  test('finds Markdown images and raw HTML', () => {
    expect(
      getURLs(
        [
          'Hi ![a](/a.png) and **![b](/b.png)**',
          '- item\n\n  ![c](/c.png)',
          '| x |\n|---|\n| ![d](/d.png) |',
          '[![e](/e.png)](https://example.com)',
          '<div>\n\n![f](/f.png)\n\n</div>',
          '<video src="/g.mp4" poster="/h.png"></video>',
        ].join('\n\n'),
      ),
    ).toEqual(['/a.png', '/b.png', '/c.png', '/d.png', '/e.png', '/f.png', '/g.mp4', '/h.png']);
  });

  test('finds an image with an unencoded space, which Marked takes for text', () => {
    expect(getURLs('![a](my photo.png)')).toEqual(['my photo.png']);
  });

  test.each([
    ['a comment', '<!-- ![](/a.png) -->'],
    ['a comment within a paragraph', 'Hi <!-- ![](/a.png) --> there'],
    ['a comment with blank lines', '<!--\n\n![](/a.png)\n\n-->'],
    ['a comment started after a tag', '<div><!--\n\n![](/a.png)\n\n--></div>'],
    ['an unclosed comment', '<!--\n\n![](/a.png)'],
    ['a tag in a comment', '<!-- <img src="/a.png"> -->'],
    ['a link reference definition', '[//]: # "![](/a.png)"'],
    ['a link title', '[x](/y "![](/a.png)")'],
    ['the alternative text of another image', '![![](/a.png)](/b.png)'],
    ['a fenced code block', '```\n![](/a.png)\n```'],
    ['an MDX comment', '{/* ![](/a.png) */}'],
    ['an MDX comment without spaces', '{/*![](/a.png)*/}'],
    ['an escaped image', String.raw`Hi \![](/a.png)`],
    ['code showing an MDX comment', '`{/* ![](/a.png) */}`'],
    ['an MDX comment with blank lines', '{/*\n\n![](/a.png)\n\n*/}'],
    ['a code block in a list', '- a\n\n  ```\n  ![](/a.png)\n  ```'],
    ['a code span', 'Use `![](/a.png)`'],
    ['a code span in a table', '| x |\n|---|\n| `![](/a.png)` |'],
  ])('leaves out an image in %s', (_label, value) => {
    expect(getURLs(value)).toEqual([]);
    // It counts once it’s displayed elsewhere
    expect(getURLs(`![](/a.png)\n\n${value}`)).toEqual(['/a.png']);
  });

  test('doesn’t take an unclosed `<!--` in text or code for a comment', () => {
    expect(getURLs('Type <!-- to start a comment\n\n![](/a.png)')).toEqual(['/a.png']);
    expect(getURLs('Type `<!--` to start a comment\n\n![](/a.png)')).toEqual(['/a.png']);
  });

  test('reads a body with Windows line breaks', () => {
    expect(getURLs('```\r\n{/* ![](/a.png) */}\r\n```\r\n\r\n![](/a.png)')).toEqual(['/a.png']);
    expect(getURLs('<!--\r\n![](/a.png)\r\n-->')).toEqual([]);
  });

  test('finds an image on an indented line, which can be within a JSX element', () => {
    expect(getURLs('<Card>\n\n    ![](/a.png)\n\n</Card>')).toEqual(['/a.png']);
  });

  test('doesn’t take an unclosed `{/*` for a comment', () => {
    expect(getURLs('{/* one */} and {/* two ![](/a.png)')).toEqual(['/a.png']);
  });

  test('reads an HTML body as HTML', () => {
    expect(getURLs('<!-- <img src="/a.png"> --><img src="/b.png">', 'html')).toEqual(['/b.png']);
  });
});
