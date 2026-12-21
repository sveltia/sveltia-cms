// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  handleComponentBlockKeyDown,
  handleComponentPlaceholderKeyDown,
} from '$lib/services/contents/fields/rich-text/components/keyboard';

// The primary modifier, which is Command on macOS and Ctrl elsewhere
const accel = navigator.platform.startsWith('Mac') ? { metaKey: true } : { ctrlKey: true };

describe('handleComponentBlockKeyDown', () => {
  /** @type {HTMLElement} */
  let wrapper;
  /** @type {HTMLElement} */
  let nestedEditor;
  let readonly = false;
  const onRemove = vi.fn();

  beforeEach(() => {
    document.body.innerHTML = `
      <div contenteditable="true">
        <div id="wrapper" contenteditable="false" tabindex="0">
          <input id="input">
          <button id="button" type="button"></button>
          <textarea id="textarea"></textarea>
          <span id="label" tabindex="0"></span>
          <div id="nested" contenteditable="true"><p id="paragraph"></p></div>
        </div>
      </div>
    `;
    wrapper = /** @type {HTMLElement} */ (document.getElementById('wrapper'));
    nestedEditor = /** @type {HTMLElement} */ (document.getElementById('nested'));
    readonly = false;
    wrapper.addEventListener('keydown', (event) =>
      handleComponentBlockKeyDown(event, { wrapper, readonly, onRemove }),
    );
  });

  /**
   * Dispatch a `keydown` event on the given element.
   * @param {string} id ID of the target element.
   * @param {string} key Key.
   * @param {KeyboardEventInit} [modifiers] Modifier keys held.
   * @returns {{ event: KeyboardEvent, bubbled: boolean }} Event, and whether it reached the
   * document.
   */
  const press = (id, key, modifiers = {}) => {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...modifiers,
    });

    let bubbled = false;

    /**
     * Record that the event reached the document.
     */
    const listener = () => {
      bubbled = true;
    };

    document.addEventListener('keydown', listener);
    /** @type {HTMLElement} */ (document.getElementById(id)).dispatchEvent(event);
    document.removeEventListener('keydown', listener);

    return { event, bubbled };
  };

  test('leaves a key pressed in a nested rich text editor alone', () => {
    const { event, bubbled } = press('paragraph', 'a');

    expect(nestedEditor.contains(/** @type {Node} */ (event.target))).toBe(true);
    expect(bubbled).toBe(true);
    expect(event.defaultPrevented).toBe(false);
  });

  test.each(['input', 'button', 'textarea'])('lets the %s control handle a key', (id) => {
    const { event, bubbled } = press(id, 'a');

    expect(bubbled).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  test('keeps a key pressed elsewhere in the block from editing the outer editor', () => {
    const { event, bubbled } = press('label', 'a');

    expect(bubbled).toBe(false);
    expect(event.defaultPrevented).toBe(true);
  });

  test('leaves Escape alone, which can close the entry editor', () => {
    const { event, bubbled } = press('input', 'Escape');

    expect(bubbled).toBe(true);
    expect(event.defaultPrevented).toBe(false);
  });

  test.each(['wrapper', 'label', 'input'])('lets Accel+S reach the app from the %s', (id) => {
    const { event, bubbled } = press(id, 's', accel);

    expect(bubbled).toBe(true);
    expect(event.defaultPrevented).toBe(false);
  });

  test.each([{ ctrlKey: true }, { metaKey: true }])(
    'leaves a browser shortcut with %o to the browser',
    (modifier) => {
      const { event, bubbled } = press('wrapper', 'f', modifier);

      expect(bubbled).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    },
  );

  test.each(['a', 'b', 'c', 'i', 'u', 'v', 'x', 'y', 'z'])(
    'keeps Accel+%s from acting on the outer editor',
    (key) => {
      const { event, bubbled } = press('wrapper', key, accel);

      expect(bubbled).toBe(false);
      expect(event.defaultPrevented).toBe(true);
    },
  );

  test.each(['z', 'v'])('keeps Accel+Shift+%s from acting on the outer editor', (key) => {
    const { event } = press('wrapper', key, { ...accel, shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
  });

  test.each([
    ['Insert', { ctrlKey: true }],
    ['v', { metaKey: true, altKey: true, shiftKey: true }],
  ])('keeps the other clipboard shortcut with %s from the outer editor', (key, modifiers) => {
    const { event } = press('wrapper', key, modifiers);

    expect(event.defaultPrevented).toBe(true);
  });

  test('lets a text field handle an editing shortcut', () => {
    const { event, bubbled } = press('input', 'a', accel);

    expect(bubbled).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  test('lets Tab move the focus', () => {
    const { event, bubbled } = press('label', 'Tab');

    expect(bubbled).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  test('removes the block with Backspace pressed on the block itself', () => {
    const { event } = press('wrapper', 'Backspace');

    expect(event.defaultPrevented).toBe(true);
    expect(onRemove).toHaveBeenCalledOnce();
  });

  test('doesn’t remove a read-only block', () => {
    readonly = true;
    press('wrapper', 'Backspace');

    expect(onRemove).not.toHaveBeenCalled();
  });

  test('doesn’t remove the block with Backspace pressed in a control or another key', () => {
    press('input', 'Backspace');
    press('wrapper', 'Delete');

    expect(onRemove).not.toHaveBeenCalled();
  });

  test('removes the block with any of the given keys', () => {
    const remove = vi.fn();
    const event = new KeyboardEvent('keydown', { key: 'Delete' });

    Object.defineProperty(event, 'target', { value: wrapper });
    handleComponentBlockKeyDown(event, {
      wrapper,
      readonly: false,
      onRemove: remove,
      removeKeys: ['Backspace', 'Delete'],
    });

    expect(remove).toHaveBeenCalledOnce();
  });
});

describe('handleComponentPlaceholderKeyDown', () => {
  const onOpen = vi.fn();
  const onRemove = vi.fn();

  /**
   * Handle a `keydown` event.
   * @param {string} key Key.
   * @param {object} [options] Options.
   * @param {boolean} [options.readonly] Whether the component is read-only.
   * @param {KeyboardEventInit} [options.modifiers] Modifier keys held.
   * @param {string[]} [options.removeKeys] Keys that remove the component.
   * @returns {KeyboardEvent} Event.
   */
  const press = (key, { readonly = false, modifiers = {}, removeKeys = undefined } = {}) => {
    const event = new KeyboardEvent('keydown', { key, cancelable: true, ...modifiers });

    vi.spyOn(event, 'stopPropagation');

    handleComponentPlaceholderKeyDown(event, { readonly, onOpen, onRemove, removeKeys });

    return event;
  };

  test.each(['Enter', ' '])('opens the dialog with “%s”', (key) => {
    const event = press(key);

    expect(event.defaultPrevented).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onRemove).not.toHaveBeenCalled();
  });

  test('removes the component with Backspace', () => {
    const event = press('Backspace');

    expect(event.defaultPrevented).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(onRemove).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  test('removes the component with the given keys only', () => {
    const removeKeys = ['Backspace', 'Delete'];
    const event = press('Delete', { removeKeys });

    expect(event.defaultPrevented).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(onRemove).toHaveBeenCalledOnce();

    press('Delete');
    expect(onRemove).toHaveBeenCalledOnce();
  });

  test('doesn’t remove a read-only component', () => {
    expect(press('Backspace', { readonly: true }).defaultPrevented).toBe(true);
    expect(onRemove).not.toHaveBeenCalled();
  });

  test.each(['a', 'b', 'c', 'v', 'x'])('keeps Accel+%s from the outer editor', (key) => {
    const event = press(key, { modifiers: accel });

    expect(event.defaultPrevented).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  test.each(['s', 'z', 'y', 'f'])('lets Accel+%s through', (key) => {
    const event = press(key, { modifiers: accel });

    expect(event.defaultPrevented).toBe(false);
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

  test.each(['Insert', 'Delete'])('keeps Shift+%s from the outer editor', (key) => {
    const event = press(key, { modifiers: { shiftKey: true } });

    expect(event.defaultPrevented).toBe(true);
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  test('leaves other keys alone', () => {
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onRemove).not.toHaveBeenCalled();
  });
});
