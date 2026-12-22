import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import RevisionNavigation from './revision-navigation.svelte';

/**
 * Render the navigation, with the state it changes.
 * @param {object} [state] State to override.
 * @returns {Promise<{ lastIndex: number, index: number, values: [number, number], compareTwo:
 * boolean, showUnchanged: boolean }>} Props, updated by the component.
 */
const renderNavigation = async (state = {}) => {
  const props = $state({
    lastIndex: 3,
    index: 2,
    previousIndex: 1,
    values: /** @type {[number, number]} */ ([0, 0]),
    compareTwo: false,
    showUnchanged: false,
    ...state,
  });

  await render(RevisionNavigation, props);

  return props;
};

describe('RevisionNavigation', () => {
  test('moves to the previous and next revisions up to each end', async () => {
    const props = await renderNavigation();
    const previous = page.getByRole('button', { name: 'Previous' });
    const next = page.getByRole('button', { name: 'Next' });

    await next.click();
    await expect.element(next).toBeDisabled();
    expect(props.index).toBe(3);

    await previous.click();
    await previous.click();
    await previous.click();
    await expect.element(previous).toBeDisabled();
    expect(props.index).toBe(0);
  });

  test('keeps the revisions shown when switching to comparing any two and back', async () => {
    const props = await renderNavigation();
    const compareTwo = page.getByRole('switch', { name: 'Compare any two revisions' });

    await compareTwo.click();
    await expect.element(page.getByRole('slider', { name: 'From' })).toBeInTheDocument();
    expect(props.compareTwo).toBe(true);
    expect(props.values).toEqual([1, 2]);

    props.values = [0, 1];
    await compareTwo.click();
    await expect.element(page.getByRole('button', { name: 'Next' })).toBeVisible();
    expect(props.compareTwo).toBe(false);
    expect(props.index).toBe(1);
  });

  test('takes the revision compared with when switching to comparing any two', async () => {
    const props = await renderNavigation({ previousIndex: 0 });

    await page.getByRole('switch', { name: 'Compare any two revisions' }).click();
    await expect.poll(() => props.values).toEqual([0, 2]);
  });

  test('only offers the unchanged fields for a single revision', async () => {
    const props = await renderNavigation({ lastIndex: 0, index: 0 });

    await page.getByRole('switch', { name: 'Show unchanged fields' }).click();
    await expect.poll(() => props.showUnchanged).toBe(true);
    expect(page.getByRole('switch').elements()).toHaveLength(1);
    expect(page.getByRole('slider').query()).toBeNull();
  });
});
