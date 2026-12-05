import { describe, expect, it } from 'vitest';

import { minifyComponentCss } from './minify-css.js';

/**
 * Run the plugin’s `transform` hook on a compiled component holding the given CSS.
 * @param {string} css Scoped CSS of the component.
 * @param {string} [id] Module ID.
 * @returns {string | undefined} Minified CSS, or `undefined` if the code was left alone.
 */
const minify = (css, id = '/src/component.svelte') => {
  const plugin = /** @type {any} */ (minifyComponentCss());
  const code = `const $$css = { hash: 'svelte-abc', code: ${JSON.stringify(css)} };\nexport {};\n`;
  const result = plugin.transform(code, id);

  if (!result) {
    return undefined;
  }

  return JSON.parse(result.code.match(/code: ("(?:[^"\\]|\\.)*")/)[1]);
};

describe('minifyComponentCss()', () => {
  it('minifies the CSS of a Svelte component', () => {
    expect(minify('.a.svelte-abc {\n  /* comment */\n  color: red;\n}\n')).toBe(
      '.a.svelte-abc{color:red}',
    );
  });

  it('keeps the vendor-prefixed fallbacks Firefox and Safari need (#1213)', () => {
    expect(
      minify(
        '.a { width: -moz-available; width: -webkit-fill-available; width: stretch; min-width: 0 }',
      ),
    ).toBe('.a{width:-moz-available;width:-webkit-fill-available;width:stretch;min-width:0}');
  });

  it('doesn’t transpile or prefix anything', () => {
    expect(
      minify('.a { color: light-dark(red, blue); user-select: none; &:hover { inset: 0 } }'),
    ).toBe('.a{color:light-dark(red,#00f);user-select:none;&:hover{inset:0}}');
  });

  it('leaves other modules alone', () => {
    expect(minify('.a { color: red }', '/src/module.js')).toBeUndefined();
  });
});
