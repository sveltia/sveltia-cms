import { describe, expect, test } from 'vitest';

import { isBroken } from './write';

/**
 * @import { Instance } from './instances';
 */

const DEF = { id: 'pair', label: 'Pair', fields: [], pattern: /\{\{(\w+)\|(\w+)\}\}/ };

/**
 * Check if rewriting the instance in the given value breaks it.
 * @param {string} value Value with `{{x|y}}`.
 * @returns {boolean} Result.
 */
const check = (value) => {
  const index = value.indexOf('{{');
  const instance = { def: DEF, index, end: index + '{{x|y}}'.length };

  return isBroken(value, /** @type {Instance} */ (/** @type {unknown} */ (instance)), '{{x|z}}');
};

describe('isBroken()', () => {
  test('refuses a pipe in a table', () => {
    expect(check('a | b\n--- | ---\n{{x|y}} | 2')).toBe(true);
  });

  test('allows a pipe in a paragraph above a table', () => {
    expect(check('para {{x|y}}\nmore\na | b\n--- | ---\n1 | 2')).toBe(false);
  });

  test('allows a pipe after a table in a blockquote', () => {
    expect(check('> | a | b |\n> |---|---|\n>\n> text {{x|y}}')).toBe(false);
  });
});
