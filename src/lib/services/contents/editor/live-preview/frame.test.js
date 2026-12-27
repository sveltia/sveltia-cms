// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFrameController } from '$lib/services/contents/editor/live-preview/frame';
import {
  listenToFrame,
  receivesFrameEvents,
} from '$lib/services/contents/editor/live-preview/interaction';

const { resolve, dispose } = vi.hoisted(() => ({ resolve: vi.fn(), dispose: vi.fn() }));

vi.mock('$lib/services/contents/editor/live-preview/asset-urls', () => ({
  /**
   * Test double.
   * @returns {any} Result.
   */
  createAssetURLResolver: () => ({ resolve, dispose }),
}));
vi.mock('$lib/services/contents/editor/live-preview/interaction', () => ({
  listenToFrame: vi.fn(),
  receivesFrameEvents: vi.fn(),
}));

const release = vi.fn();

/**
 * Get a rendered page.
 * @param {string} text Text.
 * @returns {any} Page.
 */
const page = (text) => ({
  html: `<p>${text}</p>`,
  pageURL: 'https://example.com/a/',
  assets: [],
  movedFolders: new Map(),
});

/**
 * Create a fake frame that loads what it’s given.
 * @returns {any} Frame.
 */
const createFrame = () => {
  /**
   * Test double.
   */
  let onLoad = () => {};

  const iframe = {
    contentDocument: /** @type {Document | undefined} */ (undefined),
    /** @type {any} */
    ownWindow: undefined,
    /**
     * Test double.
     * @returns {any} Window.
     */
    get contentWindow() {
      return (
        iframe.ownWindow ?? {
          document: iframe.contentDocument,
          scrollX: 0,
          scrollY: 0,
          scrollTo: vi.fn(),
        }
      );
    },
    /**
     * Test double.
     * @param {any} value Window.
     */
    set contentWindow(value) {
      iframe.ownWindow = value;
    },
    /**
     * Test double.
     * @param {any} _type Value.
     * @param {any} listener Value.
     */
    addEventListener: (_type, listener) => {
      onLoad = listener;
    },
    /**
     * Test double.
     * @param {string} html HTML.
     */
    set srcdoc(html) {
      iframe.contentDocument = new DOMParser().parseFromString(html, 'text/html');
      queueMicrotask(onLoad);
    },
  };

  return iframe;
};

beforeEach(() => {
  release.mockClear();
  dispose.mockClear();
  resolve.mockReset().mockResolvedValue(release);
  vi.mocked(receivesFrameEvents).mockReturnValue(true);
  vi.mocked(listenToFrame).mockClear();
});

describe('createFrameController()', () => {
  test('loads the first page, then merges the later ones', async () => {
    const iframe = createFrame();
    const onLoad = vi.fn();
    const onOverlayNeeded = vi.fn();
    const controller = createFrameController({ iframe, locale: 'en', onLoad, onOverlayNeeded });

    expect(await controller.show(page('one'))).toBe(true);
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onOverlayNeeded).toHaveBeenCalledWith(false);
    expect(listenToFrame).toHaveBeenCalledWith(iframe.contentDocument, 'en');

    const paragraph = iframe.contentDocument.querySelector('p');

    expect(await controller.show(page('two'))).toBe(true);
    expect(iframe.contentDocument.querySelector('p')).toBe(paragraph);
    expect(paragraph.textContent).toBe('two');
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(2);
  });

  test('loads a page again once the frame has left the one shown', async () => {
    const iframe = createFrame();
    const onLoad = vi.fn();
    const args = { iframe, locale: 'en', onLoad, onOverlayNeeded: vi.fn() };
    const controller = createFrameController(args);

    await controller.show(page('one'));
    // As after a link is followed, or `undefined` for one to another origin, whose window throws
    // on reading its scroll position
    iframe.contentDocument = undefined;
    iframe.contentWindow = {
      /**
       * Test double.
       * @throws {DOMException} Always, like a window of another origin.
       */
      get scrollX() {
        throw new DOMException('Blocked', 'SecurityError');
      },
      scrollTo: vi.fn(),
    };
    expect(await controller.show(page('two'))).toBe(true);
    expect(onLoad).toHaveBeenCalledTimes(2);
    expect(/** @type {any} */ (iframe.contentDocument).querySelector('p').textContent).toBe('two');
  });

  test('loads a page with shadow roots again, keeping the scroll position', async () => {
    const iframe = createFrame();
    const scrollTo = vi.fn();

    iframe.contentWindow = { scrollX: 1, scrollY: 2, scrollTo };

    // Scroll Synchronization scrolls a frame to the top when it takes it, so the position has to be
    // restored afterwards
    const onLoad = vi.fn(() => scrollTo({ left: 0, top: 0 }));
    const args = { iframe, locale: 'en', onLoad, onOverlayNeeded: vi.fn() };
    const controller = createFrameController(args);
    const shadow = { ...page(''), html: '<div><template shadowrootmode="open"></template></div>' };

    await controller.show(shadow);
    await controller.show(shadow);
    expect(onLoad).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 1, top: 2, behavior: 'instant' });
  });

  test('loads the page after one with shadow roots again, so none is left', async () => {
    const iframe = createFrame();
    const onLoad = vi.fn();
    const args = { iframe, locale: 'en', onLoad, onOverlayNeeded: vi.fn() };
    const controller = createFrameController(args);
    const shadow = { ...page(''), html: '<div><template shadowrootmode="open"></template></div>' };

    iframe.contentWindow = {
      scrollTo: vi.fn(),
      /**
       * Test double.
       * @returns {any} Document.
       */
      get document() {
        return iframe.contentDocument;
      },
    };
    await controller.show(shadow);
    await controller.show(page('a'));
    expect(onLoad).toHaveBeenCalledTimes(2);
    await controller.show(page('b'));
    expect(onLoad).toHaveBeenCalledTimes(2);
  });

  test('asks for an overlay when events aren’t delivered', async () => {
    vi.mocked(receivesFrameEvents).mockReturnValue(false);

    const onOverlayNeeded = vi.fn();

    await createFrameController({
      iframe: createFrame(),
      locale: 'en',
      onLoad: vi.fn(),
      onOverlayNeeded,
    }).show(page('a'));
    expect(onOverlayNeeded).toHaveBeenCalledWith(true);
    expect(listenToFrame).not.toHaveBeenCalled();
  });

  test('covers the frame, and goes on with the next page, if listening fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const iframe = createFrame();
    const onOverlayNeeded = vi.fn();
    const args = { iframe, locale: 'en', onLoad: vi.fn(), onOverlayNeeded };
    const controller = createFrameController(args);

    vi.mocked(listenToFrame).mockImplementationOnce(() => {
      throw new TypeError('Not a function');
    });

    expect(await controller.show(page('one'))).toBe(true);
    expect(onOverlayNeeded).toHaveBeenCalledWith(true);
    expect(consoleError).toHaveBeenCalled();
    expect(await controller.show(page('two'))).toBe(true);
    consoleError.mockRestore();
  });

  test('drops a page superseded or shown after the frame is gone', async () => {
    const iframe = createFrame();
    const args = { iframe, locale: 'en', onLoad: vi.fn(), onOverlayNeeded: vi.fn() };
    const controller = createFrameController(args);
    const first = controller.show(page('one'));
    const second = controller.show(page('two'));

    expect(await first).toBe(false);
    expect(await second).toBe(true);

    const third = controller.show(page('three'));

    controller.destroy();
    expect(await third).toBe(false);
    expect(dispose).toHaveBeenCalled();
  });
});
