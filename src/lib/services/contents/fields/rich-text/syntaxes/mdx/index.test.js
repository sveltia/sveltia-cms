import { mdxSyntax } from '@sveltia/ui';
import { describe, expect, it } from 'vitest';

import { mdxEditorSyntax } from '.';

describe('mdxEditorSyntax', () => {
  it('is the syntax of Sveltia UI with the parts of the CMS', () => {
    expect(mdxEditorSyntax).toMatchObject({ name: mdxSyntax.name, tags: mdxSyntax.tags });
    expect(mdxEditorSyntax.convertToMarkdown?.('<A>b</A>')).toBe('b');
    expect(mdxEditorSyntax.convertImage?.('<img src="a">')).toBe('<img src="a" />');
  });

  it('imports the component of the `jsx.import` option', () => {
    const jsx = { name: 'A', import: "import A from 'a'" };

    expect(
      mdxEditorSyntax.onInsertComponent?.({
        component: /** @type {any} */ ({ jsx }),
        statements: ['export const b = 1'],
      }),
    ).toEqual(["export const b = 1\nimport A from 'a'"]);
    expect(
      mdxEditorSyntax.onInsertComponent?.({
        component: /** @type {any} */ ({ jsx }),
        statements: [],
      }),
    ).toEqual(["import A from 'a'"]);
  });

  it('imports nothing for any other component', () => {
    expect(
      mdxEditorSyntax.onInsertComponent?.({
        component: /** @type {any} */ ({ jsx: { name: 'A' } }),
        statements: [],
      }),
    ).toBeUndefined();
    expect(
      mdxEditorSyntax.onInsertComponent?.({ component: /** @type {any} */ ({}), statements: [] }),
    ).toBeUndefined();
  });
});
