/**
 * Fullscreen mode of the Preview Pane, in which the pane, a `<dialog>`, is shown as a modal
 * filling the page.
 */

import { untrack } from 'svelte';
import { on } from 'svelte/events';

import { env } from '$lib/services/user/env.svelte';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { EntryDraft, EntryEditorPane } from '$lib/types/private';
 */

/**
 * ID of the pane in fullscreen mode. A pane is identified rather than a flag kept, as the files of
 * an entry with companion files have their own panes, all rendered at once.
 * @type {{ current: string | undefined }}
 */
export const fullscreenPaneId = createRawState();

/**
 * Check whether a pane can be shown in fullscreen mode: a preview of an enabled locale, on a screen
 * large enough.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @param {EntryEditorPane | null | undefined} pane Mode and locale of the pane.
 * @returns {boolean} Result.
 */
export const isPreviewFullscreenAvailable = (draft, pane) =>
  pane?.mode === 'preview' && !!draft?.currentLocales[pane.locale] && !env.isSmallScreen;

/**
 * Leave fullscreen mode, if a pane is in it.
 */
export const exitPreviewFullscreen = () => {
  fullscreenPaneId.current = undefined;
};

/**
 * Show a pane in fullscreen mode, or leave the mode if the pane is in it.
 * @param {string} paneId Pane ID.
 */
export const togglePreviewFullscreen = (paneId) => {
  fullscreenPaneId.current = fullscreenPaneId.current === paneId ? undefined : paneId;
};

/**
 * Leave fullscreen mode with the Escape key, unless something else has used the key. The key is
 * used up, so it doesn’t also close the editor. A preview frame needs its own listener, as the key
 * pressed in it doesn’t reach the pane.
 * @param {KeyboardEvent} event `keydown` event.
 */
export const handlePreviewFullscreenEscape = (event) => {
  if (
    fullscreenPaneId.current &&
    event.key === 'Escape' &&
    !event.isComposing &&
    !event.defaultPrevented
  ) {
    event.preventDefault();
    exitPreviewFullscreen();
  }
};

/**
 * How long the pointer has to rest before it can be used again after a page has ended the mode, in
 * milliseconds. It’s the usual limit of a double click.
 */
export const POINTER_REST_TIME = 500;

/**
 * Events that a press of the pointer can activate something with.
 */
const POINTER_EVENTS = ['pointerdown', 'mousedown', 'click', 'dblclick'];

/**
 * Ignore the pointer until it hasn’t been pressed for a moment.
 */
const ignorePointerUntilRested = () => {
  const controller = new AbortController();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  /**
   * Wait for the full time, from the start if the pointer has been pressed meanwhile.
   */
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), POINTER_REST_TIME);
  };

  POINTER_EVENTS.forEach((type) => {
    window.addEventListener(
      type,
      (event) => {
        // A click made with the keyboard or a script has no pointer behind it
        if (type === 'click' && /** @type {MouseEvent} */ (event).detail === 0) {
          return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        wait();
      },
      { capture: true, signal: controller.signal },
    );
  });

  wait();
};

/**
 * Leave fullscreen mode because a live preview page says the Escape key has been pressed in it.
 * The page isn’t trusted, as a script in a draft can run there. So it’s only believed if its frame
 * is in the pane in the mode and has the focus, which is where a key is pressed. It could still
 * choose the moment, to have the second press of a double click land on a button of the editor
 * uncovered by the first one, so the pointer is ignored for a moment.
 * @param {HTMLIFrameElement | undefined} iframe Frame of the page.
 */
export const exitPreviewFullscreenFromPage = (iframe) => {
  if (!iframe?.closest('dialog:modal') || document.activeElement !== iframe) {
    return;
  }

  ignorePointerUntilRested();
  exitPreviewFullscreen();
};

/**
 * Remember how far the containers of the given element are scrolled. A modal dialog is taken out of
 * the flow, so they can shrink while it fills the page, and lose their position.
 * @param {Element} element Element.
 * @returns {() => void} Function to scroll them back.
 */
const saveScrollPositions = (element) => {
  /** @type {[Element, number, number][]} */
  const positions = [];

  for (let node = element.parentElement; node; node = node.parentElement) {
    if (node.scrollTop || node.scrollLeft) {
      positions.push([node, node.scrollTop, node.scrollLeft]);
    }
  }

  return () => {
    positions.forEach(([node, top, left]) => {
      node.scrollTo({ top, left, behavior: 'instant' });
    });
  };
};

/**
 * Show a pane, which is a `<dialog>`, as a modal while it’s in fullscreen mode, and back where it
 * is on the page. Switching it in place, without moving or re-creating any element, keeps a preview
 * frame from loading again, and the focus and scroll positions in the pane.
 * @param {object} args Arguments.
 * @param {string} args.paneId Pane ID.
 * @param {() => boolean} args.isAvailable Function telling whether the pane can be in fullscreen
 * mode. The mode ends once it can’t.
 * @returns {(dialog: HTMLDialogElement) => () => void} Attachment for the pane element.
 */
export const attachPreviewFullscreen =
  ({ paneId, isAvailable }) =>
  (dialog) => {
    /**
     * Function to scroll the page back to where it was, saved as the pane starts to fill it.
     * @type {() => void}
     */
    let restoreScrollPositions = () => {};

    /**
     * Focus the button that turns the mode on and off, which `showModal()` and `close()` move the
     * focus away from.
     */
    const focusToggle = () => {
      const button = dialog.querySelector('.preview-fullscreen-toggle');

      /** @type {HTMLElement | null} */ (button)?.focus({ preventScroll: true });
    };

    /**
     * Fill the page.
     */
    const enter = () => {
      restoreScrollPositions = saveScrollPositions(dialog);
      // `close()` first, as `showModal()` throws on an open non-modal dialog
      dialog.close();
      dialog.showModal();
      focusToggle();
    };

    /**
     * Put the pane back on the page, once the modal has been closed.
     */
    const restore = () => {
      // Set the attribute rather than call `show()`, which would move the focus
      dialog.setAttribute('open', '');

      // The button is gone if the pane can’t be in fullscreen mode any more
      if (isAvailable()) {
        focusToggle();
      }

      restoreScrollPositions();
    };

    $effect(() => {
      const available = isAvailable();
      const requested = fullscreenPaneId.current === paneId;
      const fullscreen = requested && available;

      untrack(() => {
        if (requested && !available) {
          exitPreviewFullscreen();
        }

        if (fullscreen !== dialog.matches(':modal')) {
          if (fullscreen) {
            enter();
          } else {
            dialog.close();
            restore();
          }
        }
      });
    });

    // The browser can ask to close the dialog, or close it, on its own, as it does when Escape is
    // pressed again without any user activation in between. The events of dialogs within bubble
    const listeners = [
      on(dialog, 'keydown', handlePreviewFullscreenEscape),
      on(dialog, 'cancel', (event) => {
        if (event.target === dialog) {
          event.preventDefault();
          exitPreviewFullscreen();
        }
      }),
      on(dialog, 'close', (event) => {
        // The dialog is open again if it has been closed by the effect above
        if (event.target === dialog && !dialog.open) {
          exitPreviewFullscreen();
          restore();
        }
      }),
    ];

    return () => {
      listeners.forEach((unregister) => {
        unregister();
      });

      // The editor is closed, or shows another entry
      if (untrack(() => fullscreenPaneId.current) === paneId) {
        exitPreviewFullscreen();
      }
    };
  };
