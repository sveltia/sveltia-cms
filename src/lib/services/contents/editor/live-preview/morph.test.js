// @vitest-environment happy-dom
// @vitest-environment-options {"settings": {"handleDisabledFileLoadingAsSuccess": true}}

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  morphDocument,
  morphKeepingScroll,
} from '$lib/services/contents/editor/live-preview/morph';

/**
 * Parse a document.
 * @param {string} body Body.
 * @param {string} [head] Head.
 * @returns {Document} Document.
 */
const parse = (body, head = '') =>
  new DOMParser().parseFromString(
    `<html><head>${head}</head><body>${body}</body></html>`,
    'text/html',
  );

describe('morphDocument()', () => {
  test('keeps the nodes that stay', () => {
    const target = parse(
      '<h1 data-key-path="title">A</h1><!--c--><p>one</p><p>two</p>',
      '<link rel="icon" href="a.png">',
    );

    const [heading, first] = target.querySelectorAll('h1, p');
    const link = target.querySelector('link');

    morphDocument(
      target,
      parse(
        '<h1 data-key-path="title" class="x">B</h1><!--d--><p>one!</p><ul><li>new</li></ul>',
        '<link rel="icon" href="a.png">',
      ),
    );

    expect(target.body.innerHTML).toBe(
      '<h1 data-key-path="title" class="x">B</h1><!--d--><p>one!</p><ul><li>new</li></ul>',
    );
    expect(target.querySelector('h1')).toBe(heading);
    expect(target.querySelector('p')).toBe(first);
    expect(target.querySelector('link')).toBe(link);
  });

  test('moves keyed elements and drops the rest', () => {
    const target = parse('<div id="a">a</div><div id="b" title="t">b</div><span>x</span>');
    const [a, b] = target.querySelectorAll('div');

    morphDocument(target, parse('<div id="b">b</div><div id="a">a</div>'));
    expect([...target.body.children]).toEqual([b, a]);
    expect(b.hasAttribute('title')).toBe(false);
  });

  test('keeps the nodes after a keyed element that has gone', () => {
    const target = parse('<h2 id="intro">Intro</h2><p>one</p><details open><p>two</p></details>');
    const paragraph = target.querySelector('p');
    const details = target.querySelector('details');

    morphDocument(
      target,
      parse('<h2 id="intros">Intros</h2><p>one</p><details><p>two</p></details>'),
    );

    expect(target.querySelector('h2')?.id).toBe('intros');
    expect(target.querySelector('p')).toBe(paragraph);
    expect(target.querySelector('details')).toBe(details);
    expect(details?.open).toBe(true);
  });

  test('matches keyed elements sharing a key in order', () => {
    const target = parse('<i data-key-path="t">1</i><i data-key-path="t">2</i>');
    const [first, second] = target.querySelectorAll('i');

    morphDocument(target, parse('<i data-key-path="t">1</i><i data-key-path="t">2</i>'));
    expect([...target.querySelectorAll('i')]).toEqual([first, second]);
  });

  test('leaves a details element open or closed as the user has it', () => {
    const target = parse('<details open class="a"><summary>s</summary></details>');

    morphDocument(target, parse('<details><summary>s</summary></details>'));
    expect(target.querySelector('details')?.hasAttribute('open')).toBe(true);
    expect(target.querySelector('details')?.hasAttribute('class')).toBe(false);
    morphDocument(target, parse('<details open><summary>s</summary></details>'));
    expect(target.querySelector('details')?.hasAttribute('open')).toBe(true);
  });

  test('copies attributes whose names have a colon or an at sign', () => {
    const target = parse('<p></p>');

    morphDocument(target, parse('<p x-bind:class="a" :title="b" @click="c"></p>'));
    expect(target.body.innerHTML).toBe('<p x-bind:class="a" :title="b" @click="c"></p>');
  });

  test('keeps the hidden scrollbar of the frame', () => {
    const target = parse('');

    target.documentElement.style.scrollbarWidth = 'none';
    morphDocument(target, parse(''));
    expect(target.documentElement.style.scrollbarWidth).toBe('none');
  });
});

describe('morphKeepingScroll()', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Set up a frame showing a page whose style sheet loads later, and is shorter than the reader’s
   * position until then, like WebKit.
   * @param {object} [options] Options.
   * @param {number} [options.height] Height of the page while loading.
   * @returns {any} Handles.
   */
  const setUp = ({ height = 500 } = {}) => {
    const target = new DOMParser().parseFromString('<body><p>a</p></body>', 'text/html');

    const source = new DOMParser().parseFromString(
      '<head><link rel="stylesheet" href="/a.css"></head><body><p>b</p></body>',
      'text/html',
    );

    const state = { loaded: false, y: 600, laidOut: 0 };

    Object.defineProperty(target, 'scrollingElement', {
      value: {
        /**
         * Height of the page, which lays it out and clamps the position.
         * @returns {number} Height.
         */
        get scrollHeight() {
          state.laidOut += 1;
          state.y = Math.min(state.y, height - 100);

          return height;
        },
        clientHeight: 100,
      },
    });

    const win = {
      document: target,
      scrollX: 0,
      /**
       * Position.
       * @returns {number} Position.
       */
      get scrollY() {
        return state.y;
      },
      scrollTo: vi.fn(),
    };

    const querySelectorAll = target.querySelectorAll.bind(target);

    target.querySelectorAll = /** @type {any} */ (
      /**
       * Give the style sheets their `sheet`, once loaded.
       * @param {string} selector Selector.
       * @returns {any[]} Elements.
       */
      (selector) =>
        [...querySelectorAll(selector)].map((element) =>
          Object.defineProperty(element, 'sheet', {
            configurable: true,
            value: state.loaded ? {} : null,
          }),
        )
    );

    return { win: /** @type {any} */ (win), source, state };
  };

  test('lays the page out at once, and gives the position back once the styles are in', () => {
    const { win, source, state } = setUp();

    morphKeepingScroll(win, source);
    expect(win.document.body.textContent).toBe('b');
    expect(state.laidOut).toBe(1);
    vi.advanceTimersByTime(100);
    expect(win.scrollTo).not.toHaveBeenCalled();
    state.loaded = true;
    vi.advanceTimersByTime(50);
    expect(win.scrollTo).toHaveBeenCalledExactlyOnceWith({
      left: 0,
      top: 600,
      behavior: 'instant',
    });
  });

  test('leaves the position to a reader who scrolls meanwhile', () => {
    const { win, source, state } = setUp();

    morphKeepingScroll(win, source);
    state.y = 100;
    state.loaded = true;
    vi.advanceTimersByTime(50);
    expect(win.scrollTo).not.toHaveBeenCalled();
  });

  test('leaves a position the page is long enough for to the browser', () => {
    const { win, source, state } = setUp({ height: 2000 });

    morphKeepingScroll(win, source);
    expect(state.laidOut).toBe(1);
    state.loaded = true;
    vi.advanceTimersByTime(50);
    expect(win.scrollTo).not.toHaveBeenCalled();
  });

  test('does nothing else without a style sheet on its way', () => {
    const { win, source, state } = setUp();

    state.loaded = true;
    morphKeepingScroll(win, source)();
    expect(state.laidOut).toBe(0);
  });

  test('gives up on a style sheet that never loads, and stops when told to', () => {
    const { win, source } = setUp();

    morphKeepingScroll(win, source);
    vi.advanceTimersByTime(6000);
    expect(win.scrollTo).toHaveBeenCalledOnce();

    const next = setUp();

    morphKeepingScroll(next.win, next.source)();
    vi.advanceTimersByTime(6000);
    expect(next.win.scrollTo).not.toHaveBeenCalled();
  });
});
