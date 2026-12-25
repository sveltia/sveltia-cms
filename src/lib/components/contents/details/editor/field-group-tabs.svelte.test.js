import { createRawSnippet } from 'svelte';
import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import FieldGroupTabs from './field-group-tabs.svelte';

const groups = [
  { name: 'content', label: 'Content', hidden: false, readonly: false },
  { name: 'meta', label: 'Metadata', hidden: false, readonly: false },
];

const panel = createRawSnippet(
  /**
   * Render the name of the group of a panel.
   * @param {() => string} name Group name.
   * @param {() => boolean} isFirst Whether the group is the first one.
   * @returns {{ render: () => string }} Snippet.
   */
  (name, isFirst) => ({
    // eslint-disable-next-line jsdoc/require-jsdoc
    render: () => `<p>panel:${name()}:${isFirst()}</p>`,
  }),
);

/**
 * Get the text of the rendered panels, along with whether they’re shown.
 * @param {HTMLElement} container Container.
 * @returns {[string | null, boolean][]} Panels.
 */
const getPanels = (container) =>
  [...container.querySelectorAll('p')].map((p) => [
    p.textContent,
    !(/** @type {HTMLElement} */ (p.parentElement).hidden),
  ]);

describe('FieldGroupTabs', () => {
  test('renders a panel once its tab is selected, then only hides it', async () => {
    const onSelect = vi.fn();

    const { container, rerender } = await render(FieldGroupTabs, {
      groups,
      selectedName: 'content',
      invalidNames: [],
      onSelect,
      panel,
    });

    expect(getPanels(container)).toEqual([['panel:content:true', true]]);
    await page.getByRole('tab', { name: 'Metadata' }).click();
    expect(onSelect).toHaveBeenCalledWith('meta');

    await rerender({ selectedName: 'meta' });
    await expect
      .poll(() => getPanels(container))
      .toEqual([
        ['panel:content:true', false],
        ['panel:meta:false', true],
      ]);
    await expect.element(page.getByRole('tabpanel', { name: 'Metadata' })).toBeInTheDocument();
    // The tabs don’t claim the panels, which the tab list would then take over
    expect(container.querySelector('[role="tab"]')?.hasAttribute('aria-controls')).toBe(false);
  });

  test('marks the groups with an error', async () => {
    await render(FieldGroupTabs, {
      groups,
      selectedName: 'content',
      invalidNames: ['meta'],
      onSelect: vi.fn(),
      panel,
    });

    await expect.element(page.getByRole('tab', { name: /Metadata.+error/i })).toHaveClass('error');
    await expect.element(page.getByRole('tab', { name: 'Content' })).not.toHaveClass('error');
  });

  test('shows no tabs for a single group, or none', async () => {
    const { container } = await render(FieldGroupTabs, {
      groups: [groups[0]],
      selectedName: 'content',
      invalidNames: [],
      onSelect: vi.fn(),
      panel,
    });

    expect(page.getByRole('tab').elements()).toHaveLength(0);
    expect(getPanels(container)).toEqual([['panel:content:true', true]]);
  });

  test('shows the panel without a name if the fields aren’t grouped', async () => {
    const { container } = await render(FieldGroupTabs, {
      groups: [],
      selectedName: undefined,
      invalidNames: [],
      onSelect: vi.fn(),
      panel,
    });

    expect(getPanels(container)).toEqual([['panel::true', true]]);
  });

  test('scrolls a selected tab into view sideways, without scrolling the page', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      name: `g${i}`,
      label: `Field group number ${i}`,
      hidden: false,
      readonly: false,
    }));

    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');

    const { container, rerender } = await render(FieldGroupTabs, {
      groups: many,
      selectedName: 'g0',
      invalidNames: [],
      onSelect: vi.fn(),
      panel,
    });

    container.style.width = '300px';

    const list = /** @type {HTMLElement} */ (container.querySelector('[role="tablist"]'));

    await rerender({ selectedName: 'g7' });
    await expect.poll(() => list.scrollLeft).toBeGreaterThan(0);
    await rerender({ selectedName: 'g0' });
    await expect.poll(() => list.scrollLeft).toBeLessThan(20);
    expect(scrollIntoView).not.toHaveBeenCalled();
    scrollIntoView.mockRestore();
  });
});
