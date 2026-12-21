/**
 * Adding the `import` statement an editor component needs to the statements at the top of a rich
 * text field holding MDX.
 */

/**
 * @import { JsxComponentOptions } from '$lib/types/public';
 */

/**
 * Check if the given statements import or declare the given name. The name can also be in a string,
 * e.g. a path, or a comment, or be imported under another name with `as`.
 * @param {string} statements Source of the statements.
 * @param {string} name Name.
 * @returns {boolean} Result.
 */
const hasName = (statements, name) =>
  statements
    .replace(
      /"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|`(?:[^`\\]|\\[^])*`|\/\*[^]*?\*\/|\/\/.*/g,
      ' ',
    )
    .replace(/[\w$]+\s+as\s+/g, '')
    .split(/[^\w$]+/)
    .includes(name);

/**
 * Add the `import` statement of a component to the first block of statements at the top of the
 * field, after any existing ones, unless the name is imported in one of the blocks already.
 * @param {string[]} statements Source of each block of statements of the field, which is empty if
 * there is none.
 * @param {Pick<JsxComponentOptions, 'name' | 'import'>} options Component options.
 * @returns {string[] | undefined} Source of each block, with the new statement in the first one, or
 * in a new block if there is none, or `undefined` if there is nothing to add.
 */
export const addImportStatement = (statements, { name, import: statement }) => {
  if (!statement) {
    return undefined;
  }

  const source = statement.trim();
  // The object is imported for a name like `Tabs.Item`
  const [importName] = name.split('.');

  // A statement for a custom element, like `import './my-element.js'`, doesn’t have the name
  const hasImport = statements.some(
    (text) => text.split('\n').includes(source) || hasName(text, importName),
  );

  if (hasImport) {
    return undefined;
  }

  const [first, ...rest] = statements;

  return first === undefined ? [source] : [`${first}\n${source}`, ...rest];
};
