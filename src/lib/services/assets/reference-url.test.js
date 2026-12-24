// @ts-nocheck
import { describe, expect, test, vi } from 'vitest';

import { getComparableAssetURL, matchAssetURL } from '$lib/services/assets/reference-url';
import { cmsConfig } from '$lib/services/config';
import { parseMediaSource } from '$lib/services/contents/fields/rich-text/previews/media-sources';

vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: undefined },
}));

describe('getComparableAssetURL()', () => {
  test('drops the site’s base URL, as a stored value does', () => {
    cmsConfig.current = { _baseURL: 'https://example.com' };
    expect(getComparableAssetURL('https://example.com/uploads/a.jpg')).toBe('/uploads/a.jpg');
    // A blob URL is left alone, even when it’s on the same origin
    expect(getComparableAssetURL('blob:https://example.com/abc')).toBe(
      'blob:https://example.com/abc',
    );
  });

  test('leaves the URL alone without a base URL', () => {
    cmsConfig.current = undefined;
    expect(getComparableAssetURL('/uploads/a.jpg')).toBe('/uploads/a.jpg');
  });
});

describe('matchAssetURL()', () => {
  /**
   * Check whether a URL is one of the given ones.
   * @param {string[]} urls URLs.
   * @returns {(url: string) => boolean} Function.
   */
  const isAnyOf = (urls) => (url) => urls.includes(url);

  test('matches a value as is, decoded, and without its fragment', () => {
    expect(matchAssetURL('/a b.jpg', isAnyOf(['/a b.jpg']))).toEqual({
      url: '/a b.jpg',
      fragment: '',
      decoded: false,
    });
    expect(matchAssetURL('/a%20b.jpg', isAnyOf(['/a b.jpg']))).toEqual({
      url: '/a b.jpg',
      fragment: '',
      decoded: true,
    });
    expect(matchAssetURL('/caf%C3%A9.jpg', isAnyOf(['/café.jpg']))?.url).toBe('/café.jpg');
    expect(matchAssetURL('/a.jpg#x', isAnyOf(['/a.jpg']))).toEqual({
      url: '/a.jpg',
      fragment: '#x',
      decoded: false,
    });
    expect(matchAssetURL('/a%20b.jpg#x', isAnyOf(['/a b.jpg']))).toEqual({
      url: '/a b.jpg',
      fragment: '#x',
      decoded: true,
    });
    // The whole value comes first, as a file name can contain `#`
    expect(matchAssetURL('/a#1.jpg', isAnyOf(['/a', '/a#1.jpg']))?.url).toBe('/a#1.jpg');
    // A `%` that isn’t an escape sequence is left as is
    expect(matchAssetURL('/50%.jpg', isAnyOf(['/50%.jpg']))?.url).toBe('/50%.jpg');
  });

  test('accepts a parsed media URL', () => {
    expect(
      matchAssetURL(parseMediaSource('<a b.jpg#x>', 'markdown'), isAnyOf(['a b.jpg'])),
    ).toEqual({ url: 'a b.jpg', fragment: '#x', decoded: false });
  });

  test('returns nothing for a value that matches no URL', () => {
    expect(matchAssetURL('/b.jpg', isAnyOf(['/a.jpg']))).toBeUndefined();
    expect(matchAssetURL('/50%.jpg', isAnyOf(['/a.jpg']))).toBeUndefined();
    expect(matchAssetURL('/b.jpg#x', isAnyOf(['/a.jpg']))).toBeUndefined();
    // A fragment alone points at no file
    expect(matchAssetURL('#x', isAnyOf(['']))).toBeUndefined();
  });
});
