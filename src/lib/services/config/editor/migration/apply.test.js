import { describe, expect, test } from 'vitest';

import { applyChanges, buildChangeTree, moveKeyPaths } from './apply';

/**
 * Create a change.
 * @param {string} type Type.
 * @param {string} key Property name.
 * @param {Record<string, any>} [props] Other properties.
 * @returns {any} Change.
 */
const change = (type, key, props = {}) => ({
  id: `${type}:${key}`,
  type,
  key,
  collectionName: 'posts',
  path: [],
  label: key,
  ...props,
});

/**
 * @param key
 * @param newKey
 * @param props
 */
/**
 * Create a `rename` change.
 * @param {string} key Current name.
 * @param {string} newKey New name.
 * @param {Record<string, any>} [props] Other properties.
 * @returns {any} Change.
 */
const rename = (key, newKey, props = {}) => change('rename', key, { newKey, ...props });
/**
 * Create a `remove` change.
 * @param {string} key Property name.
 * @param {Record<string, any>} [props] Other properties.
 * @returns {any} Change.
 */
const remove = (key, props = {}) => change('remove', key, props);
/**
 * Give the value of a `fill` change.
 * @param {any} c Change.
 * @returns {{ value: any } | undefined} Value.
 */
const getFillValue = (c) => (c.key === 'none' ? undefined : { value: c.key.toUpperCase() });

describe('buildChangeTree()', () => {
  test('shares the nodes of the same step', () => {
    const path = [{ key: 'a', kind: /** @type {const} */ ('object') }];
    const tree = buildChangeTree([remove('x', { path }), remove('y', { path })]);

    expect(tree.children.size).toBe(1);
    expect([...tree.children.values()][0].changes).toHaveLength(2);
  });
});

describe('applyChanges()', () => {
  test('renames and removes, keeping the position of the keys', () => {
    const content = { a: 1, b: 2, c: 3 };
    const result = applyChanges({ content, changes: [rename('a', 'x'), remove('b')] });

    expect(Object.entries(result.content)).toEqual([
      ['x', 1],
      ['c', 3],
    ]);
    expect(result.changed).toBe(true);
    expect(result.conflict).toBe(false);
    expect(result.moves).toEqual([
      { from: ['a'], to: ['x'] },
      { from: ['b'], to: null },
    ]);
    expect(content).toEqual({ a: 1, b: 2, c: 3 });
  });

  test('leaves the content given if nothing applies', () => {
    const content = { a: 1 };

    const result = applyChanges({
      content,
      changes: [
        rename('x', 'y'),
        remove('z'),
        rename('a', 'a'),
        change('rename', 'a'),
        change('rename_type', 'a', { typeName: 'other', newKey: 'new' }),
        change('fill', 'b'),
      ],
    });

    expect(result.content).toBe(content);
    expect(result.changed).toBe(false);
  });

  test('can swap and chain names', () => {
    expect(
      applyChanges({ content: { a: 1, b: 2 }, changes: [rename('a', 'b'), rename('b', 'a')] })
        .content,
    ).toEqual({ b: 1, a: 2 });

    expect(
      applyChanges({ content: { a: 1, b: 2 }, changes: [rename('a', 'b'), rename('b', 'c')] })
        .content,
    ).toEqual({ b: 1, c: 2 });
  });

  test('reports a conflict rather than overwriting a value', () => {
    const occupied = { a: 1, b: 2 };
    const result = applyChanges({ content: occupied, changes: [rename('a', 'b')] });

    expect(result.conflict).toBe(true);
    expect(result.content).toBe(occupied);

    expect(
      applyChanges({ content: { a: 1, b: 2 }, changes: [rename('a', 'c'), rename('b', 'c')] })
        .conflict,
    ).toBe(true);
  });

  test('takes the place of an empty value or a removed one', () => {
    ['', null, [], {}].forEach((blank) => {
      const result = applyChanges({ content: { a: 1, b: blank }, changes: [rename('a', 'b')] });

      expect(result.content).toEqual({ b: 1 });
      expect(result.conflict).toBe(false);
      expect(result.moves).toContainEqual({ from: ['b'], to: null });
    });

    expect(
      applyChanges({ content: { a: 1, b: 2 }, changes: [rename('a', 'b'), remove('b')] }).content,
    ).toEqual({ b: 1 });
  });

  test('follows a renamed parent and child', () => {
    const path = [{ key: 'meta', kind: /** @type {const} */ ('object') }];

    const result = applyChanges({
      content: { meta: { name: 'n' } },
      changes: [rename('meta', 'info'), rename('name', 'title', { path })],
    });

    expect(result.content).toEqual({ info: { title: 'n' } });
    expect(result.moves).toEqual(
      expect.arrayContaining([
        { from: ['meta'], to: ['info'] },
        { from: ['meta', 'name'], to: ['info', 'title'] },
      ]),
    );
  });

  test('walks lists and maps, limited to a variable type', () => {
    const list = [
      { key: 'blocks', kind: /** @type {const} */ ('list'), typeKey: 'type', typeName: 'image' },
    ];

    const map = [{ key: 'links', kind: /** @type {const} */ ('map') }];

    const content = {
      blocks: [{ type: 'image', src: 'a' }, { type: 'text', src: 'b' }, 'x'],
      links: { one: { url: 1 }, two: { url: 2 } },
    };

    const result = applyChanges({
      content,
      changes: [rename('src', 'url', { path: list }), rename('url', 'href', { path: map })],
    });

    expect(result.content).toEqual({
      blocks: [{ type: 'image', url: 'a' }, { type: 'text', src: 'b' }, 'x'],
      links: { one: { href: 1 }, two: { href: 2 } },
    });
    expect(result.content.blocks[1]).toBe(content.blocks[1]);
  });

  test('accepts a list stored where a map is expected and ignores other shapes', () => {
    const map = [{ key: 'links', kind: /** @type {const} */ ('map') }];
    const object = [{ key: 'meta', kind: /** @type {const} */ ('object') }];
    const list = [{ key: 'items', kind: /** @type {const} */ ('list') }];

    const changes = [
      rename('a', 'b', { path: map }),
      rename('a', 'b', { path: object }),
      rename('a', 'b', { path: list }),
    ];

    expect(applyChanges({ content: { links: [{ a: 1 }] }, changes }).content).toEqual({
      links: [{ b: 1 }],
    });

    [
      { meta: 'text', links: null, items: { a: 1 } },
      { meta: [{ a: 1 }], items: ['a'] },
      { links: { one: 'text' } },
    ].forEach((content) => {
      expect(applyChanges({ content, changes }).content).toBe(content);
    });

    expect(applyChanges({ content: 'text', changes: [remove('a')] }).content).toBe('text');
    expect(applyChanges({ content: null, changes: [remove('a')] }).content).toBeNull();
  });

  test('applies only to the objects of the type', () => {
    const path = [
      { key: 'meta', kind: /** @type {const} */ ('object'), typeKey: 'type', typeName: 'a' },
    ];

    const content = { meta: { type: 'b', x: 1 } };

    expect(applyChanges({ content, changes: [remove('x', { path })] }).content).toBe(content);
    expect(
      applyChanges({ content: { meta: { type: 'a', x: 1 } }, changes: [remove('x', { path })] })
        .content,
    ).toEqual({ meta: { type: 'a' } });
  });

  test('handles a list or map that is the content itself', () => {
    const list = [{ key: '', kind: /** @type {const} */ ('list'), root: true }];
    const map = [{ key: '', kind: /** @type {const} */ ('map'), root: true }];

    expect(
      applyChanges({ content: [{ a: 1 }], changes: [rename('a', 'b', { path: list })] }).content,
    ).toEqual([{ b: 1 }]);
    expect(
      applyChanges({ content: { k: { a: 1 } }, changes: [rename('a', 'b', { path: map })] })
        .content,
    ).toEqual({ k: { b: 1 } });
  });

  test('renames variable types, including a swap', () => {
    const path = [{ key: 'blocks', kind: /** @type {const} */ ('list') }];

    const result = applyChanges({
      content: { blocks: [{ type: 'a' }, { type: 'b' }, { type: 'c' }] },
      changes: [
        change('rename_type', 'type', { path, typeName: 'a', newKey: 'b' }),
        change('rename_type', 'type', { path, typeName: 'b', newKey: 'a' }),
      ],
    });

    expect(result.content.blocks).toEqual([{ type: 'b' }, { type: 'a' }, { type: 'c' }]);
    expect(result.changed).toBe(true);
  });

  test('adds missing properties where the fields are', () => {
    const siblingKeys = ['first', 'a', 'mid', 'b', 'last'];

    const result = applyChanges({
      content: { a: 1, b: 2 },
      changes: ['last', 'first', 'mid'].map((key) => change('fill', key, { siblingKeys })),
      getFillValue,
    });

    expect(Object.keys(result.content)).toEqual(siblingKeys);
    expect(result.filled.map(({ path }) => path)).toEqual([['first'], ['mid'], ['last']]);
  });

  test('adds at the end without a known sibling', () => {
    const result = applyChanges({
      content: { z: 1 },
      changes: [change('fill', 'a'), change('fill', 'b', { siblingKeys: ['q', 'b'] })],
      getFillValue,
    });

    expect(Object.keys(result.content)).toEqual(['z', 'a', 'b']);
  });

  test('doesn’t add a property that is there, even empty, or without a value', () => {
    const content = { a: '' };

    const result = applyChanges({
      content,
      changes: [change('fill', 'a'), change('fill', 'none')],
      getFillValue,
    });

    expect(result.content).toBe(content);
    expect(applyChanges({ content, changes: [change('fill', 'b')] }).content).toBe(content);
  });

  test('fills a key that has been moved away', () => {
    const result = applyChanges({
      content: { a: 1 },
      changes: [rename('a', 'b'), change('fill', 'a', { siblingKeys: ['a', 'b'] })],
      getFillValue,
    });

    expect(result.content).toEqual({ a: 'A', b: 1 });
  });

  test('leaves the skipped properties alone', () => {
    const content = { a: 1, fr: { a: 2 } };

    expect(
      applyChanges({ content, changes: [rename('a', 'b'), remove('fr')], skipKeys: ['fr'] })
        .content,
    ).toEqual({ b: 1, fr: { a: 2 } });
  });

  test('prefixes the moves and keeps class instances and special keys', () => {
    const date = new Date(0);
    const content = JSON.parse('{ "__proto__": { "x": 1 }, "a": 1 }');

    content.date = date;

    const result = applyChanges({ content, changes: [rename('a', 'b')], basePath: ['fr'] });

    expect(Object.keys(result.content)).toEqual(['__proto__', 'b', 'date']);
    expect(Object.getPrototypeOf(result.content)).toBe(Object.prototype);
    expect(result.content.date).toBe(date);
    expect(result.moves).toEqual([{ from: ['fr', 'a'], to: ['fr', 'b'] }]);
  });
});

describe('moveKeyPaths()', () => {
  test('moves, drops and keeps key paths, the deepest move winning', () => {
    const moves = [
      { from: ['a'], to: ['x'] },
      { from: ['a', 'b.c'], to: ['x', 'd'] },
      { from: ['gone'], to: null },
    ];

    expect(moveKeyPaths({ a: 1, 'a.b\\.c': 2, 'a.e.0': 3, 'gone.f': 4, ab: 5 }, moves)).toEqual({
      x: 1,
      'x.d': 2,
      'x.e.0': 3,
      ab: 5,
    });
  });

  test('handles thousands of moves', () => {
    const indexes = Array.from({ length: 20000 }, (_, index) => String(index));
    const moves = indexes.map((index) => ({ from: [index, 'a'], to: [index, 'b'] }));
    const map = Object.fromEntries(indexes.map((index) => [`${index}.a`, index]));

    expect(moveKeyPaths(map, moves)).toEqual(
      Object.fromEntries(indexes.map((index) => [`${index}.b`, index])),
    );
  });

  test('can join the segments another way', () => {
    expect(moveKeyPaths({ 'a.b': 1 }, [{ from: ['a'], to: ['c'] }], (s) => s.join('.'))).toEqual({
      'c.b': 1,
    });
  });
});
