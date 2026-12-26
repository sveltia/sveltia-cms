/**
 * Elements a click or an Enter/Space key press belongs to, rather than to the row or other
 * clickable element holding them.
 */
const INTERACTIVE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  'audio[controls]',
  'video[controls]',
  '[tabindex]',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="tab"]',
].join(',');

/**
 * Check whether an event came from an interactive element within the given container, e.g. a link
 * or a button.
 * @param {Event} event Event.
 * @param {Element} container Container. It doesn’t count itself.
 * @returns {boolean} Result.
 */
export const isInteractiveEvent = (event, container) => {
  // The path is used rather than the target’s ancestors, as a handler may have removed the
  // element by now
  const path = event.composedPath();

  return path
    .slice(0, path.indexOf(container))
    .some((node) => node instanceof Element && node.matches(INTERACTIVE_SELECTOR));
};

/**
 * Svelte attachment that keeps the events of the interactive elements within an element from
 * reaching its ancestors, e.g. a grid row that opens an entry on click, or the grid, which clicks
 * the row on Enter and selects it with Space. The events are caught on the way up, so that a React
 * root inside has handled them.
 * @param {HTMLElement} element Element.
 * @returns {() => void} Function to remove the listeners.
 */
export const containInteractiveEvents = (element) => {
  /**
   * Stop an event of an interactive element.
   * @param {Event} event `click` or `keydown` event.
   */
  const listener = (event) => {
    const { key } = /** @type {KeyboardEvent} */ (event);

    if (
      (event.type === 'click' || key === 'Enter' || key === ' ') &&
      isInteractiveEvent(event, element)
    ) {
      event.stopPropagation();
    }
  };

  element.addEventListener('click', listener);
  element.addEventListener('keydown', listener);

  return () => {
    element.removeEventListener('click', listener);
    element.removeEventListener('keydown', listener);
  };
};
