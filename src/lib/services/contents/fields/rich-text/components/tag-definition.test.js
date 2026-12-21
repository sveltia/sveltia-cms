import { describe, expect, it } from 'vitest';

import { limitInlineContent, validateTagDefinition } from './tag-definition.js';

/**
 * Create a definition.
 * @param {any} jsx `jsx` option.
 * @param {any[]} [fields] Fields.
 * @param {Record<string, any>} [options] Other options.
 * @returns {any} Definition.
 */
const create = (jsx, fields = [], options = {}) => ({ id: 'a', jsx, fields, ...options });

describe('validateTagDefinition()', () => {
  it('accepts a valid definition', () => {
    expect(() =>
      validateTagDefinition(
        create({ name: 'A.B', import: "import { A } from 'a'", inline: true }, [
          { name: 'data-c' },
          { name: 'children', widget: 'text' },
        ]),
      ),
    ).not.toThrow();
  });

  it.each([
    ['jsx', create('A')],
    ['jsx.name', create({ name: 'A B' })],
    ['jsx.import', create({ name: 'A', import: 'A' })],
    ['jsx.inline', create({ name: 'A', inline: 'yes' })],
    ['can’t be used with', create({ name: 'A' }, [], { pattern: /a/ })],
    ['attribute name', create({ name: 'A' }, [{ name: 'b c' }])],
    ['children', create({ name: 'A' }, [{ name: 'children', widget: 'number' }])],
    ['`definition.tag`', { ...create({ name: 'A' }), tag: { syntax: 'a', name: 'b' } }],
    ['tag', { id: 'a', fields: [], tag: 'a' }],
    ['tag.syntax', { id: 'a', fields: [], tag: { name: 'a' } }],
    ['tag.name', { id: 'a', fields: [], tag: { syntax: 'a', name: 'a b' } }],
    ['tag.inline', { id: 'a', fields: [], tag: { syntax: 'a', name: 'a', inline: 1 } }],
    ['tag.variant', { id: 'a', fields: [], tag: { syntax: 'a', name: 'a', variant: '' } }],
    [
      '`definition.tag` can’t',
      { id: 'a', fields: [], tag: { syntax: 'a', name: 'a' }, toBlock: 1 },
    ],
    ['tag.positional', { id: 'a', fields: [], tag: { syntax: 'a', name: 'a', positional: 'b' } }],
    [
      'tag.positional',
      { id: 'a', fields: [{ name: 'b' }], tag: { syntax: 'a', name: 'a', positional: ['b', 'b'] } },
    ],
    [
      'must list names',
      { id: 'a', fields: [], tag: { syntax: 'a', name: 'a', positional: ['b'] } },
    ],
    [
      'must list names',
      {
        id: 'a',
        fields: [{ name: 'children' }],
        tag: { syntax: 'a', name: 'a', positional: ['children'] },
      },
    ],
    ['tag.name', { id: 'a', fields: [], tag: { syntax: 'mdx', name: 'a"b' } }],
    [
      'tag.positional',
      { id: 'a', fields: [{ name: 'b' }], tag: { syntax: 'mdx', name: 'a', positional: ['b'] } },
    ],
    ['attribute name', { id: 'a', fields: [{ name: 'a"b' }], tag: { syntax: 'mdx', name: 'a' } }],
  ])('rejects an invalid option: %s', (message, definition) => {
    expect(() => validateTagDefinition(definition)).toThrow(message);
  });
});

describe('validateTagDefinition() with the `tag` option', () => {
  it('accepts a definition, with any name for a positional field', () => {
    expect(() =>
      validateTagDefinition({
        id: 'a',
        tag: {
          syntax: 'hugo',
          name: 'note',
          inline: false,
          variant: '%',
          positional: ['a b'],
        },
        fields: [{ name: 'a b' }, { name: 'c' }, { name: 'children', widget: 'text' }],
      }),
    ).not.toThrow();
  });
});

describe('limitInlineContent()', () => {
  it('only limits the rich text content of an inline JSX component', () => {
    /**
     * Limit the content, and get the option of its field.
     * @param {any} jsx `jsx` option.
     * @param {string} widget Field type.
     * @returns {boolean | undefined} Option.
     */
    const getMultiline = (jsx, widget) => {
      const definition = create(jsx, [{ name: 'children', widget }]);

      limitInlineContent(definition);

      return definition.fields[0].multiline;
    };

    expect(getMultiline({ name: 'A', inline: true }, 'richtext')).toBe(false);
    expect(getMultiline({ name: 'A', inline: true }, 'text')).toBeUndefined();
    expect(getMultiline({ name: 'A' }, 'richtext')).toBeUndefined();
    expect(getMultiline(undefined, 'richtext')).toBeUndefined();

    const definition = {
      id: 'a',
      tag: { syntax: 'a', name: 'a', inline: true },
      fields: [{ name: 'children', widget: 'richtext' }],
    };

    limitInlineContent(/** @type {any} */ (definition));
    expect(/** @type {any} */ (definition.fields[0]).multiline).toBe(false);
  });
});
