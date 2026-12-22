import { createRawSnippet } from 'svelte';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import WorkflowTray from './workflow-tray.svelte';

const children = createRawSnippet(() => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  render: () => '<div role="listitem">Card</div>',
}));

const props = { title: 'Deploying', id: 'deploying-title', children };

/**
 * Render the tray in a box with the column count the board sets on itself.
 * @param {Record<string, any>} [extraProps] Properties besides the required ones.
 * @returns {Promise<{ tray: HTMLElement, list: HTMLElement }>} Elements.
 */
const renderTray = async (extraProps = {}) => {
  const { container } = await render(WorkflowTray, { ...props, ...extraProps });

  container.style.setProperty('--column-count', '3');
  container.style.width = '1000px';

  return {
    tray: /** @type {HTMLElement} */ (container.querySelector('.tray')),
    list: /** @type {HTMLElement} */ (page.getByRole('list').element()),
  };
};

/**
 * Count the columns of the grid of the given element.
 * @param {HTMLElement} element Element.
 * @returns {number} Number of tracks.
 */
const countTracks = (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length;

describe('WorkflowTray', () => {
  test('names the group and the list by the title', async () => {
    await page.viewport(1200, 800);
    await render(WorkflowTray, props);

    const group = page.getByRole('group', { name: 'Deploying' });

    await expect.element(group).toHaveAttribute('aria-labelledby', 'deploying-title');
    await expect.element(group.getByRole('list', { name: 'Deploying' })).toBeVisible();
    await expect.element(group.getByRole('listitem')).toHaveTextContent('Card');
    expect(document.getElementById('deploying-title')?.textContent).toBe('Deploying');
  });

  test('has as many tracks as the board has columns', async () => {
    await page.viewport(1200, 800);

    const { tray, list } = await renderTray();

    expect(getComputedStyle(list).display).toBe('grid');
    expect(countTracks(list)).toBe(3);
    expect(getComputedStyle(tray).borderBlockStartWidth).toBe('1px');
    expect(getComputedStyle(tray).borderBlockEndWidth).toBe('0px');
  });

  test('fills the width with cards when the board has a single column', async () => {
    await page.viewport(1200, 800);

    const { list } = await renderTray({ single: true });

    expect(getComputedStyle(list).display).toBe('grid');
    expect(getComputedStyle(list).alignContent).toBe('start');
    // As many tracks of at least 320px as the list has room for, within its padding and gaps
    expect(countTracks(list)).toBe(Math.floor((list.clientWidth - 16 + 8) / (320 + 8)));
  });

  test.for([false, true])(
    'gives each change set a whole row, with a single column: %s',
    async (single) => {
      await page.viewport(1200, 800);

      const { list } = await renderTray({ changeSets: true, single });

      expect(countTracks(list)).toBe(1);
    },
  );

  test('puts the border below a tray above the columns', async () => {
    await page.viewport(1200, 800);

    const { tray } = await renderTray({ top: true });

    expect(getComputedStyle(tray).borderBlockStartWidth).toBe('0px');
    expect(getComputedStyle(tray).borderBlockEndWidth).toBe('1px');
  });
});
