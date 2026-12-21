import { describe, expect, test } from 'vitest';

import {
  getMoreComponentDef,
  MDX_MORE_TAG,
  MORE_TAG,
} from '$lib/services/contents/fields/rich-text/components/more';

const { pattern, fromBlock, toBlock, toPreview, divider, fields, id } = getMoreComponentDef();

describe('getMoreComponentDef()', () => {
  test('is a divider without fields', () => {
    expect(id).toBe('more');
    expect(divider).toBe(true);
    expect(fields).toEqual([]);
  });

  test.each([MORE_TAG, MDX_MORE_TAG, '<!-- more -->', '<!--MORE-->', '{/*more*/}'])(
    'matches %s on a line of its own',
    (tag) => {
      expect(`a\n\n${tag}\n\nb`.match(pattern)?.[0]).toBe(tag);
    },
  );

  test.each([
    'a <!--more-->',
    '<!--more--> b',
    '  <!--more-->',
    '> <!--more-->',
    '<!--more Keep reading-->',
    '<!--\nmore\n-->',
  ])('leaves %j as text', (text) => {
    expect(pattern.test(text)).toBe(false);
  });

  test('keeps the tag as written, without trailing spaces', () => {
    const match = /** @type {RegExpMatchArray} */ ('<!-- more -->  '.match(pattern));

    expect(toBlock(fromBlock?.(match) ?? {})).toBe('<!-- more -->');
  });

  test.each(['<!--more--><img src=x onerror=alert(1)>', '<!--more-->\n<script></script>', 'text'])(
    'writes nothing but a tag, not %j',
    (source) => {
      expect(toBlock({ source })).toBe(MORE_TAG);
    },
  );

  test('writes the tag for a new component', () => {
    expect(toBlock({})).toBe(MORE_TAG);
  });

  test('has a preview that shows nothing and isn’t matched again', () => {
    const preview = /** @type {string} */ (toPreview?.({}, () => undefined, undefined));

    expect(preview).toBe('<!-- -->');
    expect(pattern.test(preview)).toBe(false);
  });
});
