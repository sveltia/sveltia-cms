// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  getPreviewFrameFieldStyles,
  lowerTokenStyles,
  observeComponentStyles,
} from '$lib/services/contents/editor/preview-frame-styles';

describe('getPreviewFrameFieldStyles()', () => {
  const { style } = document.documentElement;

  beforeEach(() => {
    style.setProperty('--sui-font-size-sm', '13px');
    style.setProperty('--sui-color-text-secondary', 'light-dark(#555, #aaa)');
  });

  afterEach(() => {
    style.cssText = '';
  });

  test('defines the tokens in a cascade layer', () => {
    const css = getPreviewFrameFieldStyles();

    expect(css).toMatch(/^@layer cms-field-previews \{\n:root \{\n/);
    // Taken from the app
    expect(css).toContain('  --sui-font-size-sm: 13px;');
    // Follows the text color of the site rather than the theme of the app
    expect(css).toContain(
      '  --sui-color-text-secondary: color-mix(in srgb, currentColor 75%, transparent);',
    );
    expect(css).not.toContain('light-dark(');
    // Not available in the app
    expect(css).not.toContain('--sui-font-size-3xl:');
  });

  test('doesn’t let a token close the style element', () => {
    style.setProperty('--sui-font-family-monospace', '"</style><script>"');

    const css = getPreviewFrameFieldStyles();

    expect(css).toContain(String.raw`--sui-font-family-monospace: "\3c /style>\3c script>";`);
    expect(css).not.toContain('<');
  });

  test('covers every token the built-in field previews use', () => {
    /** @type {Record<string, string>} */
    const sources = import.meta.glob(
      [
        '/src/lib/components/contents/details/fields/**/*preview*.svelte',
        '/src/lib/components/assets/shared/asset-preview.svelte',
      ],
      { query: '?raw', import: 'default', eager: true },
    );

    const used = new Set(
      Object.values(sources).flatMap((source) => source.match(/--sui-[\w-]+/g) ?? []),
    );

    expect(used.size).toBeGreaterThan(5);
    used.forEach((name) => style.setProperty(name, '1px'));

    const css = getPreviewFrameFieldStyles();

    expect([...used].filter((name) => !css.includes(`  ${name}: `))).toEqual([]);
  });
});

describe('lowerTokenStyles()', () => {
  test('moves only the declarations using a token to a cascade layer', () => {
    const css =
      '.a.svelte-1{display:flex;color:var(--sui-color-text);b:hover{margin:0;border:2px solid var( --sui-b )}}';

    expect(lowerTokenStyles(css)).toBe(
      `@layer cms-field-previews {\n${css}\n}\n.a.svelte-1{display:flex;b:hover{margin:0;}}`,
    );
  });

  test('isn’t confused by a comment', () => {
    expect(lowerTokenStyles('.a{/* Note: muted */ color: var(--sui-a); margin: 0;}')).toBe(
      '@layer cms-field-previews {\n.a{ color: var(--sui-a); margin: 0;}\n}\n.a{  margin: 0;}',
    );
  });

  test('keeps other styles', () => {
    const css = '.a:hover{padding:var(--tile-padding,12px)}';

    expect(lowerTokenStyles(css)).toBe(css);
  });
});

describe('observeComponentStyles()', () => {
  test('lowers the priority of the component styles added to the document', async () => {
    const frameDocument = document.implementation.createHTMLDocument();
    const css = '.a{color:var(--sui-a)}';

    /**
     * Add an element holding the CSS code to the document.
     * @param {string} tagName Tag name.
     * @param {string} id ID.
     * @returns {HTMLElement} Element.
     */
    const add = (tagName, id) => {
      const element = frameDocument.createElement(tagName);

      element.id = id;
      element.textContent = css;
      frameDocument.head.append(element);

      return element;
    };

    observeComponentStyles(frameDocument);

    const elements = [add('style', 'svelte-1'), add('style', 'site'), add('script', 'svelte-2')];

    await vi.waitFor(() => {
      expect(elements[0].textContent).toBe(`@layer cms-field-previews {\n${css}\n}\n.a{}`);
    });
    expect(elements.slice(1).map((element) => element.textContent)).toEqual([css, css]);
  });
});
