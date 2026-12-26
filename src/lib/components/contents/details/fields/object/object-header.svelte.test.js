import { createRawSnippet } from 'svelte';
import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import ObjectHeader from './object-header.svelte';

/**
 * @import { Snippet } from 'svelte';
 */

/**
 * Create a snippet for the center or end content.
 * @param {string} html HTML of the content.
 * @returns {Snippet} Snippet.
 */
const createContent = (html) =>
  createRawSnippet(() => ({
    // eslint-disable-next-line jsdoc/require-jsdoc
    render: () => html,
  }));

describe('ObjectHeader', () => {
  test('toggles the expanded state', async () => {
    const toggleExpanded = vi.fn();
    const props = $state({ controlId: 'item-1', expanded: false, toggleExpanded });

    await render(ObjectHeader, props);

    const button = page.getByRole('button', { name: 'Expand' });

    await expect.element(button).toHaveAttribute('aria-expanded', 'false');
    await expect.element(button).toHaveAttribute('aria-controls', 'item-1');

    await button.click();

    expect(props.expanded).toBe(true);
    expect(toggleExpanded).toHaveBeenCalledOnce();
    await expect
      .element(page.getByRole('button', { name: 'Collapse' }))
      .toHaveAttribute('aria-expanded', 'true');
  });

  test('shows the item label and the extra content', async () => {
    const centerContent = createContent('<span>Summary</span>');
    const endContent = createContent('<span>Actions</span>');

    const { container } = await render(ObjectHeader, {
      label: 'Author',
      controlId: 'item-1',
      expanded: true,
      centerContent,
      endContent,
    });

    expect(container.querySelector('.type')).toHaveTextContent('Author');
    expect(container.querySelector('.center')).toHaveTextContent('Summary');
    expect(container.querySelector('.end')).toHaveTextContent('Actions');
  });

  test('shows the label without the expander button when not expandable', async () => {
    const { container } = await render(ObjectHeader, {
      label: 'Divider',
      controlId: 'item-1',
      expanded: true,
      expandable: false,
    });

    expect(container.querySelector('.type')).toHaveTextContent('Divider');
    expect(container.querySelector('button')).toBeNull();
  });

  test('shows the position of a list item before its label', async () => {
    const { container } = await render(ObjectHeader, {
      label: 'Hero',
      position: 3,
      controlId: 'item-1',
      expanded: true,
    });

    const button = page.getByRole('button', { name: 'Collapse' });

    await expect.element(button).toBeVisible();
    expect(container.querySelector('button .position')).toHaveTextContent('3');
    expect(container.querySelector('button .type')).toHaveTextContent('Hero');
  });

  test('shows the position without the expander button when not expandable', async () => {
    const { container } = await render(ObjectHeader, {
      position: 1,
      controlId: 'item-1',
      expanded: true,
      expandable: false,
    });

    expect(container.querySelector('.label .position')).toHaveTextContent('1');
    expect(container.querySelector('.type')).toBeNull();
  });

  describe('layout in a narrow container', () => {
    const longLabel = 'Client reviews (shared: the same on every page, edited under Shared blocks)';

    // Stand-ins sized like the drag handle and the four small buttons of a List item
    const centerContent = createContent(
      '<span style="flex: none; width: 28px; height: 24px"></span>',
    );

    const endContent = createContent(
      '<span style="flex: none; width: 112px; height: 24px"></span>',
    );

    /**
     * Render the header in a 320px-wide container. The icon is given the width of its glyph, as the
     * icon font comes from a CDN, and the ligature text shown without it is much wider.
     * @param {Record<string, any>} props Component props.
     * @returns {Promise<(selector: string) => DOMRect>} Function to measure an element.
     */
    const renderNarrow = async (props) => {
      const { container } = await render(ObjectHeader, {
        controlId: 'item-1',
        expanded: true,
        ...props,
      });

      container.style.width = '320px';

      if (props.expandable !== false) {
        const icon = /** @type {HTMLElement} */ (container.querySelector('.icon'));

        icon.style.width = '18px';
        icon.style.overflow = 'hidden';
      }

      return (selector) =>
        /** @type {Element} */ (container.querySelector(selector)).getBoundingClientRect();
    };

    /**
     * Assert that an element is within the box of another, allowing for subpixel rounding.
     * @param {DOMRect} inner Inner box.
     * @param {DOMRect} outer Outer box.
     */
    const expectInside = (inner, outer) => {
      expect(inner.left).toBeGreaterThanOrEqual(outer.left - 0.5);
      expect(inner.right).toBeLessThanOrEqual(outer.right + 0.5);
      expect(inner.top).toBeGreaterThanOrEqual(outer.top - 0.5);
      expect(inner.bottom).toBeLessThanOrEqual(outer.bottom + 0.5);
    };

    describe.each([
      { expandable: true, box: 'button' },
      { expandable: false, box: '.label' },
    ])('expandable: $expandable', ({ expandable, box }) => {
      test.each([
        ['a long label', longLabel],
        ['a long unbroken word', 'a'.repeat(80)],
      ])('wraps %s within the header', async (_name, label) => {
        const rect = await renderNarrow({
          label,
          position: 2,
          expandable,
          centerContent,
          endContent,
        });

        const header = rect('.header');

        expect(header.width).toBe(320);
        expect(header.height).toBeGreaterThan(28);

        [box, '.type', '.position', '.center > span', '.end > span'].forEach((selector) => {
          expectInside(rect(selector), header);
        });

        expectInside(rect('.type'), rect('.start'));
        expect(rect('.start').right).toBeLessThanOrEqual(rect('.center').left);
        expect(rect('.center').right).toBeLessThanOrEqual(rect('.end').left);
        // The end column gives way down to its content before the label wraps
        expect(rect('.end').width).toBeCloseTo(112, 0);
      });

      test('keeps the columns and height for a short label', async () => {
        const rect = await renderNarrow({
          label: 'Hero',
          position: 2,
          expandable,
          centerContent,
          endContent,
        });

        const header = rect('.header');
        const center = rect('.center > span');

        expect(header.height).toBe(28);
        // 40/20/40 of the width left by the two 8px gaps
        expect(rect('.start').width).toBeCloseTo(121.6, 0);
        expect(rect('.center').width).toBeCloseTo(60.8, 0);
        expect(rect('.end').width).toBeCloseTo(121.6, 0);
        expect(center.left + center.width / 2).toBeCloseTo(header.left + 160, 0);
      });

      test('uses the full width for a long label without other content', async () => {
        const rect = await renderNarrow({ label: longLabel, expandable });
        const header = rect('.header');

        expect(header.height).toBeGreaterThan(28);
        expect(rect('.start').width).toBeCloseTo(320, 0);
        expectInside(rect(box), header);
        expectInside(rect('.type'), header);
      });
    });

    test('stretches the expander button without a label or other content', async () => {
      const rect = await renderNarrow({});

      expect(rect('.header').height).toBe(28);
      // The button has a 2px margin for the focus ring
      expect(rect('button').width).toBeCloseTo(316, 0);
      expect(rect('button').height).toBe(24);
    });

    test('keeps the expander button square without a label', async () => {
      const rect = await renderNarrow({ centerContent, endContent });
      const button = rect('button');

      expect(rect('.header').height).toBe(28);
      expect(button.width).toBe(button.height);
    });
  });
});
