import { describe, expect, it } from 'vitest';

import { fromJsxElement, readContent, restoreSource, toJsxElement } from './jsx-element.js';

/**
 * Component with a field of each kind.
 * @type {any}
 */
const CARD = {
  id: 'card',
  jsx: { name: 'Card' },
  fields: [
    { name: 'title' },
    { name: 'size', widget: 'number' },
    { name: 'price', widget: 'number', value_type: 'float/string' },
    { name: 'open', widget: 'boolean' },
    { name: 'shown', widget: 'boolean', default: true },
    { name: 'tags', widget: 'list' },
    { name: 'link', widget: 'object', fields: [] },
    { name: 'kinds', widget: 'select', multiple: true, options: ['a', 'b'] },
    { name: 'level', widget: 'select', options: [1, 2] },
    { name: 'snippet', widget: 'code' },
    { name: 'photo', widget: 'image' },
    { name: 'source', widget: 'code', output_code_only: true },
    { name: 'total', widget: 'compute', value_type: 'int' },
    { name: 'extra', widget: 'hidden' },
    { name: 'data', widget: 'keyvalue' },
    { name: 'meta', widget: 'seo' },
    {
      name: 'photos',
      widget: 'list',
      // An Image field with the `fields` option, once the configuration is parsed
      fields: [
        {
          name: 'image',
          widget: 'object',
          _imageFields: true,
          fields: [{ name: 'src', _imageProperty: 'src' }],
        },
      ],
    },
    { name: 'children', widget: 'richtext' },
  ],
};

/** @type {any} */
const BADGE = {
  id: 'badge',
  jsx: { name: 'Badge', inline: true },
  fields: [{ name: 'color' }, { name: 'children' }],
};

/** @type {any} */
const TWEET = { id: 'tweet', jsx: { name: 'Tweet' }, fields: [{ name: 'id' }] };

describe('fromJsxElement() and toJsxElement()', () => {
  it.each([
    ['<Card />', {}],
    ['<Card title="a" />', { title: 'a' }],
    ['<Card title="&quot;a&quot; &amp;amp; b & c" />', { title: '"a" &amp; b & c' }],
    ['<Card title={"a\\nb"} />', { title: 'a\nb' }],
    ['<Card size={5} price="1.5" level={2} />', { size: 5, price: '1.5', level: 2 }],
    ['<Card open shown={false} />', { open: true, shown: false }],
    ['<Card tags={["a", 1]} kinds={["b"]} />', { tags: ['a', 1], kinds: ['b'] }],
    ['<Card link={{ href: "/a" }} />', { link: { href: '/a' } }],
    ['<Card snippet={{ code: "a" }} photo="b" />', { snippet: { code: 'a' }, photo: 'b' }],
    ['<Card source="a" total={5} extra={[1]} />', { source: 'a', total: 5, extra: [1] }],
    ['<Card level="a" />', { level: 'a' }],
    ['<Card data={{ a: "b" }} meta={{ c: "d" }} />', { data: { a: 'b' }, meta: { c: 'd' } }],
    ['<Card level />', { level: true }],
    ['<Card photos={[{ image: { src: "a" } }]} />', { photos: [{ image: { src: 'a' } }] }],
    ['<Card>\n\na {b}\n\n- c\n\n</Card>', { children: 'a {b}\n\n- c' }],
  ])('reads and writes %s', (source, props) => {
    expect(fromJsxElement(source, CARD)).toEqual(props);
    expect(toJsxElement(props, CARD)).toBe(source);
  });

  it.each([
    ["<Card title='a' />", { title: 'a' }, '<Card title="a" />'],
    [
      '<Card\n  title = {`a`}\n  open={true}\n/>',
      { title: 'a', open: true },
      '<Card title="a" open />',
    ],
    [
      '<Card\n  title="a"\n>\n  b\n\n    c\n</Card>',
      { title: 'a', children: 'b\n\n  c' },
      '<Card title="a">\n\nb\n\n  c\n\n</Card>',
    ],
    ['<Card></Card>', {}, '<Card />'],
    ['<Card>\n  {a}\n  b\n</Card>', { children: '{a}\nb' }, '<Card>\n\n{a}\nb\n\n</Card>'],
    [
      '<Card>\n  {[\n    "a",\n  ]}\n</Card>',
      { children: '{[\n  "a",\n]}' },
      '<Card>\n\n{[\n  "a",\n]}\n\n</Card>',
    ],
    ['<Card>\n{`a\n  b`}\n</Card>', { children: '{`a\n  b`}' }, '<Card>\n\n{`a\n  b`}\n\n</Card>'],
    ['<Card>\n\n</Card>', {}, '<Card />'],
    ['<Card size={5} title="a" />', { size: 5, title: 'a' }, '<Card title="a" size={5} />'],
  ])('writes %j in its own style', (source, props, output) => {
    expect(fromJsxElement(source, CARD)).toEqual(props);
    expect(toJsxElement(props, CARD)).toBe(output);
  });

  it.each([
    '<Card {...a} />',
    '<Card title={a} />',
    '<Card title={a.b()} />',
    '<Card /* a */ title="b" />',
    '<Card other="a" />',
    '<Card children="a" />',
    '<Card title="a" title="b" />',
    '<Card title="&copy;" />',
    '<Card title />',
    '<Card title={5} />',
    '<Card title="" />',
    '<Card title=<b/> />',
    '<Card size="5" />',
    '<Card price={5} />',
    '<Card open="true" />',
    '<Card open={false} />',
    '<Card tags="a" />',
    '<Card tags={[]} />',
    '<Card kinds="a" />',
    '<Card link="a" />',
    '<Card link={{}} />',
    '<Card level={[1]} />',
    '<Card photo={5} />',
    '<Card photo={{ src: "a" }} />',
    '<Card photos={[{ image: "a" }]} />',
    '<Card snippet="a" />',
    '<Card source={{ code: "a" }} />',
    '<Card>\n  {`a\n    b`}\n</Card>',
    '<Card>\n  <B c="a\n    b" />\n</Card>',
    '<Card>a</Card>',
    '<Card>\na</Card>',
  ])('leaves %j alone, which would be changed otherwise', (source) => {
    expect(fromJsxElement(source, CARD)).toBeUndefined();
  });

  it('only reads content if there is a field for it', () => {
    expect(fromJsxElement('<Tweet id="1">\na\n</Tweet>', TWEET)).toBeUndefined();
    expect(toJsxElement({ id: '1', children: 'a' }, TWEET)).toBe('<Tweet id="1" />');
  });

  it('escapes the content of a plain text field', () => {
    const source = '<Badge color="red">a \\{b\\} \\<c \\\\ *d*</Badge>';
    const props = { color: 'red', children: 'a {b} <c \\ *d*' };

    expect(fromJsxElement(source, BADGE)).toEqual(props);
    expect(toJsxElement(props, BADGE)).toBe(source);
    expect(toJsxElement({ children: 'a\n b' }, BADGE)).toBe('<Badge>a b</Badge>');
  });
});

describe('readContent()', () => {
  it.each([
    ['\n\na\n\n', 'a'],
    ['\n  a\n    b\n', 'a\n  b'],
    ['\n> ```js\n> a\n> ```\nb\n', '> ```js\n> a\n> ```\nb'],
    ['\n> > ~~~\n> > a\n> > ~~~~\n\n> b\n', '> > ~~~\n> > a\n> > ~~~~\n\n> b'],
    ['\n````md\n> ```js\na\n````\n', '````md\n> ```js\na\n````'],
    ['\n> {a\n> + b}\n', '> {a\n> + b}'],
    ['\n# a <B c="d" />\n', '# a <B c="d" />'],
    ['\n| {a \\| b} |\n', '| {a \\| b} |'],
    ['\n{a | b}\n', '{a | b}'],
    // The editor gives the content as written, with the markers of quotes and the escapes of
    // tables, so it can be restored even where the syntax depends on them
    ['\n## a <B\n  c="d"\n/>\n', '## a <B\n  c="d"\n/>'],
    ['\n| {a \\| b} |\n| --- |\n', '| {a \\| b} |\n| --- |'],
    ['\n> ```js\na\n```\n', '> ```js\na\n```'],
  ])('reads %j', (content, children) => {
    expect(readContent(content)).toBe(children);
  });

  it.each(['\n{a\n', '\n> {a\n+ b}\n', '\n  {`a\n    b`}\n'])('rejects %j', (content) => {
    expect(readContent(content)).toBeUndefined();
  });
});

describe('closing tag', () => {
  const component = { jsx: { name: 'A.B$' }, fields: [{ name: 'children' }] };

  it('reads one with nothing but the name', () => {
    expect(fromJsxElement('<A.B$>\n\nx\n\n</A.B$ >', component)).toEqual({ children: 'x' });
  });

  it('leaves an element with anything else in it as code', () => {
    expect(fromJsxElement('<A.B$>\n\nx\n\n</A.B$ /* y */>', component)).toBeUndefined();
    expect(fromJsxElement('<A.B$>\n\nx\n\n</A.B$ y="z">', component)).toBeUndefined();
  });
});

describe('restoreSource', () => {
  const source = "<A b={1} a='x'>\n  Text\n</A>";
  const rewritten = '<A a="x" b={1}>\n\nText\n\n</A>';

  it('returns the source if the values haven’t changed', () => {
    expect(restoreSource({ output: rewritten, source, rewritten })).toBe(source);
  });

  it('keeps the opening tag if only the content has changed', () => {
    const output = '<A a="x" b={1}>\n\nNew\n\n</A>';

    expect(restoreSource({ output, source, rewritten })).toBe("<A b={1} a='x'>\n\nNew\n\n</A>");
  });

  it('writes the element anew if the attributes have changed', () => {
    const output = '<A a="y" b={1}>\n\nText\n\n</A>';

    expect(restoreSource({ output, source, rewritten })).toBe(output);
  });

  it('keeps the attributes when content is added to an empty element, or removed', () => {
    expect(
      restoreSource({
        output: '<A a="x" b={1}>y</A>',
        source: "<A b={1} a='x' />",
        rewritten: '<A a="x" b={1} />',
      }),
    ).toBe("<A b={1} a='x'>y</A>");
    expect(
      restoreSource({
        output: '<A a="x" />',
        source: "<A a='x'>y</A>",
        rewritten: '<A a="x">y</A>',
      }),
    ).toBe("<A a='x' />");
  });

  it('writes the element anew if the source has no tag', () => {
    expect(restoreSource({ output: '<A>x</A>', source: 'text', rewritten: '<A />' })).toBe(
      '<A>x</A>',
    );
  });
});
