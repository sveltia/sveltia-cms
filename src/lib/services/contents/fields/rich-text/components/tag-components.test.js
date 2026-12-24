import { findSyntaxTokens } from '@sveltia/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { customEditorSyntaxRegistry } from '$lib/services/api/registries';
import { shortcodeSyntax } from '$lib/test/shortcode-syntax';

import {
  findTagMatches,
  getTagOptions,
  isTagComponent,
  reportUnavailableTagComponent,
  resolveTagComponent,
} from './tag-components.js';

vi.mock('@sveltia/ui', async (importOriginal) => {
  const module = /** @type {Record<string, any>} */ (await importOriginal());

  return { ...module, findSyntaxTokens: vi.fn(module.findSyntaxTokens) };
});

/** @type {any} */
const CARD = {
  id: 'card',
  jsx: { name: 'Card' },
  fields: [{ name: 'title' }, { name: 'children', widget: 'richtext' }],
};

/** @type {any} */
const BADGE = {
  id: 'badge',
  jsx: { name: 'Badge', inline: true },
  fields: [{ name: 'color' }, { name: 'children' }],
};

/** @type {any} */
const TWEET = { id: 'tweet', jsx: { name: 'Tweet' }, fields: [{ name: 'id' }] };

describe('isTagComponent()', () => {
  it('checks the option', () => {
    expect(isTagComponent(TWEET)).toBe(true);
    expect(isTagComponent({})).toBe(false);
    expect(isTagComponent({ jsx: undefined })).toBe(false);
    expect(isTagComponent({ tag: { syntax: 'a', name: 'b' } })).toBe(true);
    expect(isTagComponent(undefined)).toBe(false);
  });
});

describe('findTagMatches()', () => {
  afterEach(() => {
    customEditorSyntaxRegistry.clear();
    vi.restoreAllMocks();
  });

  it('leaves a tag as code if a function of the syntax throws an error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    customEditorSyntaxRegistry.set('broken', {
      ...shortcodeSyntax,
      name: 'broken',
      tags: {
        .../** @type {any} */ (shortcodeSyntax).tags,
        /**
         * Fail to read an element.
         * @throws {Error} Always.
         */
        read: () => {
          throw new Error('Broken');
        },
      },
    });

    const component = resolveTagComponent(
      /** @type {any} */ ({
        id: 'video',
        tag: { syntax: 'broken', name: 'video' },
        fields: [{ name: 'id' }],
      }),
    );

    const text = '{{< video id="a" >}}';

    expect(findTagMatches(`${text}\n\n${text}`, component)).toEqual([]);
    expect(text.match(component.pattern)).toBeNull();
    expect(error).toHaveBeenCalledOnce();
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps an element as it was if it can’t be written', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    customEditorSyntaxRegistry.set('unwritable', {
      ...shortcodeSyntax,
      name: 'unwritable',
      tags: {
        .../** @type {any} */ (shortcodeSyntax).tags,
        /**
         * Fail to write a value with a quote.
         * @param {any} parts Parts.
         * @returns {string} Source.
         * @throws {Error} For such a value.
         */
        write: (parts) => {
          if (String(parts.attributes.id).includes('"')) {
            throw new Error('Broken');
          }

          return /** @type {any} */ (shortcodeSyntax).tags.write(parts);
        },
      },
    });

    const component = /** @type {any} */ (
      resolveTagComponent(
        /** @type {any} */ ({
          id: 'video',
          tag: { syntax: 'unwritable', name: 'video', variant: '<' },
          fields: [{ name: 'id' }],
        }),
      )
    );

    const source = '{{< video id="a" >}}';

    expect(component.writeWithSource({ id: 'say "a"' }, source)).toBe(source);
    expect(component.toBlock({ id: 'say "a"' })).toBe('');
    expect(component.writeWithSource({ id: 'b' }, source)).toBe('{{< video id="b" >}}');
    expect(error).toHaveBeenCalledOnce();
  });

  it('matches a block whose name is late in the first line', () => {
    customEditorSyntaxRegistry.set('shortcode', { ...shortcodeSyntax, name: 'shortcode' });

    const component = resolveTagComponent(
      /** @type {any} */ ({
        id: 'video',
        tag: { syntax: 'shortcode', name: 'video', variant: '<' },
        fields: [{ name: 'id' }],
      }),
    );

    const text = `{{<${' '.repeat(40)}video id="a" >}}`;

    expect(text.match(component.pattern)?.[0]).toBe(text);
    expect(`${text}\n\nb`.match(component.pattern)?.[0]).toBe(text);
  });

  /**
   * Find the instances.
   * @param {string} text Text.
   * @param {any} component Component.
   * @returns {[number, string][]} Index and source of each.
   */
  const find = (text, component) =>
    findTagMatches(text, resolveTagComponent(component)).map(({ index, 0: source }) => [
      index,
      source,
    ]);

  it('finds the outermost elements, which can contain themselves', () => {
    const inner = '<Card title="b">\n\n<Card />\n\n</Card>';
    const outer = `<Card>\n\n${inner}\n\n</Card>`;

    expect(find(`a\n\n${outer}\n\n<Cards />\n\n<Card />`, CARD)).toEqual([
      [3, outer],
      [outer.length + 16, '<Card />'],
    ]);
    // The outer one can’t be edited
    expect(find(`<Card {...a}>\n\n${inner}\n\n</Card>`, CARD)).toEqual([[15, inner]]);
  });

  it('only finds a block on lines of its own, and an inline element within a line', () => {
    expect(find('a <Tweet id="1" />\n<Tweet id="2" /> b\n  <Tweet id="3" />', TWEET)).toEqual([]);
    expect(find('a <Badge>b</Badge> <Badge>c\nd</Badge>', BADGE)).toEqual([
      [2, '<Badge>b</Badge>'],
    ]);
  });

  it('leaves code and unclosed elements alone', () => {
    expect(find('`<Tweet id="1" />`\n\n```\n<Tweet id="2" />\n```', TWEET)).toEqual([]);
    expect(find('<Card>\n\n<Card />', CARD)).toEqual([[8, '<Card />']]);
    expect(find('</Card>\n<Card />', CARD)).toEqual([[8, '<Card />']]);
    expect(find('a', CARD)).toEqual([]);
  });
});

describe('resolveTagComponent()', () => {
  it('adds a pattern that matches a block at the start of the text', () => {
    const { pattern, fromBlock, toBlock, jsx } = /** @type {any} */ (resolveTagComponent(CARD));
    const match = /** @type {RegExpMatchArray} */ ('<Card title="a" />\n\n<Card />'.match(pattern));

    expect(pattern.multiline).toBe(true);
    expect(match[0]).toBe('<Card title="a" />');
    expect(fromBlock(match)).toEqual({ title: 'a' });
    expect(toBlock({ title: 'b' })).toBe('<Card title="b" />');
    expect(jsx).toBe(CARD.jsx);
    expect('a\n<Card />'.match(pattern)).toBeNull();
    expect('<Card {...a} />\n<Card />'.match(pattern)).toBeNull();
  });

  it('finds the end of a long element, and not in another paragraph', () => {
    const { pattern } = resolveTagComponent(CARD);
    const code = `\`\`\`\n\n${'</Card>\n\n'.repeat(300)}\`\`\``;
    const source = `<Card>\n\n${code}\n\n{\`\n\n</Card>\n\n\`}\n\n</Card>`;

    expect(`${source}\n\n${'a\n\n'.repeat(3000)}`.match(pattern)?.[0]).toBe(source);
    expect(`<Card>\n\n${'a\n\n'.repeat(3000)}`.match(pattern)).toBeNull();
    expect('<Cards />'.match(pattern)).toBeNull();
    expect('<Card'.match(pattern)).toBeNull();
    expect('<Card title={'.match(pattern)).toBeNull();
  });

  it('only reads the document up to the end of the element', () => {
    const { pattern } = resolveTagComponent(CARD);
    const source = '<Card>\n\ntext\n\n</Card>';

    vi.mocked(findSyntaxTokens).mockClear();
    // The editor matches every element with the rest of the document, which can be long
    expect(`${source}\n\n`.repeat(1000).match(pattern)?.[0]).toBe(source);
    vi.mocked(findSyntaxTokens).mock.calls.forEach(([text]) => {
      expect(text.length).toBeLessThan(1100);
    });
  });

  it('adds a pattern that finds an inline element', () => {
    const { pattern } = resolveTagComponent(BADGE);

    expect(pattern.multiline).toBe(false);
    expect('a <Badge>b</Badge>'.match(pattern)?.index).toBe(2);
    expect(pattern.exec('a')).toBeNull();
  });
});

describe('getTagOptions()', () => {
  it('gets the `tag` option, or the `jsx` one as the same with the MDX syntax', () => {
    const tag = { syntax: 'a', name: 'b', inline: true, variant: '%' };

    expect(getTagOptions(/** @type {any} */ ({ tag }))).toBe(tag);
    expect(getTagOptions(CARD)).toEqual({ syntax: 'mdx', name: 'Card', inline: undefined });
    expect(getTagOptions(BADGE)).toEqual({ syntax: 'mdx', name: 'Badge', inline: true });
  });
});

describe('with a syntax other than MDX', () => {
  /** @type {any} */
  const NOTE = {
    id: 'note',
    tag: { syntax: 'shortcode', name: 'note', variant: '%', positional: ['title'] },
    fields: [
      { name: 'title' },
      { name: 'type' },
      { name: 'open', widget: 'boolean' },
      { name: 'children', widget: 'richtext' },
    ],
  };

  /** @type {any} */
  const FIGURE = {
    id: 'figure',
    tag: { syntax: 'shortcode', name: 'figure', positional: ['src', 'alt'] },
    fields: [{ name: 'alt' }, { name: 'src' }],
  };

  const { pattern, fromBlock, toBlock, writeWithSource } = /** @type {any} */ (
    resolveTagComponent(NOTE)
  );

  /**
   * Match the pattern of the component.
   * @param {string} text Text.
   * @returns {RegExpMatchArray | null} Match.
   */
  const match = (text) => text.match(pattern);

  beforeEach(() => {
    customEditorSyntaxRegistry.set('shortcode', /** @type {any} */ (shortcodeSyntax));
  });

  afterEach(() => {
    customEditorSyntaxRegistry.delete('shortcode');
  });

  it('matches a component, and writes it back as it was when untouched', () => {
    [
      '{{% note "Title" type="info" open %}}\ntext\n{{% /note %}}',
      '{{< note >}}\n\n{{< /note >}}'.replace('\n\n', ''),
      '{{% note type="warning" %}}\ntext\n{{% /note %}}',
    ].forEach((source) => {
      const props = fromBlock(match(source));

      expect(match(source)?.[0]).toBe(source);

      expect(writeWithSource(props, source)).toBe(source);
    });
  });

  it('reads a parameter without a name, and writes the variant it was read with', () => {
    const source = '{{% note "Title" type="info" open %}}\ntext\n{{% /note %}}';
    const props = fromBlock(match(source));

    expect(props).toEqual({ title: 'Title', type: 'info', open: true, children: 'text' });

    const read = '{{< note >}}{{< /note >}}';

    expect(writeWithSource({ ...props, title: 'Other' }, read)).toBe(
      '{{< note "Other" type="info" open >}}\ntext\n{{< /note >}}',
    );
  });

  it('writes the variant of the component for a new tag, and parameters by position', () => {
    expect(toBlock({ title: 'A', children: 'b' })).toBe('{{% note "A" %}}\nb\n{{% /note %}}');
    expect(toBlock({ title: 'A' })).toBe('{{% note "A" %}}{{% /note %}}');

    const { toBlock: writeFigure } = /** @type {any} */ (resolveTagComponent(FIGURE));

    expect(writeFigure({ alt: 'b', src: 'a' })).toBe('{{< figure "a" "b" >}}');
  });

  it('keeps the opening tag as written when only the content changes', () => {
    const original = '{{% note "Title"   type="info" %}}\ntext\n{{% /note %}}';
    const props = fromBlock(match(original));

    expect(writeWithSource({ ...props, children: 'new' }, original)).toBe(
      '{{% note "Title"   type="info" %}}\nnew\n{{% /note %}}',
    );
    expect(writeWithSource({ ...props, title: 'Other' }, original)).toBe(
      '{{% note "Other" type="info" %}}\ntext\n{{% /note %}}',
    );
  });

  it('ignores a source that isn’t an instance of the component as a whole', () => {
    // As a node could be given by a paste
    ['{{% note %}}{{% /note %}}\n\nmore', 'text', '{{% other %}}'].forEach((source) => {
      expect(writeWithSource({ title: 'A' }, source)).toBe('{{% note "A" %}}{{% /note %}}');
    });
  });

  it('writes nothing once the syntax is gone', () => {
    customEditorSyntaxRegistry.delete('shortcode');

    expect(toBlock({ title: 'A' })).toBe('');
    expect(writeWithSource({ title: 'A' }, '{{< note >}}{{< /note >}}')).toBe('');
  });

  it('keeps each parameter in its position when an earlier one is empty', () => {
    const { toBlock: write } = /** @type {any} */ (
      resolveTagComponent({
        ...FIGURE,
        id: 'positions',
        tag: { syntax: 'shortcode', name: 'x', positional: ['s', 'b', 'n', 'l', 'o', 'last'] },
        fields: [
          { name: 's' },
          { name: 'b', widget: 'boolean' },
          { name: 'n', widget: 'number' },
          { name: 'l', widget: 'list' },
          { name: 'o', widget: 'object' },
          { name: 'last' },
          { name: 'after' },
        ],
      })
    );

    expect(write({ last: 'z' })).toBe('{{< x "" false 0 [] {} "z" >}}');
    expect(write({ b: true })).toBe('{{< x "" true >}}');
    expect(write({})).toBe('{{< x >}}');
  });

  it('writes a filler each field can read back', () => {
    const { toBlock: write } = /** @type {any} */ (
      resolveTagComponent({
        ...FIGURE,
        id: 'fillers',
        tag: { syntax: 'shortcode', name: 'x', positional: ['n', 's', 'last'] },
        fields: [
          { name: 'n', widget: 'number', value_type: 'int/string' },
          { name: 's', widget: 'seo' },
          { name: 'last' },
        ],
      })
    );

    expect(write({ last: 'z' })).toBe('{{< x "" {} "z" >}}');
  });

  it('only matches a tag with a variant if the component has one', () => {
    const { pattern: figurePattern } = /** @type {any} */ (resolveTagComponent(FIGURE));

    expect('{{< figure "a" >}}'.match(figurePattern)).toBeNull();
    expect('{{< note >}}{{< /note >}}'.match(figurePattern)).toBeNull();
  });

  it('finds an element within the element of the same name', () => {
    const inner = '{{% note "b" %}}\nc\n{{% /note %}}';
    const outer = `{{% note "a" %}}\n\n${inner}\n\n{{% /note %}}`;

    expect(findTagMatches(`x\n\n${outer}`, resolveTagComponent(NOTE)).map(({ 0: m }) => m)).toEqual(
      [outer],
    );
    expect(match(outer)?.[0]).toBe(outer);
    expect(fromBlock(match(outer)).children).toBe(inner);
  });

  it('is not found without the syntax, or with one that has no tags', () => {
    customEditorSyntaxRegistry.set('shortcode', { ...shortcodeSyntax, tags: undefined });
    expect(match('{{% note %}}{{% /note %}}')).toBeNull();
    expect(findTagMatches('{{% note %}}{{% /note %}}', resolveTagComponent(NOTE))).toEqual([]);
    customEditorSyntaxRegistry.delete('shortcode');
    expect(match('{{% note %}}{{% /note %}}')).toBeNull();
    expect(resolveTagComponent(NOTE).toBlock({})).toBe('');
  });
});

describe('warnings', () => {
  /** @type {any} */
  const NOTE = { id: 'x-note', tag: { syntax: 'shortcode', name: 'note' }, fields: [] };

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    customEditorSyntaxRegistry.delete('shortcode');
  });

  it('reports a component without its syntax once, when it’s left out', () => {
    const resolved = resolveTagComponent(NOTE);

    // eslint-disable-next-line no-console
    expect(console.warn).not.toHaveBeenCalled();
    reportUnavailableTagComponent(resolved);
    reportUnavailableTagComponent(resolved);
    // eslint-disable-next-line no-console
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('doesn’t report one whose syntax is registered, or one that isn’t a tag', () => {
    customEditorSyntaxRegistry.set('shortcode', shortcodeSyntax);
    reportUnavailableTagComponent(resolveTagComponent({ ...NOTE, id: 'x-other' }));
    reportUnavailableTagComponent(/** @type {any} */ ({ id: 'image' }));
    // eslint-disable-next-line no-console
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('reports once a tag with a variant read by a component without one', () => {
    customEditorSyntaxRegistry.set('shortcode', shortcodeSyntax);

    const resolved = resolveTagComponent(NOTE);

    expect(findTagMatches('{{< note >}}\ntext\n{{< /note >}}', resolved)).toEqual([]);
    // eslint-disable-next-line no-console
    expect(console.warn).toHaveBeenCalledOnce();
  });
});
