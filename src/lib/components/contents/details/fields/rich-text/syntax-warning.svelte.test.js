/* eslint-disable jsdoc/require-jsdoc */

import { mdxSyntax } from '@sveltia/ui';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import SyntaxWarning from './syntax-warning.svelte';

/**
 * Syntax of tags like `{% name %}` and `{% endname %}`, which can span paragraphs.
 * @type {import('@sveltia/ui').TextEditorSyntax}
 */
const liquid = {
  name: 'liquid',
  startCharacters: '{',
  allowSplitTags: true,
  formatTag: (name, kind) => (kind === 'open' ? `{% ${name} %}` : `{% end${name} %}`),
  readToken: (text, index) => {
    const regex = /\{%\s*(end)?(\w+)\s*%\}/y;

    regex.lastIndex = index;

    const match = regex.exec(text);

    return match
      ? {
          type: 'tag',
          start: index,
          end: index + match[0].length,
          name: match[2],
          kind: match[1] ? 'close' : 'open',
        }
      : null;
  },
};

describe('SyntaxWarning', () => {
  test('tells which tag isn’t closed until it’s fixed', async () => {
    const props = $state({ value: 'a\n<Callout type="info">', syntax: mdxSyntax });

    await render(SyntaxWarning, props);
    await expect.element(page.getByRole('alert')).toMatchTextContent(/<Callout>.* tag on line/);

    props.value = 'a\n<Callout type="info"></Callout>';
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('tells the line with syntax that can’t be read', async () => {
    await render(SyntaxWarning, { value: 'a\n{b', syntax: mdxSyntax });
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/The syntax on line 2 can’t be read/);
  });

  test('tells which tag of another syntax isn’t closed, in the format of the syntax', async () => {
    const props = $state({ value: 'a\n\n{% note %}\n\nb', syntax: liquid });

    await render(SyntaxWarning, props);
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/{% note %}.* tag on line.* 3/);

    props.value = 'a\n\n{% note %}\n\nb\n\n{% endnote %}';
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('tells the tag in the form it was written in, with the variant of its token', async () => {
    /** @type {import('@sveltia/ui').TextEditorSyntax} */
    const variants = {
      ...liquid,
      readToken: (text, index, context) => {
        const token = liquid.readToken(text, index, context);

        return token && { ...token, variant: '%' };
      },
      formatTag: (name, kind, variant) =>
        `{${variant} ${kind === 'close' ? '/' : ''}${name} ${variant}}`,
    };

    await render(SyntaxWarning, { value: 'a\n\n{% note %}\n\nb', syntax: variants });
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/{% note %}.* tag on line.* 3/);
  });

  test('doesn’t read an equation as syntax', async () => {
    const props = $state({ value: '$a <b$', syntax: mdxSyntax, math: false });

    await render(SyntaxWarning, props);
    await expect.element(page.getByRole('alert')).toBeVisible();

    props.math = true;
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });
});
