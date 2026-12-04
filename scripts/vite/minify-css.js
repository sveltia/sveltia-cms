import { transform } from 'lightningcss';
import { parseAst } from 'vite';

/**
 * Name of the variable a compiled Svelte component holds its injected styles in, as an object with
 * the `hash` and `code` of the scoped CSS.
 */
const CSS_VARIABLE_NAME = '$$css';

/**
 * Find the string literal holding the CSS of a compiled Svelte component: the `code` property of
 * `const $$css = { hash: '…', code: '…' }`.
 * @param {string} code Compiled JavaScript code.
 * @returns {{ start: number, end: number, value: string } | undefined} Position and value of the
 * literal, or `undefined` if the component has no styles.
 */
const findCssLiteral = (code) => {
  /** @type {any} */
  let literal;

  parseAst(code).body.some(
    (node) =>
      node.type === 'VariableDeclaration' &&
      node.declarations.some(({ id, init }) => {
        if (id.type !== 'Identifier' || id.name !== CSS_VARIABLE_NAME) {
          return false;
        }

        literal = /** @type {any} */ (init)?.properties?.find(
          (/** @type {any} */ { key }) => key?.name === 'code',
        )?.value;

        return true;
      }),
  );

  if (literal?.type !== 'Literal' || typeof literal.value !== 'string') {
    return undefined;
  }

  return { start: literal.start, end: literal.end, value: literal.value };
};

/**
 * Minify the CSS of the Svelte components. With `emitCss` off, the compiler leaves the scoped CSS
 * of each component in the JavaScript as a string, comments and indentation included, which the
 * bundler can’t minify as it doesn’t know the string is CSS. Lightning CSS minifies it in place
 * once the component is compiled, which saves about a tenth of the CSS in the bundle. It doesn’t
 * transpile anything, as no browser targets are given.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const minifyComponentCss = () => ({
  name: 'minify-component-css',
  apply: 'build',
  // Run after `vite-plugin-svelte` has compiled the component
  enforce: 'post',
  // eslint-disable-next-line jsdoc/require-jsdoc
  transform(code, id) {
    if (!/\.svelte(?:\?|$)/.test(id) || !code.includes(CSS_VARIABLE_NAME)) {
      return null;
    }

    const literal = findCssLiteral(code);

    if (!literal) {
      return null;
    }

    const minified = transform({
      filename: id,
      code: Buffer.from(literal.value),
      minify: true,
    }).code.toString();

    return {
      code: `${code.slice(0, literal.start)}${JSON.stringify(minified)}${code.slice(literal.end)}`,
      // Only the rest of the line holding the string moves, so the existing source map still fits
      map: null,
    };
  },
});
