/* eslint-disable jsdoc/require-jsdoc, max-classes-per-file */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customEditorSyntaxRegistry } from '$lib/services/api/registries';
import { collectionCacheMap } from '$lib/services/contents/collection';

const { registerEditorSyntax } = await import('$lib/services/api/methods/register-editor-syntax');

/**
 * Get a valid syntax of tags like `{% name %}`, with the given options added.
 * @param {Record<string, any>} [options] Options.
 * @returns {any} Syntax.
 */
const getSyntax = (options = {}) => ({
  startCharacters: '{',
  readToken: () => null,
  ...options,
});

describe('CMS.registerEditorSyntax()', () => {
  beforeEach(() => {
    customEditorSyntaxRegistry.clear();
  });

  test('registers a syntax under its name', () => {
    const syntax = getSyntax({ label: 'Liquid', escapeCharacters: '{', hasHtml: false });

    registerEditorSyntax('shortcode', syntax);

    expect(customEditorSyntaxRegistry.get('shortcode')).toEqual({
      ...syntax,
      readToken: expect.any(Function),
      name: 'shortcode',
    });
  });

  test('keeps an error of `escape` from reaching the editor', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    registerEditorSyntax(
      'shortcode',
      getSyntax({
        escape: () => {
          throw new Error('Broken');
        },
      }),
    );

    expect(customEditorSyntaxRegistry.get('shortcode')?.escape?.('a {')).toBe('a {');
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  test('uses the registered name over the one of the syntax', () => {
    registerEditorSyntax('shortcode', getSyntax({ name: 'other' }));

    expect(customEditorSyntaxRegistry.get('shortcode')?.name).toBe('shortcode');
    expect(customEditorSyntaxRegistry.has('other')).toBe(false);
  });

  test('replaces a syntax registered again', () => {
    registerEditorSyntax('shortcode', getSyntax());
    registerEditorSyntax('shortcode', getSyntax({ startCharacters: '<' }));

    expect(customEditorSyntaxRegistry.size).toBe(1);
    expect(customEditorSyntaxRegistry.get('shortcode')?.startCharacters).toBe('<');
  });

  test('accepts every optional function, boolean and the tags', () => {
    const fn = () => '';

    expect(() =>
      registerEditorSyntax(
        'shortcode',
        getSyntax({
          label: 'Liquid',
          escapeCharacters: '{',
          escape: fn,
          hasHtml: true,
          formatTag: fn,
          onInsertComponent: fn,
          allowSplitTags: true,
          readsLinkDestinations: true,
          extensions: ['svx', 'md'],
          tags: { read: () => undefined, write: fn, escapeContent: fn, unescapeContent: fn },
        }),
      ),
    ).not.toThrow();
  });

  test('throws TypeError if name is not a non-empty string', () => {
    // @ts-ignore
    expect(() => registerEditorSyntax(123, getSyntax())).toThrow(TypeError);
    // @ts-ignore
    expect(() => registerEditorSyntax(null, getSyntax())).toThrow(
      'The `name` option for `CMS.registerEditorSyntax()` must be a non-empty string',
    );
    expect(() => registerEditorSyntax('  ', getSyntax())).toThrow(TypeError);
  });

  test.each(['markdown', 'mdx', 'html', 'hugo', 'mdsvex', 'liquid'])(
    'throws if the name is `%s`, which is reserved',
    (name) => {
      expect(() => registerEditorSyntax(name, getSyntax())).toThrow(
        `The editor syntax name "${name}" is reserved for a built-in format or syntax.`,
      );
      expect(customEditorSyntaxRegistry.has(name)).toBe(false);
    },
  );

  test('throws TypeError if the syntax is not an object', () => {
    // @ts-ignore
    expect(() => registerEditorSyntax('shortcode')).toThrow(
      'The `syntax` option for `CMS.registerEditorSyntax()` must be an object',
    );
    // @ts-ignore
    expect(() => registerEditorSyntax('shortcode', 'x')).toThrow(TypeError);
    // @ts-ignore
    expect(() => registerEditorSyntax('shortcode', [])).toThrow(TypeError);
  });

  test.each([
    ['label', 1, 'a non-empty string'],
    ['startCharacters', undefined, 'a non-empty string'],
    ['startCharacters', '', 'a non-empty string'],
    ['readToken', undefined, 'a function'],
    ['readToken', 'x', 'a function'],
    ['escapeCharacters', 1, 'a string'],
    ['escape', 1, 'a function'],
    ['formatTag', 'x', 'a function'],
    ['onInsertComponent', 'x', 'a function'],
    ['hasHtml', 'yes', 'a boolean'],
    ['allowSplitTags', 1, 'a boolean'],
    ['readsLinkDestinations', 'yes', 'a boolean'],
    ['extensions', 'svx', 'an array of file extensions without a dot'],
    ['extensions', ['svx', ''], 'an array of file extensions without a dot'],
    ['extensions', ['.svx'], 'an array of file extensions without a dot'],
    ['extensions', ['json'], 'an array of file extensions without a dot'],
    ['extensions', ['yaml'], 'an array of file extensions without a dot'],
    ['extensions', [1], 'an array of file extensions without a dot'],
    ['tags', 'x', 'an object'],
  ])('throws TypeError for an invalid `%s`: %s', (key, value, expected) => {
    expect(() => registerEditorSyntax('shortcode', getSyntax({ [key]: value }))).toThrow(
      `The \`syntax.${key}\` option for \`CMS.registerEditorSyntax()\` must be ${expected}`,
    );
  });

  test.each(
    /** @type {[string, Record<string, any>][]} */ ([
      ['read', { write: () => '' }],
      ['write', { read: () => undefined }],
      ['read', { read: 'x', write: () => '' }],
      ['escapeContent', { read: () => undefined, write: () => '', escapeContent: 'x' }],
      ['unescapeContent', { read: () => undefined, write: () => '', unescapeContent: 1 }],
    ]),
  )('throws TypeError for invalid `tags.%s`', (key, tags) => {
    expect(() => registerEditorSyntax('shortcode', getSyntax({ tags }))).toThrow(
      `The \`syntax.tags.${key}\` option for \`CMS.registerEditorSyntax()\` must be a function`,
    );
  });

  test('parses the collections again if the syntax has extensions', () => {
    collectionCacheMap.set('posts', undefined);
    registerEditorSyntax('shortcode', getSyntax());
    expect(collectionCacheMap.has('posts')).toBe(true);

    registerEditorSyntax('shortcode', getSyntax({ extensions: [] }));
    expect(collectionCacheMap.has('posts')).toBe(true);

    registerEditorSyntax('svx', getSyntax({ extensions: ['svx'] }));
    expect(collectionCacheMap.has('posts')).toBe(false);
  });

  test('keeps the methods of a class instance', () => {
    /** A syntax written as a class. */
    class Syntax {
      #chars = '{';

      /**
       * Get the start characters from a private field.
       * @returns {string} Characters.
       */
      get startCharacters() {
        return this.#chars;
      }

      /**
       * Read no token, using a private field.
       * @returns {string} Characters, in place of a token.
       */
      readToken() {
        return this.#chars;
      }
    }

    registerEditorSyntax('shortcode', /** @type {any} */ (new Syntax()));

    const registered = /** @type {any} */ (customEditorSyntaxRegistry.get('shortcode'));

    expect(registered.name).toBe('shortcode');
    expect(registered.startCharacters).toBe('{');
    expect(registered.readToken('', 0, { isBlockStart: true })).toBe('{');
  });

  test('registers a class instance with getters of its own for these names', () => {
    /** A syntax written as a class. */
    class Syntax {
      startCharacters = '{';

      /**
       * Get a name of its own.
       * @returns {string} Name.
       */
      get name() {
        return 'own';
      }

      /**
       * Get something of its own with the name of a built-in member.
       * @returns {boolean} Result.
       */
      get hasInertLinks() {
        return true;
      }

      /**
       * Read no token.
       * @returns {null} Nothing.
       */
      readToken() {
        return null;
      }
    }

    registerEditorSyntax('shortcode', /** @type {any} */ (new Syntax()));

    const registered = /** @type {any} */ (customEditorSyntaxRegistry.get('shortcode'));

    expect(registered.name).toBe('shortcode');
    expect(registered.hasInertLinks).toBeUndefined();
  });

  test('parses the collections again if the syntax loses its extensions', () => {
    registerEditorSyntax('shortcode', getSyntax({ extensions: ['svx'] }));
    collectionCacheMap.set('posts', undefined);
    registerEditorSyntax('shortcode', getSyntax());
    expect(collectionCacheMap.has('posts')).toBe(false);
  });

  test('masks what only the built-in syntaxes have', () => {
    registerEditorSyntax('shortcode', getSyntax({ isStatement: () => true, hasInertLinks: true }));

    const registered = /** @type {any} */ (customEditorSyntaxRegistry.get('shortcode'));

    expect(registered.isStatement).toBeUndefined();
    expect(registered.hasInertLinks).toBeUndefined();
  });

  test('does not register an invalid syntax', () => {
    expect(() => registerEditorSyntax('shortcode', getSyntax({ readToken: 1 }))).toThrow();
    expect(customEditorSyntaxRegistry.size).toBe(0);
  });
});
