// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { highlightPreviewTemplateField } from '$lib/services/contents/editor/fields';
import {
  clickThroughOverlay,
  listenToFrame,
  receivesFrameEvents,
  scrollThroughOverlay,
} from '$lib/services/contents/editor/live-preview/interaction';
import {
  fullscreenPaneId,
  togglePreviewFullscreen,
} from '$lib/services/contents/editor/preview-fullscreen.svelte';

vi.mock('$lib/services/contents/editor/fields', () => ({
  highlightPreviewTemplateField: vi.fn(),
  rememberSelection: vi.fn(),
}));

/**
 * Create a document.
 * @param {string} body Body.
 * @returns {Document} Document.
 */
const parse = (body) => new DOMParser().parseFromString(`<body>${body}</body>`, 'text/html');

/**
 * Create a fake frame.
 * @param {Document | null} doc Document.
 * @param {number} [width] Shown width.
 * @returns {any} Frame.
 */
const frame = (doc, width = 50) => ({
  contentDocument: doc,
  clientWidth: 100,
  /**
   * Test double.
   * @returns {any} Result.
   */
  getBoundingClientRect: () => ({ left: 10, top: 20, width }),
});

beforeEach(() => {
  vi.mocked(highlightPreviewTemplateField).mockClear();
});

describe('receivesFrameEvents()', () => {
  test('tells whether a listener is called', () => {
    const doc = parse('');

    expect(receivesFrameEvents(doc)).toBe(true);
    expect(doc.body.children).toHaveLength(0);
    vi.spyOn(HTMLElement.prototype, 'click').mockImplementationOnce(() => {});
    expect(receivesFrameEvents(doc)).toBe(false);
  });
});

describe('listenToFrame()', () => {
  test('highlights fields and keeps links and forms in place', () => {
    const doc = parse('<a href="/x"><b data-key-path="t">x</b></a><p>y</p><form></form>');

    listenToFrame(doc, 'en');

    const link = new MouseEvent('click', { bubbles: true, cancelable: true });

    doc.querySelector('b')?.dispatchEvent(link);
    expect(link.defaultPrevented).toBe(true);
    expect(highlightPreviewTemplateField).toHaveBeenCalledWith({ event: link, locale: 'en' });

    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });

    doc.querySelector('p')?.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);

    const key = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' });

    doc.querySelector('b')?.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);

    const submit = new Event('submit', { bubbles: true, cancelable: true });

    doc.querySelector('form')?.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
  });
});

describe('listenToFrame() in fullscreen mode', () => {
  test('leaves the mode with the Escape key', () => {
    const doc = parse('<p>x</p>');

    listenToFrame(doc, 'en');
    togglePreviewFullscreen('a');

    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' });

    doc.querySelector('p')?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(fullscreenPaneId.current).toBeUndefined();
  });
});

describe('listenToFrame() with links', () => {
  test.each([
    ['<a href="/x">x</a>', 'a'],
    ['<svg><a xlink:href="/x"><text>x</text></a></svg>', 'text'],
    ['<map><area href="/x"></map>', 'area'],
  ])('keeps %s from being followed by any button', (html, selector) => {
    const doc = parse(html);

    listenToFrame(doc, 'en');

    ['click', 'auxclick'].forEach((type) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true });

      doc.querySelector(selector)?.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    });
  });

  test('keeps a MathML link from being followed', () => {
    const doc = parse('');
    const element = doc.createElementNS('http://www.w3.org/1998/Math/MathML', 'mtext');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });

    doc.body.append(element);
    listenToFrame(doc, 'en');
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  test('keeps a link in a shadow tree from being followed', () => {
    const doc = parse('<div></div>');

    const root = /** @type {HTMLElement} */ (doc.querySelector('div')).attachShadow({
      mode: 'open',
    });

    root.innerHTML = '<a href="/x">x</a>';
    listenToFrame(doc, 'en');

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });

    root.querySelector('a')?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('clickThroughOverlay()', () => {
  const event = /** @type {any} */ ({ clientX: 35, clientY: 45 });

  test('highlights the field under the pointer, allowing for the scale', () => {
    const doc = parse('<p data-key-path="t">x</p>');
    const element = /** @type {Element} */ (doc.querySelector('p'));
    const elementFromPoint = vi.fn(() => element);

    doc.elementFromPoint = elementFromPoint;
    clickThroughOverlay({ event, iframe: frame(doc), locale: 'en' });
    expect(elementFromPoint).toHaveBeenCalledWith(50, 50);
    expect(highlightPreviewTemplateField).toHaveBeenCalledWith({
      event: { type: 'click', target: element, detail: 0, view: null },
      locale: 'en',
    });
  });

  test('opens a details element', () => {
    const doc = parse('<details><summary>s</summary></details>');
    const summary = /** @type {HTMLElement} */ (doc.querySelector('summary'));
    const click = vi.spyOn(summary, 'click').mockImplementation(() => {});

    /**
     * Test double.
     * @returns {any} Result.
     */
    doc.elementFromPoint = () => summary;
    clickThroughOverlay({ event, iframe: frame(doc), locale: 'en' });
    expect(click).toHaveBeenCalled();
    expect(highlightPreviewTemplateField).not.toHaveBeenCalled();
  });

  test('does nothing without an element', () => {
    clickThroughOverlay({ event, iframe: frame(null, 0), locale: 'en' });
    expect(highlightPreviewTemplateField).not.toHaveBeenCalled();
  });
});

describe('scrollThroughOverlay()', () => {
  const point = { clientX: 10, clientY: 20 };

  test('scrolls a scrollable element under the pointer', () => {
    const doc = parse('<div><p>x</p></div>');
    const div = /** @type {any} */ (doc.querySelector('div'));
    const scrollBy = vi.fn();
    const rootScrollBy = vi.fn();
    const dimensions = { scrollHeight: 200, clientHeight: 100 };

    Object.defineProperties(div, {
      scrollHeight: { value: dimensions.scrollHeight },
      clientHeight: { value: dimensions.clientHeight },
      scrollTop: { value: 10, writable: true },
    });
    div.scrollBy = scrollBy;
    /**
     * Test double.
     * @returns {any} Result.
     */
    doc.elementFromPoint = () => /** @type {Element} */ (doc.querySelector('p'));
    Object.defineProperty(doc, 'defaultView', {
      value: {
        /**
         * Test double.
         * @param {any} element Value.
         * @returns {any} Result.
         */
        getComputedStyle: (element) => ({ overflowY: element === div ? 'auto' : 'visible' }),
      },
    });
    Object.defineProperty(doc, 'scrollingElement', { value: { scrollBy: rootScrollBy } });

    scrollThroughOverlay({ iframe: frame(doc), point, deltaX: 1, deltaY: 10 });
    expect(scrollBy).toHaveBeenCalledWith({ left: 2, top: 20, behavior: 'instant' });
    scrollThroughOverlay({ iframe: frame(doc), point, deltaX: 0, deltaY: -10 });
    expect(scrollBy).toHaveBeenCalledTimes(2);

    // At the end, the page is scrolled instead
    div.scrollTop = 100;
    scrollThroughOverlay({ iframe: frame(doc), point, deltaX: 0, deltaY: 10 });
    expect(rootScrollBy).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['ltr', 0, 10],
    ['rtl', 0, -10],
  ])('scrolls an element sideways in %s', (direction, scrollLeft, deltaX) => {
    const doc = parse('<pre>x</pre>');
    const pre = /** @type {any} */ (doc.querySelector('pre'));
    const scrollBy = vi.fn();
    const rootScrollBy = vi.fn();

    Object.defineProperties(pre, {
      scrollWidth: { value: 200 },
      clientWidth: { value: 100 },
      scrollLeft: { value: scrollLeft, writable: true },
    });
    pre.scrollBy = scrollBy;
    /**
     * Test double.
     * @returns {any} Result.
     */
    doc.elementFromPoint = () => pre;
    Object.defineProperty(doc, 'defaultView', {
      value: {
        /**
         * Test double.
         * @returns {any} Result.
         */
        getComputedStyle: () => ({ overflowX: 'auto', overflowY: 'visible', direction }),
      },
    });
    Object.defineProperty(doc, 'scrollingElement', { value: { scrollBy: rootScrollBy } });

    scrollThroughOverlay({ iframe: frame(doc), point, deltaX, deltaY: 1 });
    expect(scrollBy).toHaveBeenCalledTimes(1);

    // Back the other way from the start, the page is scrolled instead
    scrollThroughOverlay({ iframe: frame(doc), point, deltaX: -deltaX, deltaY: 1 });
    expect(rootScrollBy).toHaveBeenCalledTimes(1);
  });

  test('scrolls the page without an element, and does nothing without a document', () => {
    const doc = parse('');
    const scrollBy = vi.fn();

    /**
     * Test double.
     * @returns {any} Result.
     */
    doc.elementFromPoint = () => null;
    Object.defineProperty(doc, 'scrollingElement', { value: { scrollBy } });
    scrollThroughOverlay({ iframe: frame(doc), point, deltaX: 0, deltaY: 5 });
    expect(scrollBy).toHaveBeenCalled();
    scrollThroughOverlay({ iframe: frame(null), point, deltaX: 0, deltaY: 5 });
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });
});
