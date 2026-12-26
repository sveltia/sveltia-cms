import { describe, expect, test } from 'vitest';

import { breaksInlineSyntax, joinsAdjacentText } from './surroundings';

describe('breaksInlineSyntax()', () => {
  /**
   * Check the replacement of the text between `«` and `»`.
   * @param {string} value Value with the marks.
   * @param {string} core New text.
   * @returns {boolean} Result.
   */
  const check = (value, core) => {
    const index = value.indexOf('«');
    const end = value.indexOf('»') - 1;

    return breaksInlineSyntax(value.replace(/[«»]/g, ''), { index, end }, core);
  };

  test('finds formatting that can’t be closed or opened any more', () => {
    expect(check('**«@a»**さん', '@{a}')).toBe(true);
    expect(check('* b *c «@a»*d', '@{a}')).toBe(true);
    expect(check('~~«@a»~~2', '@{a}')).toBe(true);
    expect(check('==«@a»==b', '@{a}')).toBe(true);
    expect(check('は**«a» b**', '{a}')).toBe(true);
    // The other way around, literal markers would become formatting
    expect(check('**«{a}»**b', 'a')).toBe(true);
  });

  test('allows new text that doesn’t change the formatting', () => {
    expect(check('**«@a»** b', '@{a}')).toBe(false);
    expect(check('**«@a»**, b', '@{a}')).toBe(false);
    expect(check('**«@a»**b', '#a')).toBe(false);
    expect(check('**«@{a}»**b', '#{a}')).toBe(false);
    // The marker belongs to the text next to it
    expect(check('«@a»**b**', '@{a}')).toBe(false);
    expect(check('**b**«a»', '{a}')).toBe(false);
    // Nothing closes it
    expect(check('2**«a»', '{a}')).toBe(false);
    // Another paragraph has the opening marker
    expect(check('**b\n\n«@a»**c', '@{a}')).toBe(false);
    expect(check('* «@a»*c', '@{a}')).toBe(false);
  });

  test('finds a link added to the text of a link', () => {
    const link = '[@a](/a)';

    expect(check('[b «@a» [c]](/d)', link)).toBe(true);
    expect(check('[«@a»][d]', link)).toBe(true);
    expect(check('[b\n«@a»](/d)', '<a href="/a">a</a>')).toBe(true);
    expect(check('[«@a»](/d)', '<https://a.com>')).toBe(true);
    expect(check('<a href="/d">b</a> <A href="/d">«@a»</A>', link)).toBe(true);
  });

  test('allows a link anywhere else', () => {
    const link = '[@a](/a)';

    expect(check('«@a»', link)).toBe(false);
    expect(check('[b](/c) «@a» [d](/e)', link)).toBe(false);
    expect(check('[b «@a»] (c)', link)).toBe(false);
    expect(check('«@a» b](/c)', link)).toBe(false);
    expect(check('![b «@a»](/c)', link)).toBe(false);
    expect(check('<a href="/b">c</a> «@a»', link)).toBe(false);
    // An image can be in a link, and one that’s a link already stays as it was
    expect(check('[«@a»](/b)', '![a](/a.png)')).toBe(false);
    expect(check('[«[a](/a)»](/b)', link)).toBe(false);
  });
});

describe('joinsAdjacentText()', () => {
  /**
   * Check the first of the instances, which are between `«` and `»`.
   * @param {string} value Value with the marks.
   * @param {boolean} [hasHTMLBlocks] Whether there are HTML blocks.
   * @returns {boolean} Result.
   */
  const check = (value, hasHTMLBlocks = true) => {
    let offset = 0;

    const instances = [...value.matchAll(/«([^»]*)»/g)].map(({ 1: { length }, index }) => {
      const start = index - offset;

      offset += 2;

      return /** @type {any} */ ({ index: start, end: start + length });
    });

    return joinsAdjacentText(value.replace(/[«»]/g, ''), instances, 0, { hasHTMLBlocks });
  };

  test('finds Markdown that becomes raw HTML', () => {
    expect(check('«<figure>a</figure>»\n**b**')).toBe(true);
    expect(check('«<figure>a</figure>»\n- b')).toBe(true);
    expect(check('a\n«<iframe></iframe>» **b**')).toBe(true);
    expect(check('«<div>\n\na\n\n</div>»\nb')).toBe(true);
    expect(check('- «<iframe></iframe>» b')).toBe(true);
    expect(check('- «<iframe></iframe>»\n  b')).toBe(true);
    expect(check('> «<iframe></iframe>»\n> b')).toBe(true);
    expect(check('«<my-tag>»\nb')).toBe(true);
    expect(check('```\na\n\nb\n```\n«<figure>a</figure>»\n**b**')).toBe(true);
    // The text is already raw before the component
    expect(check('<p>\na\n«[b]»\nc\n</p>')).toBe(true);
    expect(check('<p>\n\na\n«[b]»\nc\n</p>')).toBe(false);
    // The other components are fine, but not the text after them
    expect(check('«<figure>a</figure>»\n«<p>b</p>» «c»\nd')).toBe(true);
  });

  test('allows text that isn’t in an HTML block', () => {
    expect(check('«<figure>a</figure>»')).toBe(false);
    expect(check('«<figure>a</figure>»\n')).toBe(false);
    expect(check('«<figure>a</figure>»\n\n**b**')).toBe(false);
    expect(check('> «<figure>a</figure>»\n>\n> b')).toBe(false);
    expect(check('«<figure>a</figure>»\n«<p>b</p>»')).toBe(false);
    expect(check('a «<iframe></iframe>» **b**')).toBe(false);
    expect(check('- «<iframe></iframe>»\n- b')).toBe(false);
    expect(check('> «<iframe></iframe>»\n\nb')).toBe(false);
    expect(check('a\n«<my-tag>»\nb')).toBe(false);
    expect(check('«<b>a</b>» b')).toBe(false);
    expect(check('«a»\nb')).toBe(false);
    expect(check('«<figure>a</figure>»\n**b**', false)).toBe(false);
  });

  test('finds a line that joins a quoted block, list or table', () => {
    expect(check('«> a»\nb')).toBe(true);
    expect(check('«> a\n> b»  \n> c')).toBe(true);
    expect(check('«- [ ] a»\nb')).toBe(true);
    expect(check('«| a |\n| - |\n| b |»\nc')).toBe(true);
  });

  test('reads a long table quickly', () => {
    const table = `| a | b |\n| - | - |${'\n| c | d |'.repeat(100)}`;
    const start = performance.now();

    expect(check(`«${table}»\nb`)).toBe(true);
    expect(check(`«:::\n${table}\n:::»\nb`)).toBe(false);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('allows a line that starts another block', () => {
    expect(check('«> a»')).toBe(false);
    expect(check('«> a»\n\nb')).toBe(false);
    expect(check('«> a»\n# b')).toBe(false);
    expect(check('«> a»\n<div>')).toBe(false);
    expect(check('«- [ ] a»\n- [ ] b')).toBe(false);
    expect(check('«| a |\n| - |»\n> b')).toBe(false);
    expect(check('«| a | b»\nc')).toBe(false);
    expect(check('b «> a»\nc')).toBe(false);
  });

  test('finds a line that becomes a heading', () => {
    expect(check('a\n«---»')).toBe(true);
    expect(check('a\n«b\n===»')).toBe(true);
    expect(check('a\n\n«---»')).toBe(false);
    expect(check('# a\n«---»')).toBe(false);
    expect(check('a\n«***»')).toBe(false);
    expect(check('a\n«b\n\nc\n---»')).toBe(false);
    expect(check('a\n«b»')).toBe(false);
  });
});
