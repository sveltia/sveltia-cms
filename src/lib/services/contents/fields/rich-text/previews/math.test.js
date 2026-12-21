// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { mathChunk } from '$lib/services/contents/fields/rich-text/math';
import { addMathPreviews } from '$lib/services/contents/fields/rich-text/previews/math';

/**
 * Replace the equations of the given Markdown.
 * @param {string} markdown Markdown.
 * @param {Map<string, any>} [previousPreviewMap] Previous previews.
 * @returns {{ result: string, previewMap: Map<string, any>, elements: HTMLElement[] }} Result.
 */
const add = (markdown, previousPreviewMap = new Map()) => {
  const previewMap = new Map();
  const result = addMathPreviews(markdown, { previewMap, previousPreviewMap });

  return { result, previewMap, elements: [...previewMap.values()] };
};

describe('addMathPreviews()', () => {
  beforeEach(async () => {
    await mathChunk.load();
  });

  test('replaces each equation with a placeholder of its own', () => {
    const { result, previewMap } = add('$a$ and $a$');
    const keys = [...previewMap.keys()];

    expect(keys).toHaveLength(2);
    expect(result).toBe(
      keys.map((key) => `<span data-component-key="${key}"></span>`).join(' and '),
    );
  });

  test('renders MathML, as a block for a display equation', () => {
    const [inline, display] = add('$x^2$\n\n$$y$$').elements;

    expect(inline.querySelector('math')?.classList.contains('tml-display')).toBe(false);
    expect(display.querySelector('math')?.classList.contains('tml-display')).toBe(true);
  });

  test('leaves out the blockquote markers', () => {
    const [element] = add('> $$\n> a\n> $$').elements;

    expect(element.querySelector('math')?.textContent).toBe('a');
  });

  test('reuses the previous element', () => {
    const previous = add('$a$').previewMap;

    expect(add('b $a$', previous).elements[0]).toBe([...previous.values()][0]);
  });

  test('doesn’t turn a link command into a link', () => {
    const [element] = add('$\\href{javascript:alert(1)}{x}$').elements;

    expect(element.querySelector('a, [href]')).toBeNull();
  });

  test('takes `\\|` in a table as a pipe', () => {
    const [element] = add('| a |\n| --- |\n| $\\|x\\|$ |').elements;

    expect(element.querySelector('math')?.textContent).toBe('|x|');
  });

  test.each(['a | b\n--- | ---\n$\\|x\\|$ | 1', '$\\|x\\|$ | b\n--- | ---'])(
    'takes `\\|` as a pipe in a table without leading pipes: %s',
    (markdown) => {
      const [element] = add(markdown).elements;

      expect(element.querySelector('math')?.textContent).toBe('|x|');
    },
  );

  test('typesets a reused element after a failure to load Temml', async () => {
    mathChunk.reset();

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.spyOn(mathChunk, 'load').mockRejectedValueOnce(new Error('offline'));
    const previous = add('$a$').previewMap;

    await vi.waitFor(() => {
      expect(log).toHaveBeenCalled();
    });

    const [element] = add('b $a$', previous).elements;

    expect(element).toBe([...previous.values()][0]);
    await vi.waitFor(() => {
      expect(element.querySelector('math')).not.toBeNull();
    });
    load.mockRestore();
    log.mockRestore();
  });

  test('leaves a placeholder written in the value’s own code', () => {
    const code = '`<span data-component-key="math-x"></span>`';

    expect(add(`${code} $a$`).result.startsWith(code)).toBe(true);
  });

  test('leaves an equation with a component placeholder in it', () => {
    const markdown = '$5 <span data-component-key="abc"></span> US$';

    expect(add(markdown).result).toBe(markdown);
  });

  test('keeps the source of TeX Temml can’t take', () => {
    const source = `$${'{'.repeat(100000)}x${'}'.repeat(100000)}$`;

    expect(add(source).elements[0].textContent).toBe(source);
  });

  test('reports a failure to load Temml and keeps the source', async () => {
    mathChunk.reset();

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.spyOn(mathChunk, 'load').mockRejectedValue(new Error('offline'));
    const [element] = add('$a$').elements;

    await vi.waitFor(() => {
      expect(log).toHaveBeenCalled();
    });
    expect(element.textContent).toBe('$a$');
    load.mockRestore();
    log.mockRestore();
  });

  test('shows the source until Temml is loaded', async () => {
    mathChunk.reset();

    const [element] = add('$a$').elements;

    expect(element.textContent).toBe('$a$');
    await vi.waitFor(() => {
      expect(element.querySelector('math')).not.toBeNull();
    });
  });
});

describe('addMathPreviews() where a placeholder can’t be', () => {
  test.each([
    '![$a$](a.png)',
    '[a](u "$x$")',
    "![a](u '$x$')",
    '[a](u ($x$))',
    'see http://a.com/?q=$b$',
    'see www.a.com/?q=$b$',
    'text\n\n    echo $a$',
    '- item\n\n      $a$',
    '<pre>\nPATH=$PATH:$HOME\n</pre>',
    '<code>$a$</code>',
  ])('leaves %s as is', (markdown) => {
    expect(add(markdown).result).toBe(markdown);
  });

  test.each([
    '[a](u "b") $x$',
    '[a](u) "$x$"',
    '[a](http://b.com)$x$',
    'Use `<code>` here: $x$ and `</code>`',
  ])('renders the equation in %s', async (markdown) => {
    await mathChunk.load();

    expect(add(markdown).elements.map((e) => e.querySelector('math')?.textContent)).toEqual(['x']);
  });
});
