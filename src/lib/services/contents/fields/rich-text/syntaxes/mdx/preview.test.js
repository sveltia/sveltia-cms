import { describe, expect, it } from 'vitest';

import { convertMdxToMarkdown } from './preview.js';

describe('convertMdxToMarkdown()', () => {
  it.each([
    ['statements', 'import a from "a"\n\nexport const b = 1\n\nc', '\n\n\n\nc'],
    ['comments', 'a{/* b */} <!-- c -->d', 'a d'],
    ['a heading ID', '## A {#b}', '## A '],
  ])('removes %s', (_label, value, expected) => {
    expect(convertMdxToMarkdown(value)).toBe(expected);
  });

  it('shows a string with escapes on a single line, and a negative number', () => {
    expect(convertMdxToMarkdown(String.raw`a {"it\'s\n\n# b"} {-1}`)).toBe(
      'a it&#39;s &#35; b &#45;1',
    );
  });

  it('keeps Markdown as is', () => {
    const value = '# a\n\n    b\n\n`{c}`';

    expect(convertMdxToMarkdown(value)).toBe(value);
  });

  it('shows an expression as code, or as text if it’s a literal', () => {
    expect(convertMdxToMarkdown('{a *\n  b}')).toBe('<code>&#123;a &#42; b&#125;</code>');
    expect(convertMdxToMarkdown("{\"<a>\"}{' '}{`b`}{1.5}{''}")).toBe('&#60;a&#62; b1&#46;5');
  });

  it('shows the content of a component, or its name without any', () => {
    expect(convertMdxToMarkdown('<A b={c}>*d*</A> <e.f/> <><G/></>')).toBe(
      '*d* <code>&#60;e&#46;f &#47;&#62;</code> <code>&#60;G &#47;&#62;</code>',
    );
  });

  it('converts the attributes of an HTML element', () => {
    expect(
      convertMdxToMarkdown(
        'a <img className="b" src={"c.png"} width={300} style={{ d: 1 }} alt="{e}" {...f} />',
      ),
    ).toBe('a <img class="b" src="c&#46;png" width="300" alt="{e}"  />');
    expect(convertMdxToMarkdown('a <video src="b" controls />')).toBe(
      'a <video src="b" controls></video>',
    );
  });

  it('leaves out the rest of a tag with an expression that can’t be read in a blockquote', () => {
    expect(convertMdxToMarkdown('> <p title="a" id={<b\n> c/>}>d</p>')).toBe(
      '> <p title="a">d</p>',
    );
  });

  it('lets the content of an HTML element on lines of its own be read as Markdown', () => {
    expect(convertMdxToMarkdown('<div>\n  **a**\n</div>')).toBe('\n<div>\n\n**a**\n\n</div>\n');
  });

  it('removes the indentation within elements, other than that in a list', () => {
    expect(convertMdxToMarkdown('<A>\n  <B>\n\n    a\n      b\n\n  </B>\n</A>\n    c')).toBe(
      '\n\n\na\n  b\n\n\n\n    c',
    );
    expect(convertMdxToMarkdown('<A>\n- a\n\n  <B>\n    b\n  </B>\n</A>')).toBe(
      '\n- a\n\n  \n    b\n  \n',
    );
    expect(convertMdxToMarkdown('<A>\n1. a\n\n\t<B>\n\tb\n\t</B>\n</A>')).toBe(
      '\n1. a\n\n\t\n\tb\n\t\n',
    );
  });

  it('removes the comments within an HTML tag', () => {
    expect(convertMdxToMarkdown('<p /* a > b */ title="c // d" // it’s {e\n  id={"f"}>g</p>')).toBe(
      '<p  title="c // d" \n  id="f">g</p>',
    );
  });

  it('removes the same indentation from all the lines of a list item', () => {
    expect(convertMdxToMarkdown('<A>\n  <B>\n    - a\n\n      b\n    - c\n  </B>\n</A>')).toBe(
      '\n\n- a\n\n  b\n- c\n\n',
    );
  });

  it('leaves an expression over lines within an element alone', () => {
    expect(convertMdxToMarkdown('<A>\n  {b(\n    c)}\n</A>')).toBe(
      '\n<code>&#123;b&#40; c&#41;&#125;</code>\n',
    );
  });

  it.each([
    ['a comment', '<{/**/}img onerror=a>', '&lt;img onerror=a>'],
    ['an HTML comment', '<<!-- -->img onerror=a>', '&lt;img onerror=a>'],
    ['comments in a row', '<{/**/}{/**/}img onerror=a>', '&lt;img onerror=a>'],
    ['a literal', '<{"img"} onerror=a>', '&lt;img onerror=a>'],
    ['a heading ID', '<{#a}img onerror=a>', '&lt;img onerror=a>'],
    ['a fragment', '<<>img onerror=a>', '&lt;img onerror=a>'],
    ['a component', '<<A>img onerror=a>', '&lt;img onerror=a>'],
    ['a comment, for a closing tag', '<{/**/}/b>', '&lt;/b>'],
    ['a comment, after an escaped sign', '\\<{/**/}img onerror=a>', '&lt;img onerror=a>'],
    ['a comment, after an escaped backslash', '\\\\<{/**/}img>', '\\\\&lt;img>'],
  ])('doesn’t make a tag by removing or replacing %s', (_label, value, markdown) => {
    expect(convertMdxToMarkdown(value)).toBe(markdown);
  });

  it('leaves the excluded ranges as is', () => {
    expect(convertMdxToMarkdown('<A>\n  <B c={d} />\n</A>{e}', [[4, 17]])).toBe(
      '\n  <B c={d} />\n<code>&#123;e&#125;</code>',
    );
  });

  it('converts what comes before any syntax that can’t be read', () => {
    expect(convertMdxToMarkdown('<A>b</A> {c')).toBe('b {c');
  });
});
