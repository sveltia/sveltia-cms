import { describe, expect, test } from 'vitest';

import { checkNewName, getTakenNames } from './names';

describe('getTakenNames()', () => {
  test('lists the names of the items, skipping those without one', () => {
    expect(
      getTakenNames([
        [{ name: 'a' }, {}, null],
        [{ name: 'b' }, { name: 1 }],
      ]),
    ).toEqual(new Set(['a', 'b']));
    expect(getTakenNames([])).toEqual(new Set());
    // Properties of an SEO field
    expect(getTakenNames([['title', { name: 'creator' }]])).toEqual(new Set(['title', 'creator']));
  });
});

/**
 * Check if a name has a valid form, which any name but `x` has.
 * @param {string} name Name.
 * @returns {boolean} Result.
 */
const isValid = (name) => name !== 'x';

describe('checkNewName()', () => {
  const rules = { takenNames: new Set(['posts']), isValid };

  test('reports an empty, invalid or taken name', () => {
    expect(checkNewName('', rules)).toBe('empty');
    expect(checkNewName('x', rules)).toBe('invalid');
    expect(checkNewName('posts', rules)).toBe('taken');
    expect(checkNewName('news', rules)).toBeUndefined();
  });
});
