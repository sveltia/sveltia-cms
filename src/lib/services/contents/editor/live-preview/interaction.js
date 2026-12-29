import {
  highlightPreviewTemplateField,
  rememberSelection,
} from '$lib/services/contents/editor/fields';
import { handlePreviewFullscreenEscape } from '$lib/services/contents/editor/preview-fullscreen.svelte';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 */

const MATHML_NAMESPACE = 'http://www.w3.org/1998/Math/MathML';

/**
 * Check whether the listeners added to a frame’s document from outside are called. WebKit calls
 * none in a frame where scripts can’t run.
 * @param {Document} doc Document in the frame.
 * @returns {boolean} Result.
 */
export const receivesFrameEvents = (doc) => {
  const probe = doc.createElement('span');
  let received = false;

  probe.addEventListener('click', () => {
    received = true;
  });
  doc.body.append(probe);
  probe.click();
  probe.remove();

  return received;
};

/**
 * Keep a link from being followed, whether it’s clicked, clicked with a modifier key or the middle
 * button, or activated with the keyboard: any of them can take the frame elsewhere or open a tab
 * that isn’t sandboxed. The whole path is checked, as the link can be in a shadow tree, and any
 * `a` or `area` element counts, as an SVG link can have `xlink:href` rather than `href`. So does
 * any MathML element, as each can be a link in Firefox.
 * @param {Event} event `click` or `auxclick` event.
 */
const preventNavigation = (event) => {
  // The nodes come from the frame’s realm, so `instanceof Element` can’t be used
  const isLink = event
    .composedPath()
    .map((node) => /** @type {Element} */ (node))
    .some(
      ({ localName, namespaceURI }) =>
        ['a', 'area'].includes(localName) || namespaceURI === MATHML_NAMESPACE,
    );

  if (isLink) {
    event.preventDefault();
  }
};

/**
 * Highlight the fields clicked in the frame, and keep its links and forms from taking it
 * elsewhere.
 * @param {Document} doc Document in the frame.
 * @param {InternalLocaleCode} locale Locale shown.
 */
export const listenToFrame = (doc, locale) => {
  /**
   * Handle a click or a key press.
   * @param {MouseEvent | KeyboardEvent} event Event.
   */
  const listener = (event) => {
    highlightPreviewTemplateField({ event, locale });
  };

  doc.addEventListener('mousedown', rememberSelection, true);
  doc.addEventListener('click', listener);
  // Added after the listener above, which ignores an event whose default has been prevented
  doc.addEventListener('click', preventNavigation);
  doc.addEventListener('auxclick', preventNavigation);
  doc.addEventListener('keydown', listener);
  doc.addEventListener('keydown', handlePreviewFullscreenEscape);
  doc.addEventListener('submit', (event) => event.preventDefault());
};

/**
 * Get the element in the frame under a point of the page.
 * @param {HTMLIFrameElement} iframe Frame, which may be scaled.
 * @param {{ clientX: number, clientY: number }} point Point in the page holding the frame.
 * @returns {{ element: Element | null, scale: number }} Element, and the scale of the frame.
 */
const findFrameElement = (iframe, { clientX, clientY }) => {
  const { left, top, width } = iframe.getBoundingClientRect();
  const scale = width / iframe.clientWidth || 1;

  return {
    element:
      iframe.contentDocument?.elementFromPoint((clientX - left) / scale, (clientY - top) / scale) ??
      null,
    scale,
  };
};

/**
 * Handle a click on the overlay covering a frame whose listeners aren’t called: highlight the
 * field, or open the `<details>` element, under the pointer. Links do nothing.
 * @param {object} args Arguments.
 * @param {MouseEvent} args.event Click event on the overlay.
 * @param {HTMLIFrameElement} args.iframe Frame.
 * @param {InternalLocaleCode} args.locale Locale shown.
 */
export const clickThroughOverlay = ({ event, iframe, locale }) => {
  const { element } = findFrameElement(iframe, event);

  if (!element) {
    return;
  }

  const summary = /** @type {HTMLElement | null} */ (element.closest('summary'));

  if (summary) {
    summary.click();

    return;
  }

  highlightPreviewTemplateField({
    event: /** @type {any} */ ({ type: 'click', target: element, detail: 0, view: null }),
    locale,
  });
};

/**
 * Check whether an element can be scrolled in the given direction.
 * @param {Element} element Element.
 * @param {number} deltaX Horizontal distance.
 * @param {number} deltaY Vertical distance.
 * @returns {boolean} Result. The direction with the longer distance is the one checked.
 */
const isScrollable = (element, deltaX, deltaY) => {
  const { scrollTop, scrollHeight, clientHeight, scrollLeft, scrollWidth, clientWidth } = element;

  const { overflowX, overflowY, direction } = /** @type {Window} */ (
    element.ownerDocument.defaultView
  ).getComputedStyle(element);

  if (Math.abs(deltaX) > Math.abs(deltaY)) {
    // The position is zero at the right edge and negative from there in a right-to-left element
    const left = direction === 'rtl' ? scrollWidth - clientWidth + scrollLeft : scrollLeft;

    return (
      /auto|scroll/.test(overflowX) && (deltaX < 0 ? left > 0 : left + clientWidth < scrollWidth)
    );
  }

  return (
    /auto|scroll/.test(overflowY) &&
    (deltaY < 0 ? scrollTop > 0 : scrollTop + clientHeight < scrollHeight)
  );
};

/**
 * Scroll what’s under the pointer in a frame covered with an overlay, as the wheel and touch events
 * don’t reach it.
 * @param {object} args Arguments.
 * @param {HTMLIFrameElement} args.iframe Frame.
 * @param {{ clientX: number, clientY: number }} args.point Pointer position.
 * @param {number} args.deltaX Horizontal distance in pixels of the page.
 * @param {number} args.deltaY Vertical distance in pixels of the page.
 */
export const scrollThroughOverlay = ({ iframe, point, deltaX, deltaY }) => {
  const doc = iframe.contentDocument;

  if (!doc) {
    return;
  }

  const { element, scale } = findFrameElement(iframe, point);
  let target = element;

  while (target && target !== doc.documentElement && !isScrollable(target, deltaX, deltaY)) {
    target = target.parentElement;
  }

  (target && target !== doc.documentElement ? target : doc.scrollingElement)?.scrollBy({
    left: deltaX / scale,
    top: deltaY / scale,
    behavior: 'instant',
  });
};
