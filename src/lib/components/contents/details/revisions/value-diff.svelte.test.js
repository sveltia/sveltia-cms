import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import ValueDiff from './value-diff.svelte';

/**
 * @import { DiffRow } from '$lib/services/contents/entry/revisions/diff';
 */

/** @type {DiffRow[]} */
const rows = [
  {
    left: {
      type: 'removed',
      segments: [{ text: 'Hello ' }, { text: 'world', changed: true }],
    },
    right: {
      type: 'added',
      segments: [{ text: 'Hello ' }, { text: 'there', changed: true }],
    },
  },
  {
    left: { type: 'unchanged', segments: [{ text: 'Same' }] },
    right: { type: 'unchanged', segments: [{ text: 'Same' }] },
  },
  {
    left: { type: 'empty', segments: [] },
    right: { type: 'added', segments: [{ text: 'New line', changed: true }] },
  },
];

/**
 * Get the segments of a line, with their element names.
 * @param {Element} line Line.
 * @returns {string[][]} Element names and text.
 */
const getSegments = (line) => [...line.children].map((el) => [el.tagName, el.textContent ?? '']);

describe('ValueDiff', () => {
  test('shows the split diff in a region named after the value', async () => {
    await render(ValueDiff, { label: 'Title', rows, locale: 'fr' });

    const region = page.getByRole('region', { name: 'Title' });

    await expect.element(region).toBeVisible();
    await expect.element(region.getByRole('heading', { level: 4 })).toHaveTextContent('Title');
    expect(region.element().querySelector('h4 bdi')).toHaveTextContent('Title');
    expect(region.element().querySelector('.rows')).toHaveAttribute('lang', 'fr');

    const rowElements = [...region.element().querySelectorAll('.row')];

    expect(rowElements).toHaveLength(3);

    // Each row holds the older side on the left and the newer one on the right
    const lines = rowElements.map((row) =>
      [...row.querySelectorAll('.line')].map((line) =>
        ['unchanged', 'removed', 'added', 'empty'].find((type) => line.classList.contains(type)),
      ),
    );

    expect(lines).toEqual([
      ['removed', 'added'],
      ['unchanged', 'unchanged'],
      ['empty', 'added'],
    ]);

    // The removed words are marked as deleted on the left, the added ones as inserted on the right
    const [first, second, third] = rowElements;
    const [firstLeft, firstRight] = first.querySelectorAll('.line');

    expect(getSegments(firstLeft)).toEqual([
      ['SPAN', 'Hello '],
      ['DEL', 'world'],
    ]);
    expect(getSegments(firstRight)).toEqual([
      ['SPAN', 'Hello '],
      ['INS', 'there'],
    ]);
    expect(second.querySelectorAll('del, ins')).toHaveLength(0);
    expect(second.querySelectorAll('span')).toHaveLength(2);
    expect(third.querySelector('.line.empty')?.childElementCount).toBe(0);
    expect(third.querySelector('.line.added ins')).toHaveTextContent('New line');

    /**
     * Get the background color of an element.
     * @param {Element | null} element Element.
     * @returns {string} Color.
     */
    const getBackground = (element) =>
      getComputedStyle(/** @type {Element} */ (element)).backgroundColor;

    const transparent = 'rgba(0, 0, 0, 0)';

    // The words are only highlighted within a line that’s partly the same
    expect(getBackground(firstLeft.querySelector('del'))).not.toBe(transparent);
    expect(getBackground(firstRight.querySelector('ins'))).not.toBe(transparent);
    expect(getBackground(third.querySelector('ins'))).toBe(transparent);
    expect(getBackground(third.querySelector('.line.added'))).not.toBe(transparent);
  });

  test.each(['_default', 'en_US'])('has no language for the locale `%s`', async (locale) => {
    await render(ValueDiff, { label: 'Title', rows, locale });

    const region = page.getByRole('region', { name: 'Title' });

    await expect.element(region).toBeVisible();
    expect(region.element().querySelector('.rows')).not.toHaveAttribute('lang');
  });

  test('has no language without one', async () => {
    await render(ValueDiff, { label: 'content/posts/hello.md', rows: [] });

    const region = page.getByRole('region', { name: 'content/posts/hello.md' });

    await expect.element(region).toBeVisible();
    expect(region.element().querySelector('.rows')).not.toHaveAttribute('lang');
    expect(region.element().querySelectorAll('.row')).toHaveLength(0);
  });
});
