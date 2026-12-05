import { describe, expect, test } from 'vitest';

import { moveListItemBy, moveListItemTo } from './list';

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
