// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest';

import {
  parsePreviewDocument,
  serializeDocument,
} from '$lib/services/contents/editor/live-preview/frame-document';

describe('parsePreviewDocument()', () => {
  test('removes what could run or move the frame, and sets the base URL', () => {
    const doc = parsePreviewDocument(
      '<!DOCTYPE html><html><head><meta http-equiv="Refresh" content="0;url=/x">' +
        '<meta http-equiv="content-language" content="en">' +
        '<meta http-equiv="Content-Security-Policy" content="img-src \'self\'">' +
        '<script src="a.js"></script></head><body><script>1</script><p>Hi</p></body></html>',
      'https://example.com/blog/a/',
    );

    expect(doc.querySelectorAll('script')).toHaveLength(0);
    expect([...doc.querySelectorAll('meta')].map((meta) => [meta.httpEquiv, meta.content])).toEqual(
      [
        ['Content-Security-Policy', "script-src 'none'; form-action 'none'"],
        ['content-language', 'en'],
      ],
    );
    expect(doc.querySelector('base')?.getAttribute('href')).toBe('https://example.com/blog/a/');
    expect(serializeDocument(doc)).toMatch(/^<!DOCTYPE html><html><head><meta [^>]+><base/);
  });

  test('takes out the names that would replace built-in properties, and no others', () => {
    const doc = parsePreviewDocument(
      '<img name="createElement"><img name="photo"><object id="body"></object>' +
        '<form name="addEventListener"><input name="childNodes"><input id="attributes">' +
        '<input name="title" id="body"></form><h1 id="head">Hi</h1>' +
        '<template><img name="importNode"></template>',
      'https://example.com/',
    );

    const { content } = /** @type {HTMLTemplateElement} */ (doc.querySelector('template'));

    expect([...doc.querySelectorAll('[name]')].map((e) => e.getAttribute('name'))).toEqual([
      'photo',
      'title',
    ]);
    expect([...doc.querySelectorAll('[id]')].map((e) => e.id)).toEqual(['body', 'head']);
    expect(content.querySelector('img')?.hasAttribute('name')).toBe(false);
  });

  test('cleans up templates too, and opens closed shadow roots', () => {
    const doc = parsePreviewDocument(
      '<div><template shadowrootmode="closed"><script>1</script>' +
        '<template><meta http-equiv="refresh" content="0"></template></template></div>',
      'https://example.com/',
    );

    const template = /** @type {HTMLTemplateElement} */ (doc.querySelector('template'));

    expect(() =>
      parsePreviewDocument('<svg><template></template></svg>', 'https://example.com/'),
    ).not.toThrow();

    expect(template.getAttribute('shadowrootmode')).toBe('open');
    expect(template.content.querySelector('script')).toBeNull();
    expect(
      /** @type {HTMLTemplateElement} */ (template.content.querySelector('template')).content
        .childElementCount,
    ).toBe(0);
  });

  test('resolves the page’s own base URL against the page', () => {
    const doc = parsePreviewDocument(
      '<head><base href="/root/"></head>',
      'https://example.com/blog/a/',
    );

    expect(doc.querySelectorAll('base')).toHaveLength(1);
    expect(doc.querySelector('base')?.getAttribute('href')).toBe('https://example.com/root/');
  });

  test('ignores an unusable base URL', () => {
    const doc = parsePreviewDocument(
      '<head><base href="http://["></head>',
      'https://example.com/a/',
    );

    expect(doc.querySelector('base')?.getAttribute('href')).toBe('https://example.com/a/');
  });
});
