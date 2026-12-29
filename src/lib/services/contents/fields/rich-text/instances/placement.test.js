import { describe, expect, test, vi } from 'vitest';

import { applyRewrites } from './placement';

/**
 * @import { Instance } from '$lib/services/contents/fields/rich-text/instances/instances';
 */

/**
 * Find the instances in a text, which are letters in brackets, or HTML elements.
 * @param {string} text Text.
 * @returns {Instance[]} Instances.
 */
const find = (text) =>
  [...text.matchAll(/\[\w+\]|<p>\w+<\/p>/g)].map(
    ({ 0: { length }, index }) =>
      /** @type {any} */ ({ def: { id: 'a' }, index, end: index + length }),
  );

/**
 * Put new texts in place.
 * @param {string} text Text.
 * @param {[number, string][]} rewrites New texts.
 * @param {boolean} [hasHTMLBlocks] Whether the syntax has HTML blocks.
 * @returns {{ text: string, skipped: number[], count: number }} New text, the indexes of the
 * instances left as they are, and how many times the instances have been looked for.
 */
const apply = (text, rewrites, hasHTMLBlocks = true) => {
  const findInstances = vi.fn(find);
  /** @type {number[]} */
  const skipped = [];

  const state = applyRewrites({ text, instances: find(text) }, rewrites, {
    find: findInstances,
    hasHTMLBlocks,
    /**
     * Remember the index.
     * @param {number} index Index of the instance.
     */
    onSkip: (index) => {
      skipped.push(index);
    },
  });

  expect(state.instances).toEqual(find(state.text));

  return { text: state.text, skipped, count: findInstances.mock.calls.length };
};

describe('applyRewrites()', () => {
  test('puts all the new texts in place at once', () => {
    expect(
      apply('x [a] y [b] [c]', [
        [0, '[aaa]'],
        [2, '[cc]'],
      ]),
    ).toEqual({ text: 'x [aaa] y [b] [cc]', skipped: [], count: 1 });
  });

  test('does nothing without new texts', () => {
    expect(apply('x [a]', [])).toEqual({ text: 'x [a]', skipped: [], count: 0 });
  });

  test('leaves out a text that isn’t read as the same instance', () => {
    expect(
      apply('[a] [b] [c]', [
        [0, '[aa]'],
        [1, 'b'],
        [2, '[cc]'],
      ]),
    ).toMatchObject({ text: '[aa] [b] [cc]', skipped: [1] });

    // Two instances instead of one, or one elsewhere
    expect(apply('[a]', [[0, '[a] [a]']])).toMatchObject({ text: '[a]', skipped: [0] });
    expect(apply('[a]', [[0, ' [a]']])).toMatchObject({ text: '[a]', skipped: [0] });
  });

  test('leaves out the texts that take in the text around them in one go', () => {
    /** @type {[number, string][]} */
    const rewrites = [
      [0, '<p>a</p>'],
      [1, '<p>b</p>'],
      [2, '<p>c</p>'],
    ];

    expect(apply('[a]\nx\n\n[b]\n\n[c]\ny', rewrites)).toEqual({
      text: '[a]\nx\n\n<p>b</p>\n\n[c]\ny',
      skipped: [0, 2],
      count: 1,
    });

    // There are no HTML blocks in MDX
    expect(apply('[a]\nx\n\n[b]\n\n[c]\ny', rewrites, false)).toEqual({
      text: '<p>a</p>\nx\n\n<p>b</p>\n\n<p>c</p>\ny',
      skipped: [],
      count: 1,
    });
  });
});
