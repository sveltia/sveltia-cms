/**
 * Calling the functions of a syntax. Those of a registered syntax are the developer’s, and an error
 * in one of them would break the whole field, so it’s caught and reported.
 */

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { EditorSyntaxTag } from '$lib/types/public';
 */

/**
 * Members whose errors have been reported for each syntax, so each is only once.
 * @type {WeakMap<object, Set<string>>}
 */
const reportedMembers = new WeakMap();

/**
 * Report an error thrown by a function of a syntax, once for each syntax and member.
 * @param {{ name?: string }} syntax Syntax.
 * @param {'escape' | 'tags' | 'onInsertComponent'} member Member of the syntax the function is in.
 * @param {unknown} error Error.
 */
export const reportSyntaxError = (syntax, member, error) => {
  const members = reportedMembers.get(syntax) ?? new Set();

  if (members.has(member)) {
    return;
  }

  reportedMembers.set(syntax, members.add(member));

  // eslint-disable-next-line no-console
  console.error(`The “${syntax.name}” editor syntax has thrown an error in \`${member}\``, error);
};

/**
 * Wrap the `escape` function of a syntax, which the editor calls while exporting its content, so an
 * error there doesn’t stop the field from being updated. The text is kept as it is instead.
 * @param {{ name?: string }} syntax Syntax.
 * @param {(...args: any[]) => string} escape Function.
 * @returns {(...args: any[]) => string} Wrapped function.
 */
export const guardEscape =
  (syntax, escape) =>
  (...args) => {
    try {
      return escape(...args);
    } catch (ex) {
      reportSyntaxError(syntax, 'escape', ex);

      return args[0];
    }
  };

/**
 * Read the source of an element with the `tags.read` function of a syntax.
 * @param {string} source Source of the element.
 * @param {TextEditorSyntax} syntax Syntax.
 * @returns {EditorSyntaxTag | undefined} Tag, or `undefined` if it can’t be read, including when
 * the function throws an error.
 */
export const readTag = (source, syntax) => {
  try {
    return syntax.tags?.read(source);
  } catch (ex) {
    reportSyntaxError(syntax, 'tags', ex);

    return undefined;
  }
};
