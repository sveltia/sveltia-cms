import { describe, expect, test } from 'vitest';

import { rewriteKeyPath, rewriteTemplate } from './templates';

/**
 * Rename `title` to `heading`, and `name` to `year`.
 * @param {string} keyPath Key path.
 * @returns {string} New key path.
 */
const map = (keyPath) => ({ title: 'heading', name: 'year' })[keyPath] ?? keyPath;

describe('rewriteKeyPath()', () => {
  test('renames a field, with or without the prefix', () => {
    expect(rewriteKeyPath('title', map)).toBe('heading');
    expect(rewriteKeyPath('fields.title', map)).toBe('fields.heading');
    expect(rewriteKeyPath('fields.other', map)).toBe('fields.other');
  });

  test('leaves names that aren’t fields', () => {
    expect(rewriteKeyPath('', map)).toBe('');
    expect(rewriteKeyPath('title', map, { specials: ['title'] })).toBe('title');
    expect(rewriteKeyPath('title', map, { prefixedOnly: true })).toBe('title');
    expect(rewriteKeyPath('fields.title', map, { prefixedOnly: true })).toBe('fields.heading');
  });

  test('adds the prefix if the new name would be taken for a special one', () => {
    expect(rewriteKeyPath('name', map, { specials: ['year'] })).toBe('fields.year');
  });
});

describe('rewriteTemplate()', () => {
  test('keeps everything but the names', () => {
    expect(
      rewriteTemplate('{{ title | upper }}-{{year}} \\{{title}} {{}}', map, {
        specials: ['year'],
      }),
    ).toBe('{{ heading | upper }}-{{year}} \\{{title}} {{}}');
  });

  test('renames the tags nested in transformations', () => {
    expect(rewriteTemplate("{{title | default('{{fields.title}}')}}", map)).toBe(
      "{{heading | default('{{fields.heading}}')}}",
    );
  });
});
