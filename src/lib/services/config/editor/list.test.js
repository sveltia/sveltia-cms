import { describe, expect, test } from 'vitest';

import { getIndexAfterMove, moveListItemBy, moveListItemTo } from './list';

describe('moveListItemBy()', () => {
  test('moves an item up or down by one', () => {
    const list = ['a', 'b', 'c'];

    expect(moveListItemBy(list, 0, 1)).toBe(1);
    expect(list).toEqual(['b', 'a', 'c']);
    expect(moveListItemBy(list, 2, -1)).toBe(1);
    expect(list).toEqual(['b', 'c', 'a']);
  });

  test('leaves an item at either end, or a missing list, as it is', () => {
    const list = ['a', 'b'];

    expect(moveListItemBy(list, 0, -1)).toBe(0);
    expect(moveListItemBy(list, 1, 1)).toBe(1);
    expect(list).toEqual(['a', 'b']);
    expect(moveListItemBy(undefined, 0, 1)).toBe(0);
  });
});

describe('moveListItemTo()', () => {
  test('moves an item to another position in place', () => {
    const list = ['a', 'b', 'c', 'd'];

    moveListItemTo(list, 0, 2);
    expect(list).toEqual(['b', 'c', 'a', 'd']);
    moveListItemTo(list, 3, 0);
    expect(list).toEqual(['d', 'b', 'c', 'a']);
  });
});

describe('getIndexAfterMove()', () => {
  test.each([
    [0, 2],
    [2, 0],
    [1, 2],
    [1, 1],
  ])('follows every item when one is moved from %i to %i', (from, to) => {
    const items = ['a', 'b', 'c', 'd'];
    const list = [...items];

    moveListItemTo(list, from, to);
    expect(items.map((_item, index) => getIndexAfterMove(index, from, to))).toEqual(
      items.map((item) => list.indexOf(item)),
    );
  });

  test('keeps no selection', () => {
    expect(getIndexAfterMove(-1, 2, 0)).toBe(-1);
  });
});
