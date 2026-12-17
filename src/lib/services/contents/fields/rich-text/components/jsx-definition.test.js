import { describe, expect, it } from 'vitest';

import { limitInlineContent, validateJsxDefinition } from './jsx-definition.js';

/**
 * Create a definition.
 * @param {any} jsx `jsx` option.
 * @param {any[]} [fields] Fields.
 * @param {Record<string, any>} [options] Other options.
 * @returns {any} Definition.
 */
const create = (jsx, fields = [], options = {}) => ({ id: 'a', jsx, fields, ...options });

describe('validateJsxDefinition()', () => {
  it('accepts a valid definition', () => {
    expect(() =>
      validateJsxDefinition(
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
  ])('rejects an invalid option: %s', (message, definition) => {
    expect(() => validateJsxDefinition(definition)).toThrow(message);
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
  });
});
