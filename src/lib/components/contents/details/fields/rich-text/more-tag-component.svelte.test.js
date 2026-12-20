import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import MoreTagComponent from './more-tag-component.svelte';

/** @type {HTMLElement[]} */
const textboxes = [];

/**
 * Render the divider within a rich text editor textbox, the way the editor does.
 * @param {object} [options] Options.
 * @param {boolean} [options.readonly] Whether the textbox is read-only.
 * @returns {Promise<{ onChange: any, component: any }>} Handler and component.
 */
const renderComponent = async ({ readonly = false } = {}) => {
  const textbox = document.createElement('div');

  textbox.setAttribute('role', 'textbox');
  textbox.setAttribute('contenteditable', 'true');
  textbox.setAttribute('aria-readonly', String(readonly));
  document.body.appendChild(textbox);
  textboxes.push(textbox);

  const onChange = vi.fn();

  const { component } = await render(MoreTagComponent, {
    target: textbox,
    props: /** @type {any} */ ({ componentName: 'more', label: 'More Tag', onChange }),
  });

  return { onChange, component };
};

/**
 * Press a key on the divider. The event is dispatched rather than typed with `userEvent`, which can
 * time out on a busy machine.
 * @param {HTMLElement} element Divider.
 * @param {string} key Key.
 */
const pressKey = (element, key) => {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
};

afterEach(() => {
  textboxes.splice(0).forEach((textbox) => textbox.remove());
});

describe('MoreTagComponent', () => {
  test('is a focusable divider outside the editable text', async () => {
    const { component } = await renderComponent();
    const divider = page.getByRole('group', { name: 'More Tag' });

    await expect.element(divider).toHaveAttribute('contenteditable', 'false');
    await expect.element(divider).toHaveAttribute('data-component-name', 'more');
    await expect.element(divider).toHaveAttribute('tabindex', '0');
    await expect.element(divider).toHaveTextContent('more');
    expect(component.getElement()).toBe(divider.element());
  });

  test.each(['Backspace', 'Delete'])('asks to be removed with %s', async (key) => {
    const { onChange, component } = await renderComponent();

    pressKey(component.getElement(), key);

    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0][0].type).toBe('remove');
  });

  test('isn’t removed in a read-only editor', async () => {
    const { onChange, component } = await renderComponent({ readonly: true });

    // The state is read from the textbox on the next frame
    await new Promise((resolve) => {
      window.requestAnimationFrame(() => {
        resolve(undefined);
      });
    });
    pressKey(component.getElement(), 'Backspace');

    expect(onChange).not.toHaveBeenCalled();
  });
});
