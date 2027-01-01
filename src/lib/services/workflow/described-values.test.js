// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';

import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { getValueVisibility } from '$lib/services/workflow/described-values';

const fields = /** @type {any} */ ([
  { name: 'title', widget: 'string' },
  { name: 'implicit' },
  { name: 'secret', widget: 'hidden' },
  { name: 'rating', widget: 'custom-rating' },
  { name: 'free', widget: 'object' },
  { name: 'seo', widget: 'object', fields: [{ name: 'description' }] },
  { name: 'hero', widget: 'object', types: [{ name: 'a', fields: [{ name: 'x' }] }] },
  { name: 'tags', widget: 'list' },
  { name: 'links', widget: 'list', field: { name: 'url' } },
  { name: 'people', widget: 'list', fields: [{ name: 'name' }] },
  {
    name: 'refs',
    widget: 'list',
    map_key_field: 'key',
    fields: [{ name: 'url' }],
  },
  { name: 'blocks', widget: 'list', types: [{ name: 'empty' }], typeKey: 'kind' },
  { name: 'kv', widget: 'keyvalue' },
  { name: 'snippet', widget: 'code' },
  { name: 'raw', widget: 'code', output_code_only: true },
  { name: 'picks', widget: 'select', multiple: true, options: ['v'] },
  { name: 'pick', widget: 'select', options: ['v'] },
]);

/**
 * Check a value.
 * @param {string} keyPath Key path.
 * @param {any} [value] Value.
 * @param {Record<string, any>} [content] Other values.
 * @returns {string} Result.
 */
const check = (keyPath, value = 'v', content = {}) =>
  getValueVisibility({
    fields,
    keyPath,
    value,
    content: { ...content, [keyPath]: value },
    locale: 'en',
  });

describe('getValueVisibility', () => {
  test('accepts the shapes the fields hold', () => {
    [
      ['title'],
      ['title', null],
      ['implicit'],
      ['secret'],
      ['free', null],
      ['seo', {}],
      ['seo.description'],
      ['tags', []],
      ['tags.0'],
      ['links.0'],
      ['people.0', {}],
      ['people.0.name'],
      ['refs.0.key'],
      ['refs.0.url'],
      ['kv', {}],
      ['kv.a'],
      ['snippet'],
      ['snippet.code'],
      ['snippet.lang'],
      ['raw'],
      ['picks', []],
      ['picks.0'],
      ['pick'],
    ].forEach(([keyPath, ...value]) => {
      expect(check(/** @type {string} */ (keyPath), ...value), `${keyPath}`).toBe('shown');
    });

    expect(check('hero.x', 'v', { 'hero.type': 'a' })).toBe('shown');
    expect(check('hero.type', 'a')).toBe('shown');
    expect(check('blocks.0.kind', 'empty')).toBe('shown');
  });

  test('refuses anything else', () => {
    [
      ['other'],
      ['secret.a'],
      ['title.a'],
      ['title', {}],
      ['title', []],
      ['pick', []],
      ['pick.0'],
      ['picks', {}],
      ['picks.a'],
      ['picks.0.a'],
      ['seo'],
      ['seo.other'],
      ['seo.description.a'],
      ['hero.x'],
      ['hero.type', 'b'],
      ['tags'],
      ['tags.a'],
      ['tags.0.a'],
      ['tags.0', {}],
      ['links.0.url'],
      ['people.0'],
      ['people.0', null],
      ['people.a.name'],
      ['refs.0.key.a'],
      ['blocks.0.x'],
      ['kv'],
      ['kv.a.b'],
      ['kv.a', {}],
      ['snippet.other'],
      ['raw.code'],
    ].forEach(([keyPath, ...value]) => {
      expect(check(/** @type {string} */ (keyPath), ...value), `${keyPath}`).toBe('unshown');
    });

    [
      ['seo', new Date()],
      ['tags', new Set()],
      ['people.0', new Map()],
      ['kv', new Date()],
      ['kv', new Uint8Array()],
    ].forEach(([keyPath, value]) => {
      expect(check(/** @type {string} */ (keyPath), value), `${keyPath}`).toBe('unshown');
    });

    expect(check('blocks.0.x', 'v', { 'blocks.0.kind': 'empty' })).toBe('unshown');
    expect(check('blocks.0.kind.a', 'v', { 'blocks.0.kind': 'empty' })).toBe('unshown');
  });

  test('says when a control may not show a value in full', () => {
    ['rating', 'rating.a.b', 'free.a', 'free.b.0'].forEach((keyPath) => {
      expect(check(keyPath), keyPath).toBe('partial');
    });

    // A custom type can take the place of a built-in one
    customFieldTypeRegistry.set('string', /** @type {any} */ ({ control: {} }));
    expect(check('title')).toBe('partial');
    customFieldTypeRegistry.delete('string');
  });
});
