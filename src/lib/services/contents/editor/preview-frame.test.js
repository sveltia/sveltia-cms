import { afterEach, describe, expect, test, vi } from 'vitest';

import { customPreviewTemplateRegistry } from '$lib/services/api/registries';
import {
  buildPreviewFrameHTML,
  getPreviewTemplate,
} from '$lib/services/contents/editor/preview-frame';
import { PREVIEW_FRAME_HINT_STYLES } from '$lib/services/contents/editor/preview-frame-styles';

afterEach(() => {
  customPreviewTemplateRegistry.clear();
});

describe('getPreviewTemplate()', () => {
  test('returns the template registered for the collection or file', () => {
    const postTemplate = vi.fn();
    const aboutTemplate = vi.fn();

    customPreviewTemplateRegistry.set('posts', postTemplate);
    customPreviewTemplateRegistry.set('about', aboutTemplate);

    expect(getPreviewTemplate({ collectionName: 'posts' })).toBe(postTemplate);
    expect(getPreviewTemplate({ collectionName: 'pages', fileName: 'about' })).toBe(aboutTemplate);
    expect(getPreviewTemplate({ collectionName: 'pages', fileName: 'contact' })).toBeUndefined();
    expect(getPreviewTemplate({ collectionName: 'pages' })).toBeUndefined();
  });
});

describe('buildPreviewFrameHTML()', () => {
  test('sets the language, direction, base URL and stylesheets', () => {
    const html = buildPreviewFrameHTML({
      lang: 'ar',
      dir: 'rtl',
      styleURLs: ['/a.css', '/b.css?x="1"'],
      origin: 'https://example.com',
    });

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('<base href="https://example.com" target="_blank">');
    expect(html).toContain(
      '<link rel="stylesheet" href="/a.css">\n<link rel="stylesheet" href="/b.css?x=&quot;1&quot;">',
    );
    expect(html).toContain('<body></body>');
  });

  test('adds the Click-to-Highlight hint styles before the stylesheets', () => {
    const html = buildPreviewFrameHTML({ styleURLs: ['/a.css'], origin: 'http://localhost' });

    expect(html).toContain(`<style>${PREVIEW_FRAME_HINT_STYLES}</style>`);
    expect(html.indexOf('<style>')).toBeLessThan(html.indexOf('<link'));
    expect(PREVIEW_FRAME_HINT_STYLES).toContain(
      '@media (hover: hover) {\n  :where([data-key-path]:hover:not(:has([data-key-path]:hover)))',
    );
    expect(PREVIEW_FRAME_HINT_STYLES).toContain(
      ':where([data-key-path]) {\n  transition: background-color 200ms;',
    );
    expect(PREVIEW_FRAME_HINT_STYLES).toContain(':where([data-key-path]:focus-visible)');
  });

  test('adds the styles for the field previews before the stylesheets when given', () => {
    const args = { styleURLs: ['/a.css'], origin: 'http://localhost' };
    const html = buildPreviewFrameHTML({ ...args, fieldStyles: '@layer a { p { margin: 0; } }' });

    expect(html).toContain('<style>@layer a { p { margin: 0; } }</style>');
    expect(html.indexOf('@layer a')).toBeLessThan(html.indexOf('<link'));
    expect(buildPreviewFrameHTML(args).match(/<style>/g)).toHaveLength(1);
  });

  test('leaves out the language and direction when not given', () => {
    const html = buildPreviewFrameHTML({ styleURLs: [], origin: 'http://localhost' });

    expect(html).toContain('<html>');
    expect(html).not.toContain('<link');
  });
});
