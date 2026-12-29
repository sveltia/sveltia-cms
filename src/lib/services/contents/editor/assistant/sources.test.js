import { describe, expect, test } from 'vitest';

import { getSources } from './sources';

/**
 * Create a search result.
 * @param {string} url URL.
 * @returns {any} Result.
 */
const result = (url) => ({ url, title: `Title of ${url}`, description: 'Description' });

describe('getSources()', () => {
  const results = [
    result('https://a.com/'),
    result('https://b.com/page'),
    result('https://b.com/page2'),
    result('https://a.com/'),
  ];

  test('keeps only the cited pages, without their descriptions', () => {
    expect(getSources(results, 'See [B](https://b.com/page).')).toEqual([
      { url: 'https://b.com/page', title: 'Title of https://b.com/page' },
    ]);
    expect(getSources(results, 'https://a.com is good').map(({ url }) => url)).toEqual([
      'https://a.com/',
    ]);
    expect(getSources(results, 'At https://b.com/page2.').map(({ url }) => url)).toEqual([
      'https://b.com/page2',
    ]);
  });

  test('keeps all the pages, once each, if none is cited', () => {
    expect(
      getSources(results, 'See https://b.com/page.html or https://b.com/page/x').map(
        ({ url }) => url,
      ),
    ).toEqual(['https://a.com/', 'https://b.com/page', 'https://b.com/page2']);
    expect(getSources([], 'Answer')).toEqual([]);
  });
});
