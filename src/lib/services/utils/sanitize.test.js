import { sanitize } from 'isomorphic-dompurify';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { sanitizeRichTextHTML } from '$lib/services/contents/fields/rich-text/sanitize';
import { stripMarkdown } from '$lib/services/utils/markdown';
import { renderPartialMarkdown } from '$lib/services/utils/safe-markdown';
import { sanitizeHTML, sanitizeLinkHTML, sanitizeToBody } from '$lib/services/utils/sanitize';
import { sanitizeInlineMarkdown } from '$lib/services/utils/string';

vi.mock('isomorphic-dompurify', async (importOriginal) => {
  const original = /** @type {typeof import('isomorphic-dompurify')} */ (await importOriginal());

  return { ...original, sanitize: vi.fn(original.sanitize) };
});

const error = new TypeError('body.childNodes is undefined');

/**
 * Make DOMPurify throw once, as it does in Firefox and WebKit with elements named `body`. The DOM
 * implementation used in the tests doesn’t have the behavior that leads to it.
 */
const throwOnce = () => {
  vi.mocked(sanitize).mockImplementationOnce(() => {
    throw error;
  });
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('sanitizeHTML()', () => {
  test('sanitizes HTML with the given options', () => {
    expect(sanitizeHTML('<b>A</b><script>alert(1)</script>')).toBe('<b>A</b>');
    expect(sanitizeHTML('<b>A</b> <i>B</i>', { ALLOWED_TAGS: ['b'] })).toBe('<b>A</b> B');
  });

  test('returns an empty string if DOMPurify throws', () => {
    throwOnce();
    expect(sanitizeHTML('<b>A</b>')).toBe('');
    // eslint-disable-next-line no-console
    expect(console.error).toHaveBeenCalledWith(error);
  });
});

describe('sanitizeLinkHTML()', () => {
  test('keeps only text and links', () => {
    expect(
      sanitizeLinkHTML(
        '<b>Photo</b> by <a href="/a" target="_blank" rel="noopener" class="x">A</a><img src="b">',
      ),
    ).toBe('Photo by <a href="/a" target="_blank" rel="noopener">A</a>');
  });

  test('returns an empty string if DOMPurify throws', () => {
    throwOnce();
    expect(sanitizeLinkHTML('A')).toBe('');
  });
});

describe('sanitizeToBody()', () => {
  test('returns the body with the sanitized content', () => {
    expect(sanitizeToBody('<b>A</b><script>alert(1)</script>')?.innerHTML).toBe('<b>A</b>');
    expect(sanitizeToBody('<b>A</b> <i>B</i>', { ALLOWED_TAGS: ['b'] })?.innerHTML).toBe(
      '<b>A</b> B',
    );
  });

  test('returns null if a frameset replaces the body', () => {
    expect(sanitizeToBody('<frameset></frameset>')).toBeNull();
  });

  test('returns null if DOMPurify throws', () => {
    throwOnce();
    expect(sanitizeToBody('<b>A</b>')).toBeNull();
    // eslint-disable-next-line no-console
    expect(console.error).toHaveBeenCalledWith(error);
  });
});

describe('callers', () => {
  test.each([
    ['sanitizeRichTextHTML', sanitizeRichTextHTML],
    ['renderPartialMarkdown', renderPartialMarkdown],
    ['sanitizeInlineMarkdown', sanitizeInlineMarkdown],
    ['stripMarkdown', stripMarkdown],
  ])('%s() returns an empty string if DOMPurify throws', (_name, render) => {
    throwOnce();
    expect(render('Text')).toBe('');
  });
});
