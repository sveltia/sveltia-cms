import { afterEach, describe, expect, test, vi } from 'vitest';

import { customEditorSyntaxRegistry } from '$lib/services/api/registries';
import {
  findSyntaxByExtension,
  getMarkdownExtensions,
  isMarkdownExtension,
} from '$lib/services/contents/file/extensions';

const base = { startCharacters: '{', readToken: vi.fn() };

afterEach(() => {
  customEditorSyntaxRegistry.clear();
});

describe('getMarkdownExtensions()', () => {
  test('has the built-in extensions alone without a syntax with extensions', () => {
    customEditorSyntaxRegistry.set('liquid', { ...base, name: 'liquid' });

    expect(getMarkdownExtensions()).toContain('md');
    expect(getMarkdownExtensions()).toContain('mdx');
    expect(getMarkdownExtensions()).not.toContain('svx');
  });

  test('adds the extensions of the syntaxes registered when it’s called', () => {
    expect(isMarkdownExtension('svx')).toBe(false);

    customEditorSyntaxRegistry.set('mdsvex', {
      ...base,
      name: 'mdsvex',
      extensions: ['svx', 'md'],
    });

    expect(getMarkdownExtensions()).toContain('svx');
    expect(isMarkdownExtension('svx')).toBe(true);
    expect(isMarkdownExtension('md')).toBe(true);
    expect(isMarkdownExtension('yaml')).toBe(false);
    expect(isMarkdownExtension(undefined)).toBe(false);
  });
});

describe('findSyntaxByExtension()', () => {
  test('finds the first syntax registered with the extension', () => {
    const first = { ...base, name: 'mdsvex', extensions: ['svx'] };

    customEditorSyntaxRegistry.set('mdsvex', first);
    customEditorSyntaxRegistry.set('other', { ...base, name: 'other', extensions: ['svx', 'xyz'] });
    customEditorSyntaxRegistry.set('plain', { ...base, name: 'plain' });

    expect(findSyntaxByExtension('svx')).toBe(first);
    expect(findSyntaxByExtension('xyz')?.name).toBe('other');
    expect(findSyntaxByExtension('md')).toBeUndefined();
    expect(findSyntaxByExtension(undefined)).toBeUndefined();
  });
});
