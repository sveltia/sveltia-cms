import { describe, expect, it } from 'vitest';

import { convertImageToMdx } from './image.js';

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

  it('escapes what comes after a source read as text', () => {
    // A destination with a space isn’t valid, so the title is text
    expect(convertImageToMdx('![](/a b.png "{alert(1)} <_a> \\< \\{x\\}")')).toBe(
      '![](/a b.png "\\{alert(1)\\} \\<_a> \\< \\{x\\}")',
    );
    expect(convertImageToMdx('![](/{a} <>b.png)')).toBe('![](/%7Ba%7D %3C>b.png)');
    // So is the link around such an image, which may no longer be one
    expect(convertImageToMdx('[![](/a b.png)](/{c} "{d}")')).toBe(
      '[![](/a b.png)](/%7Bc%7D "\\{d\\}")',
    );
  });

  it('escapes a link read as text', () => {
    expect(convertImageToMdx('[![](/a.png)](/{b} c)')).toBe('[![](/a.png)](/%7Bb%7D c)');
    expect(convertImageToMdx('[![](/a.png)](/b c "{d}")')).toBe('[![](/a.png)](/b c "\\{d\\}")');
  });

  it('leaves a valid destination as it is', () => {
    [
      '![](/{a}.png "{b} <c>")',
      '![](<a {b}.png> "{c}")',
      '[![](/a.png "{b}")](/{c} "{d}")',
    ].forEach((image) => {
      expect(convertImageToMdx(image)).toBe(image);
    });
  });

  it('gives the same result for its own output', () => {
    ['![{a}](/{b} c.png "{d} <e>")', '[![](/a.png)](/{b} c "{d}")'].forEach((image) => {
      const mdx = convertImageToMdx(image);

      expect(convertImageToMdx(mdx)).toBe(mdx);
    });
  });

  it('keeps a title of any style and a URL in angle brackets as they are', () => {
    [
      "[![](/a.png)](/a '{b} <c>')",
      '[![](/a.png)](/a ({b} <c>))',
      '[![](/a.png)](<https://e.com/> "T")',
      '[![](/a b.png)](<https://e.com/> "T")',
      '[![](/a.png "{b}")](/c d)',
    ].forEach((image) => {
      expect(convertImageToMdx(image)).toBe(image);
    });
  });

  it('escapes a title of any style and the braces in angle brackets read as text', () => {
    expect(convertImageToMdx("[![](/a.png)](/a b '{c}')")).toBe("[![](/a.png)](/a b '\\{c\\}')");
    expect(convertImageToMdx('[![](/a.png)](/a b ({c}))')).toBe('[![](/a.png)](/a b (\\{c\\}))');
    expect(convertImageToMdx('[![](/a b.png)](<{c}>)')).toBe('[![](/a b.png)](<%7Bc%7D>)');
  });

  it('escapes a quoted destination read as text', () => {
    expect(convertImageToMdx("![]( '{a b}')")).toBe("![]( '%7Ba b%7D')");
  });
});
