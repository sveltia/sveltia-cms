import { isObject } from '@sveltia/utils/object';

import { customEditorSyntaxRegistry } from '$lib/services/api/registries';
import { assertNotReserved, assertOption } from '$lib/services/api/validate';
import { collectionCacheMap } from '$lib/services/contents/collection';
import { guardEscape } from '$lib/services/contents/fields/rich-text/components/syntax-calls';
import { EXTENSION_FORMAT_MAP } from '$lib/services/contents/file/constants';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import { EditorSyntax } from '../../../types/public';
 */
// Don’t use `$lib` in `from` above, or type declarations will not be exported

/**
 * Names that can’t be registered: the built-in values of the RichText `format` option, and the
 * syntaxes that may be built into the CMS later.
 * @type {readonly string[]}
 */
const RESERVED_NAMES = ['markdown', 'mdx', 'html', 'hugo', 'mdsvex', 'liquid'];

/**
 * Members of a syntax taken from the one being registered. The built-in syntaxes have more, which
 * the editor and the preview would call, but a registered syntax can have something of its own with
 * one of those names, which is not that.
 * @type {readonly (keyof EditorSyntax)[]}
 */
const SYNTAX_MEMBERS = [
  'label',
  'startCharacters',
  'readToken',
  'escapeCharacters',
  'escape',
  'hasHtml',
  'formatTag',
  'allowSplitTags',
  'readsLinkDestinations',
  'extensions',
  'tags',
  'onInsertComponent',
];

/**
 * Check that an option of the syntax is a function, if given.
 * @param {Record<string, any>} object Syntax or its `tags`.
 * @param {string} key Option name.
 * @param {string} prefix Prefix of the option name in the message, e.g. `syntax.tags.`.
 */
const assertOptionalFunction = (object, key, prefix) => {
  assertOption(
    object[key] === undefined || typeof object[key] === 'function',
    'registerEditorSyntax',
    `${prefix}${key}`,
    'a function',
  );
};

/**
 * Register a syntax of a template language, like Hugo shortcodes or Liquid tags, that the rich text
 * editor keeps intact, like it does for MDX: the syntax is shown as source in the rich text mode,
 * where it can be removed but not edited, and is saved as written. Use it with the `format` option
 * of a RichText field. Registering a syntax again replaces the previous one. It can be registered
 * after the CMS is loaded, until the field is shown.
 * @param {string} name Syntax name. This should match the `format` option of a RichText field where
 * the syntax will be used. `markdown`, `mdx` and `html` are built-in formats, and `hugo`, `mdsvex`
 * and `liquid` are kept for syntaxes that may be built in later.
 * @param {EditorSyntax} syntax Syntax. `startCharacters` and `readToken` are required. See the
 * {@link EditorSyntax} type for the other options, like `extensions`, the file extensions whose
 * body gets the syntax without a `format` option.
 * @throws {TypeError} If `name` is not a non-empty string, `syntax` is not an object, or any of its
 * options has the wrong type.
 * @throws {Error} If `name` is reserved.
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 */
const registerEditorSyntax = (name, syntax) => {
  assertOption(isNonEmptyString(name), 'registerEditorSyntax', 'name', 'a non-empty string');

  assertNotReserved({
    name,
    reserved: RESERVED_NAMES,
    subject: 'editor syntax',
    builtin: 'built-in format or syntax',
    custom: 'custom syntax',
  });

  assertOption(isObject(syntax), 'registerEditorSyntax', 'syntax', 'an object');

  const {
    label,
    startCharacters,
    readToken,
    escapeCharacters,
    hasHtml,
    allowSplitTags,
    readsLinkDestinations,
    extensions,
    tags,
  } = syntax;

  assertOption(
    label === undefined || isNonEmptyString(label),
    'registerEditorSyntax',
    'syntax.label',
    'a non-empty string',
  );

  assertOption(
    isNonEmptyString(startCharacters),
    'registerEditorSyntax',
    'syntax.startCharacters',
    'a non-empty string',
  );

  assertOption(
    typeof readToken === 'function',
    'registerEditorSyntax',
    'syntax.readToken',
    'a function',
  );

  assertOption(
    escapeCharacters === undefined || typeof escapeCharacters === 'string',
    'registerEditorSyntax',
    'syntax.escapeCharacters',
    'a string',
  );

  assertOption(
    hasHtml === undefined || typeof hasHtml === 'boolean',
    'registerEditorSyntax',
    'syntax.hasHtml',
    'a boolean',
  );

  assertOption(
    allowSplitTags === undefined || typeof allowSplitTags === 'boolean',
    'registerEditorSyntax',
    'syntax.allowSplitTags',
    'a boolean',
  );

  assertOption(
    readsLinkDestinations === undefined || typeof readsLinkDestinations === 'boolean',
    'registerEditorSyntax',
    'syntax.readsLinkDestinations',
    'a boolean',
  );

  assertOption(
    extensions === undefined ||
      (Array.isArray(extensions) &&
        extensions.every(
          (extension) =>
            isNonEmptyString(extension) &&
            !extension.startsWith('.') &&
            // A data file has no body to keep intact
            !Object.keys(EXTENSION_FORMAT_MAP).includes(extension),
        )),
    'registerEditorSyntax',
    'syntax.extensions',
    'an array of file extensions without a dot, other than those of data files, like `svx`',
  );

  ['escape', 'formatTag', 'onInsertComponent'].forEach((key) => {
    assertOptionalFunction(syntax, key, 'syntax.');
  });

  if (tags !== undefined) {
    assertOption(isObject(tags), 'registerEditorSyntax', 'syntax.tags', 'an object');
    assertOption(
      typeof tags.read === 'function',
      'registerEditorSyntax',
      'syntax.tags.read',
      'a function',
    );
    assertOption(
      typeof tags.write === 'function',
      'registerEditorSyntax',
      'syntax.tags.write',
      'a function',
    );

    ['escapeContent', 'unescapeContent'].forEach((key) => {
      assertOptionalFunction(tags, key, 'syntax.tags.');
    });
  }

  const hadExtensions = !!customEditorSyntaxRegistry.get(name)?.extensions?.length;

  // A function is bound to the given object, so a method of a class instance can use its private
  // fields
  const members = SYNTAX_MEMBERS.map((key) => {
    const value = syntax[key];

    return [key, typeof value === 'function' ? value.bind(syntax) : value];
  }).filter(([, value]) => value !== undefined);

  // The registered name is the one the `format` option of a field refers to
  const registered = /** @type {EditorSyntax & { name: string }} */ ({
    ...Object.fromEntries(members),
    name,
  });

  if (registered.escape) {
    registered.escape = guardEscape(registered, registered.escape);
  }

  customEditorSyntaxRegistry.set(name, registered);

  // The extensions are read when a collection is parsed, which is when it’s first used, so one
  // parsed before the registration is parsed again
  if (extensions?.length || hadExtensions) {
    collectionCacheMap.clear();
  }
};

// Export the function this way instead of `export const` to prevent the annotations from being
// stripped in the generated `register-editor-syntax.d.ts` file
export { registerEditorSyntax };
