// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest';

import { getRendererURL } from '$lib/services/contents/editor/live-preview/renderer-url';

/**
 * Add the link to the page.
 * @param {string} href URL.
 */
const addLink = (href) => {
  const link = document.createElement('link');

  link.rel = 'cms-preview-renderer';
  link.href = href;
  document.head.append(link);
};

afterEach(() => {
  document.head.innerHTML = '';
  vi.restoreAllMocks();
});

describe('getRendererURL()', () => {
  test('returns nothing without the link', () => {
    expect(getRendererURL()).toBeUndefined();
  });

  test('returns the URL on the same origin', () => {
    addLink(`${window.location.origin}/renderer.js`);
    expect(getRendererURL()).toBe(`${window.location.origin}/renderer.js`);
  });

  test('ignores a URL elsewhere', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    addLink('https://elsewhere.example/renderer.js');
    expect(getRendererURL()).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});
