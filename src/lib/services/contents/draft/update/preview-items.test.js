import { describe, expect, it } from 'vitest';

import { getChangedListKeyPaths, keepItemProps, matchItems } from './preview-items';

const [a, b, c] = ['A', 'B', 'C'].map((title) => ({ title }));

describe('matchItems()', () => {
  it.each([
    ['the same items', [a, b], [a, b], [0, 1], false],
    ['reordered items', [b, a], [a, b], [1, 0], true],
    ['an item edited in place', [a, c], [a, b], [0, 1], false],
    ['an item edited while moved', [c, a], [a, b], [1, 0], true],
    ['an added item', [c, a, b], [a, b], [undefined, 0, 1], true],
    ['a removed item', [b], [a, b], [1], true],
    ['identical items', [a, a, b], [a, a, b], [0, 1, 2], false],
    ['no items', [], [], [], false],
  ])('matches %s', (_label, items, seenItems, indexes, moved) => {
    expect(matchItems(items, seenItems)).toEqual({ indexes, moved });
  });
});

describe('getChangedListKeyPaths()', () => {
  it('finds the lists whose items are added, removed or moved, at any depth', () => {
    const seen = { x: 1, list: [{ tags: ['a', 'b'] }, { tags: [] }] };

    expect(getChangedListKeyPaths(seen, seen, 'o')).toEqual([]);
    expect(getChangedListKeyPaths({ x: 1 }, seen, 'o')).toEqual(['o.list']);
    expect(getChangedListKeyPaths(null, seen, 'o')).toEqual([]);
    expect(getChangedListKeyPaths({ list: ['a'] }, undefined, 'o')).toEqual(['o.list']);
    expect(
      getChangedListKeyPaths({ list: [{ tags: ['b', 'a'] }, { tags: [] }] }, seen, 'o'),
    ).toEqual(['o.list.0.tags']);
  });
});

describe('keepItemProps()', () => {
  /**
   * Run the function for a List field.
   * @param {any} value New value.
   * @param {any} current Current value.
   * @param {any} seen Current value, as given to the preview.
   * @param {boolean} [isList] Whether each array is the value of a List field.
   * @returns {any} Result.
   */
  const run = (value, current, seen, isList = true) =>
    // eslint-disable-next-line jsdoc/require-jsdoc
    keepItemProps({ value, current, seen, keyPath: 'items', isList: () => isList });

  it('tags the items once they’re moved', () => {
    const current = [{ ...a, __sc_item_id: 'x' }, { ...b }];

    expect(run([b, c, a], current, [a, b])).toEqual([
      { ...b, __sc_item_id: expect.any(String), __sc_item_original_key_path: 'items.1' },
      c,
      { ...a, __sc_item_id: 'x', __sc_item_original_key_path: 'items.0' },
    ]);
    // The current value isn’t modified
    expect(current[1]).toEqual(b);
  });

  it('keeps existing properties without adding any if nothing is moved', () => {
    const current = [{ ...a, __sc_item_id: 'x' }, { ...b }];

    expect(run([c, b], current, [a, b])).toEqual([{ ...c, __sc_item_id: 'x' }, b]);
  });

  it('leaves primitive items and the items of other fields alone', () => {
    expect(run(['b', 'a'], ['a', 'b'], ['a', 'b'])).toEqual(['b', 'a']);
    expect(run([b, a], [a, b], [a, b], false)).toEqual([b, a]);
  });

  it('handles nested values and missing ones', () => {
    expect(run({ list: [b, a], x: 1 }, { list: [a, b] }, { list: [a, b] })).toEqual({
      list: [
        { ...b, __sc_item_id: expect.any(String), __sc_item_original_key_path: 'items.list.1' },
        { ...a, __sc_item_id: expect.any(String), __sc_item_original_key_path: 'items.list.0' },
      ],
      x: 1,
    });
    expect(run({ list: [a] }, { list: [a] }, undefined)).toEqual({ list: [a] });
    expect(run([a], undefined, undefined)).toEqual([a]);
    expect(run(null, [a], [a])).toBeNull();
  });
});
