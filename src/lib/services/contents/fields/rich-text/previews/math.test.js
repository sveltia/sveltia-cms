// @vitest-environment happy-dom

import { findSyntaxTokens } from '@sveltia/ui';
import { lexer, setOptions, Tokenizer, use } from 'marked';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { mathChunk } from '$lib/services/contents/fields/rich-text/math';
import { addMathPreviews } from '$lib/services/contents/fields/rich-text/previews/math';
import { getCodeRanges } from '$lib/services/contents/fields/rich-text/previews/syntax';

// Pass the calls through, to count them
vi.mock('marked', async (importOriginal) => {
  const original = /** @type {any} */ (await importOriginal());

  return {
    ...original,
    lexer: vi.fn(original.lexer),
    /**
     * Get the defaults, which are kept live, as `use()` replaces them.
     * @returns {any} Defaults.
     */
    get defaults() {
      return original.defaults;
    },
  };
});
vi.mock('@sveltia/ui', async (importOriginal) => {
  const original = /** @type {any} */ (await importOriginal());

  return { ...original, findSyntaxTokens: vi.fn(original.findSyntaxTokens) };
});
vi.mock('$lib/services/contents/fields/rich-text/previews/syntax', async (importOriginal) => {
  const original = /** @type {any} */ (await importOriginal());

  return { ...original, getCodeRanges: vi.fn(original.getCodeRanges) };
});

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

describe('addMathPreviews() skipping work', () => {
  test('doesn’t look for equations without a dollar sign', () => {
    const markdown = 'No `math` <code>here</code>';

    expect(add(markdown).result).toBe(markdown);
    expect(findSyntaxTokens).not.toHaveBeenCalled();
    expect(getCodeRanges).not.toHaveBeenCalled();
    expect(lexer).not.toHaveBeenCalled();
  });

  test('looks for nothing else without an equation', () => {
    add('<code>US$5</code> and `US$10`');

    expect(findSyntaxTokens).toHaveBeenCalledOnce();
    expect(getCodeRanges).not.toHaveBeenCalled();
    expect(lexer).not.toHaveBeenCalled();
  });

  test('doesn’t look for the code without an HTML code tag', () => {
    expect(add('<b>`a`</b> $x$').elements).toHaveLength(1);
    expect(getCodeRanges).not.toHaveBeenCalled();
  });

  test.each(['pre', 'code', 'kbd', 'samp', 'CODE'])('leaves an equation in <%s>', (tag) => {
    const markdown = `\`a\` <${tag}>$x$</${tag}>`;

    expect(add(markdown).result).toBe(markdown);
    expect(getCodeRanges).toHaveBeenCalled();
  });

  test('doesn’t parse Markdown that can’t have code', () => {
    // Also after Marked has added its own tokenizer to the defaults
    add('`a` $x$');
    vi.mocked(lexer).mockClear();

    expect(add('- a\n\n  b ~~c~~ $x$').elements).toHaveLength(1);
    expect(lexer).not.toHaveBeenCalled();
  });

  test.each(['`a` $x$', '~~~\na\n~~~\n\n$x$', 'a\tb $x$', '- a\n\n    b $x$'])(
    'parses Markdown that may have code: %j',
    (markdown) => {
      add(markdown);

      expect(lexer).toHaveBeenCalledOnce();
    },
  );
});

describe('addMathPreviews() with Marked changed by the site', () => {
  afterEach(() => {
    setOptions({ tokenizer: null, extensions: null });
  });

  /**
   * Read `%%…%%` as code.
   * @param {string} source Source.
   * @returns {any} Token, if any.
   */
  const readCode = (source) => {
    const match = /^%%([^%]+)%%/.exec(source);

    return match ? { type: 'codespan', raw: match[0], text: match[1] } : undefined;
  };

  /** @type {[string, () => void][]} */
  const changes = [
    [
      'a tokenizer method',
      /** Add a `codespan` method. */
      () => {
        use({
          tokenizer: {
            /**
             * Read a code span.
             * @param {string} source Source.
             * @returns {any} Token, or `false` to use the default.
             */
            codespan: (source) => readCode(source) ?? false,
          },
        });
      },
    ],
    [
      'an inline extension',
      () => use({ extensions: [{ name: 'codespan', level: 'inline', tokenizer: readCode }] }),
    ],
    [
      'a block extension',
      () => use({ extensions: [{ name: 'code', level: 'block', tokenizer: readCode }] }),
    ],
    [
      'a tokenizer of its own class',
      () => {
        /** A tokenizer with a method of its own. */
        class CustomTokenizer extends Tokenizer {
          /**
           * Read a code span.
           * @param {string} source Source.
           * @returns {any} Token, if any.
           */
          codespan(source) {
            return readCode(source) ?? super.codespan(source);
          }
        }

        setOptions({ tokenizer: new CustomTokenizer() });
      },
    ],
  ];

  test.each(changes)('keeps an equation read as code with %s', (_name, change) => {
    change();

    expect(add('%%$x$%%').result).toBe('%%$x$%%');
    expect(lexer).toHaveBeenCalledOnce();
  });
});
