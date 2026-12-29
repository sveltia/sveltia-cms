import { describe, expect, test } from 'vitest';

import { cloneConfig } from '$lib/services/config/editor/session';

import { getAgreed, getTopRoot, resolvesKeyPath, translateKeyPath } from './key-paths';
import { markOrigins } from './origins';
import { getFieldNodes } from './tree';

/**
 * Get nothing as what a Relation field refers to.
 * @returns {never[]} Scopes.
 */
const noTargets = () => [];

/**
 * Get the scope of the key paths of some fields before and after an edit.
 * @param {any[]} fields Fields.
 * @param {(fields: any[]) => void} [edit] Edit.
 * @returns {import('./key-paths').KeyPathScope} Scope.
 */
const createScope = (fields, edit = () => {}) => {
  const original = markOrigins({ collections: [{ name: 'a', fields }] });
  const config = cloneConfig(original);

  edit(config.collections[0].fields);

  /**
   * Get the root of the key paths.
   * @param {any} cfg Configuration.
   * @returns {any} Root.
   */
  const root = (cfg) => getTopRoot(getFieldNodes(cfg, cfg.collections[0]));

  return { original, config, from: root(original), to: root(config), getTargets: noTargets };
};

/**
 * Build the fields.
 * @returns {any[]} Fields.
 */
const fields = () => [
  { name: 'title' },
  { name: 'list', widget: 'list', fields: [{ name: 'x' }] },
  { name: 'meta', widget: 'object', fields: [] },
  { name: 'rel', widget: 'list', field: { name: 'one', widget: 'relation', collection: 'b' } },
];

describe('getAgreed()', () => {
  test('returns the only value', () => {
    expect(getAgreed(['a', undefined, 'a'])).toBe('a');
    expect(getAgreed(['a', 'b'])).toBeUndefined();
    expect(getAgreed([])).toBeUndefined();
  });
});

describe('translateKeyPath()', () => {
  test('returns nothing for an unknown or deleted field', () => {
    const scope = createScope(fields(), (list) => {
      list.splice(0, 1);
    });

    expect(translateKeyPath(scope, 'nope')).toBeUndefined();
    expect(translateKeyPath(scope, 'title')).toBeUndefined();
    expect(translateKeyPath(scope, 'list.a<')).toBeUndefined();
    expect(translateKeyPath(scope, 'list<nope>')).toBeUndefined();
    expect(translateKeyPath(scope, '')).toBeUndefined();
  });

  test('keeps what follows the key of a value that isn’t made of fields', () => {
    const scope = createScope([{ name: 'data', widget: 'keyvalue' }], (list) => {
      list[0].name = 'info';
    });

    expect(translateKeyPath(scope, 'data.a.b')).toBe('info.a.b');
  });

  test('keeps the numbers and wildcards', () => {
    const scope = createScope(fields(), (list) => {
      list[1].name = 'items';
    });

    expect(translateKeyPath(scope, 'list.0.x')).toBe('items.0.x');
    expect(translateKeyPath(scope, 'list.*.x')).toBe('items.*.x');
  });

  test('doesn’t follow a field moved elsewhere unless the path is plain', () => {
    const scope = createScope(fields(), (list) => {
      list[2].fields.push(list[1].fields.pop());
      list.unshift({ name: 'blocks', widget: 'list', types: [{ name: 'a', fields: [] }] });
    });

    expect(translateKeyPath(scope, 'list.x')).toBe('meta.x');
    expect(translateKeyPath(scope, 'list.*.x')).toBeUndefined();
  });

  test('keeps the rest of a reference it can’t follow', () => {
    const scope = createScope(fields(), (list) => {
      list[0].name = 'heading';
      list[3].name = 'refs';
    });

    expect(translateKeyPath(scope, 'title.@name')).toBe('heading.@name');
    expect(translateKeyPath(scope, 'rel.@name')).toBe('refs.@name');
    expect(translateKeyPath(scope, 'rel.@value')).toBe('refs.@value');
    expect(translateKeyPath(scope, 'nope.@name')).toBeUndefined();
  });
});

describe('resolvesKeyPath()', () => {
  test('checks the edited fields', () => {
    const scope = createScope(fields());

    expect(resolvesKeyPath(scope, 'title')).toBe(true);
    expect(resolvesKeyPath(scope, 'nope')).toBe(false);
    expect(resolvesKeyPath(scope, 'nope.@name')).toBe(false);
    expect(resolvesKeyPath(scope, 'rel.@slug')).toBe(true);
    expect(resolvesKeyPath(scope, 'rel.@name')).toBe(false);
    expect(resolvesKeyPath(scope, 'title.@name')).toBe(false);
  });
});
