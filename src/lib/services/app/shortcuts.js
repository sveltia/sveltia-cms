import { matchesShortcuts } from '@sveltia/utils/events';

/**
 * Keyboard shortcut to save, as written in `aria-keyshortcuts`, where `Accel` is Command on macOS
 * and Ctrl elsewhere.
 */
export const SAVE_SHORTCUT = 'Accel+S';

/**
 * Keep the browser from offering to save the page when the save shortcut is pressed while there’s
 * no Save button to handle it, e.g. because another button has taken its place.
 * @param {KeyboardEvent} event `keydown` event.
 */
export const preventBrowserSave = (event) => {
  if (matchesShortcuts(event, SAVE_SHORTCUT)) {
    event.preventDefault();
  }
};

/**
 * Keyboard shortcut to go to the next page of a paginated list. The arrow keys aren’t used, as
 * browsers go back and forward with `Alt+ArrowLeft` and `Alt+ArrowRight` on Windows and Linux.
 */
export const NEXT_PAGE_SHORTCUT = 'Alt+N';

/**
 * Keyboard shortcut to go to the previous page of a paginated list.
 */
export const PREVIOUS_PAGE_SHORTCUT = 'Alt+P';
