import { describe, expect, it } from 'vitest';

import { convertImageToMdx } from './image-mdx.js';

describe('convertImageToMdx()', () => {
  it('escapes the alt text of a Markdown image', () => {
    expect(convertImageToMdx('![a {b} <3 < \\[c\\] \\{](/{d}.png "{e}")')).toBe(
      '![a \\{b\\} \\<3 < \\[c\\] \\{](/{d}.png "{e}")',
    );
    expect(convertImageToMdx('[![{a}](/b.png)](/c)')).toBe('[![\\{a\\}](/b.png)](/c)');
    expect(convertImageToMdx('![](/a.png)')).toBe('![](/a.png)');
    expect(convertImageToMdx('')).toBe('');
  });

  it('closes an HTML image', () => {
    expect(
      convertImageToMdx(
        '<figure><img src="/a.png" alt="{b} > c"><figcaption>d</figcaption></figure>',
      ),
    ).toBe('<figure><img src="/a.png" alt="{b} > c" /><figcaption>d</figcaption></figure>');
    expect(convertImageToMdx('<img src="/a.png" width="1" />')).toBe(
      '<img src="/a.png" width="1" />',
    );
  });
});
