// @vitest-environment happy-dom
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  attachPreviewFullscreen,
  exitPreviewFullscreen,
  exitPreviewFullscreenFromPage,
  fullscreenPaneId,
  handlePreviewFullscreenEscape,
  isPreviewFullscreenAvailable,
  POINTER_REST_TIME,
  togglePreviewFullscreen,
} from '$lib/services/contents/editor/preview-fullscreen.svelte';
import { env } from '$lib/services/user/env.svelte';
import { createRawState } from '$lib/services/utils/state.svelte';

vi.mock('$lib/services/user/env.svelte', () => ({ env: {} }));

/**
 * Create a `keydown` event.
 * @param {string} key Key.
 * @param {KeyboardEventInit} [init] Other properties.
 * @returns {KeyboardEvent} Event.
 */
const createKeyEvent = (key, init = {}) =>
  new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });

describe('preview fullscreen', () => {
  /** @type {any} */
  const draft = { currentLocales: { en: true, fr: false } };

  beforeEach(() => {
    env.isSmallScreen = false;
    exitPreviewFullscreen();
  });

  test('is available for the preview of an enabled locale on a large screen', () => {
    expect(isPreviewFullscreenAvailable(draft, { mode: 'preview', locale: 'en' })).toBe(true);
    expect(isPreviewFullscreenAvailable(draft, { mode: 'edit', locale: 'en' })).toBe(false);
    expect(isPreviewFullscreenAvailable(draft, { mode: 'preview', locale: 'fr' })).toBe(false);
    expect(isPreviewFullscreenAvailable(null, { mode: 'preview', locale: 'en' })).toBe(false);
    expect(isPreviewFullscreenAvailable(draft, null)).toBe(false);
    env.isSmallScreen = true;
    expect(isPreviewFullscreenAvailable(draft, { mode: 'preview', locale: 'en' })).toBe(false);
  });

  test('toggles the pane in fullscreen mode', () => {
    togglePreviewFullscreen('a');
    expect(fullscreenPaneId.current).toBe('a');
    togglePreviewFullscreen('b');
    expect(fullscreenPaneId.current).toBe('b');
    togglePreviewFullscreen('b');
    expect(fullscreenPaneId.current).toBeUndefined();
  });

  test('leaves with the Escape key, unless something else uses it', () => {
    const idle = createKeyEvent('Escape');

    handlePreviewFullscreenEscape(idle);
    expect(idle.defaultPrevented).toBe(false);

    togglePreviewFullscreen('a');
    handlePreviewFullscreenEscape(createKeyEvent('Enter'));
    handlePreviewFullscreenEscape(createKeyEvent('Escape', { isComposing: true }));

    const used = createKeyEvent('Escape');

    used.preventDefault();
    handlePreviewFullscreenEscape(used);
    expect(fullscreenPaneId.current).toBe('a');

    const event = createKeyEvent('Escape');

    handlePreviewFullscreenEscape(event);
    expect(event.defaultPrevented).toBe(true);
    expect(fullscreenPaneId.current).toBeUndefined();
  });

  describe('ended by a page', () => {
    /** @type {any} */
    let iframe;
    /** @type {HTMLButtonElement} */
    let button;
    const onClick = vi.fn();

    beforeEach(() => {
      vi.useFakeTimers();
      document.body.innerHTML = '<button></button><input />';
      button = /** @type {HTMLButtonElement} */ (document.querySelector('button'));
      button.addEventListener('click', onClick);
      iframe = { closest: vi.fn(() => ({})) };
      vi.spyOn(document, 'activeElement', 'get').mockImplementation(() => iframe);
      togglePreviewFullscreen('a');
    });

    afterEach(() => {
      vi.runAllTimers();
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    /**
     * Press the button.
     * @param {number} [detail] Number of clicks, or `0` for the keyboard.
     */
    const press = (detail = 1) => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
    };

    test('only believes the focused frame of the pane in the mode', () => {
      exitPreviewFullscreenFromPage(undefined);
      iframe.closest.mockReturnValueOnce(null);
      exitPreviewFullscreenFromPage(iframe);
      vi.spyOn(document, 'activeElement', 'get').mockReturnValueOnce(document.body);
      exitPreviewFullscreenFromPage(iframe);
      expect(fullscreenPaneId.current).toBe('a');
      press();
      expect(onClick).toHaveBeenCalledOnce();

      exitPreviewFullscreenFromPage(iframe);
      expect(iframe.closest).toHaveBeenCalledWith('dialog:modal');
      expect(fullscreenPaneId.current).toBeUndefined();
    });

    test('ignores the pointer until it has rested, but not the keyboard', () => {
      exitPreviewFullscreenFromPage(iframe);
      press();
      vi.advanceTimersByTime(POINTER_REST_TIME - 1);
      press();
      vi.advanceTimersByTime(POINTER_REST_TIME - 1);
      expect(onClick).not.toHaveBeenCalled();
      press(0);
      expect(onClick).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(1);
      press();
      expect(onClick).toHaveBeenCalledTimes(2);
    });
  });

  describe('attachment', () => {
    /** @type {HTMLElement} */
    let container;
    /** @type {HTMLDialogElement} */
    let dialog;
    /** @type {HTMLButtonElement} */
    let toggle;
    /** @type {() => void} */
    let destroy;
    let modal = false;
    const available = createRawState(true);

    beforeEach(() => {
      document.body.innerHTML = `
        <div id="container">
          <dialog open>
            <button class="preview-fullscreen-toggle"></button>
            <input />
            <dialog></dialog>
          </dialog>
        </div>
      `;
      container = /** @type {HTMLElement} */ (document.getElementById('container'));
      dialog = /** @type {HTMLDialogElement} */ (container.querySelector('dialog'));
      toggle = /** @type {HTMLButtonElement} */ (dialog.querySelector('button'));
      modal = false;
      available.current = true;

      // happy-dom doesn’t know the `:modal` pseudo-class
      vi.spyOn(dialog, 'matches').mockImplementation(() => modal);
      vi.spyOn(dialog, 'showModal').mockImplementation(() => {
        modal = true;
        dialog.setAttribute('open', '');
      });
      vi.spyOn(dialog, 'close').mockImplementation(() => {
        modal = false;
        dialog.removeAttribute('open');
      });

      const attach = attachPreviewFullscreen({
        paneId: 'a',
        /**
         * Tell whether the pane can be in fullscreen mode.
         * @returns {boolean} Result.
         */
        isAvailable: () => available.current,
      });

      destroy = $effect.root(() => {
        $effect(() => attach(dialog));
      });
      flushSync();
    });

    afterEach(() => {
      destroy();
    });

    /**
     * Show the pane in fullscreen mode, or leave the mode.
     * @param {string} [paneId] Pane ID.
     */
    const toggleMode = (paneId = 'a') => {
      togglePreviewFullscreen(paneId);
      flushSync();
    };

    test('shows its pane as a modal and back, focusing the button', () => {
      expect(dialog.showModal).not.toHaveBeenCalled();
      toggleMode();
      expect(dialog.showModal).toHaveBeenCalledOnce();
      expect(document.activeElement).toBe(toggle);

      dialog.querySelector('input')?.focus();
      toggleMode();
      expect(modal).toBe(false);
      expect(dialog.open).toBe(true);
      expect(document.activeElement).toBe(toggle);
    });

    test('ignores another pane', () => {
      toggleMode('b');
      expect(dialog.showModal).not.toHaveBeenCalled();
    });

    test('restores the scroll positions of the containers', () => {
      const scrollTo = vi.spyOn(container, 'scrollTo');

      container.scrollTop = 50;
      toggleMode();
      container.scrollTop = 0;
      toggleMode();
      expect(scrollTo).toHaveBeenCalledWith({ top: 50, left: 0, behavior: 'instant' });
    });

    test('ends once the pane can’t be in fullscreen mode, without moving the focus', () => {
      const input = /** @type {HTMLInputElement} */ (dialog.querySelector('input'));

      toggleMode();
      input.focus();
      available.current = false;
      flushSync();
      expect(fullscreenPaneId.current).toBeUndefined();
      expect(modal).toBe(false);
      expect(dialog.open).toBe(true);
      expect(document.activeElement).toBe(input);
    });

    test('doesn’t start when the pane can’t be in fullscreen mode', () => {
      available.current = false;
      toggleMode();
      expect(fullscreenPaneId.current).toBeUndefined();
      expect(dialog.showModal).not.toHaveBeenCalled();
    });

    test('ends with the Escape key', () => {
      toggleMode();
      toggle.dispatchEvent(createKeyEvent('Escape'));
      flushSync();
      expect(modal).toBe(false);
    });

    test('ends when the browser asks to close the dialog, but not one within', () => {
      const inner = /** @type {HTMLDialogElement} */ (dialog.querySelector('dialog'));

      toggleMode();
      inner.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true }));
      expect(fullscreenPaneId.current).toBe('a');

      const event = new Event('cancel', { cancelable: true });

      dialog.dispatchEvent(event);
      flushSync();
      expect(event.defaultPrevented).toBe(true);
      expect(modal).toBe(false);
    });

    test('follows the browser closing the dialog', () => {
      const inner = /** @type {HTMLDialogElement} */ (dialog.querySelector('dialog'));

      toggleMode();
      inner.dispatchEvent(new Event('close', { bubbles: true }));
      // The event of the `close()` call before `showModal()` comes late, with the dialog open
      dialog.dispatchEvent(new Event('close'));
      expect(fullscreenPaneId.current).toBe('a');

      dialog.close();
      dialog.dispatchEvent(new Event('close'));
      flushSync();
      expect(fullscreenPaneId.current).toBeUndefined();
      expect(dialog.open).toBe(true);
    });

    test('puts back a dialog the browser has closed outside the mode', () => {
      dialog.close();
      dialog.dispatchEvent(new Event('close'));
      expect(dialog.open).toBe(true);
    });

    test('ends when the pane goes away', () => {
      toggleMode();
      destroy();
      expect(fullscreenPaneId.current).toBeUndefined();
    });

    test('leaves the state of another pane when the pane goes away', () => {
      toggleMode('b');
      destroy();
      expect(fullscreenPaneId.current).toBe('b');
    });
  });
});
