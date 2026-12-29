import { createAssetURLResolver } from '$lib/services/contents/editor/live-preview/asset-urls';
import {
  parsePreviewDocument,
  serializeDocument,
} from '$lib/services/contents/editor/live-preview/frame-document';
import {
  listenToFrame,
  receivesFrameEvents,
} from '$lib/services/contents/editor/live-preview/interaction';
import { morphKeepingScroll } from '$lib/services/contents/editor/live-preview/morph';
import { createLatestGuard } from '$lib/services/utils/scheduling';

/**
 * @import { PreviewAsset } from '$lib/services/contents/editor/live-preview/draft-data';
 * @import { Entry, InternalLocaleCode } from '$lib/types/private';
 */

/**
 * @typedef {object} RenderedPage
 * @property {string} html Complete HTML document.
 * @property {string} pageURL URL of the page.
 * @property {PreviewAsset[]} assets New files.
 * @property {Map<string, string>} movedFolders Folders the entry is leaving.
 * @property {Entry} [entry] Entry being previewed, published or not.
 */

/**
 * Create a controller of the sandboxed frame the rendered pages are shown in.
 * @param {object} args Arguments.
 * @param {HTMLIFrameElement} args.iframe Frame, which scripts can’t run in.
 * @param {InternalLocaleCode} args.locale Locale shown.
 * @param {() => void} args.onLoad Function called once the first page has been loaded.
 * @param {(needed: boolean) => void} args.onOverlayNeeded Function called with whether the frame’s
 * events have to be handled with an overlay.
 * @returns {{ show: (page: RenderedPage) => Promise<boolean>, destroy: () => void }} Controller.
 * `show()` resolves with whether the page has been shown rather than superseded by a later one.
 */
export const createFrameController = ({ iframe, locale, onLoad, onOverlayNeeded }) => {
  const resolver = createAssetURLResolver();
  const latest = createLatestGuard();
  /** @type {Promise<void> | undefined} */
  let loading;
  let destroyed = false;
  /** @type {Document | null} Document the pages are merged into. */
  let loadedDocument = null;
  /** Whether that document was loaded with declarative shadow roots, which merging would keep. */
  let loadedShadowRoots = false;
  /** Stop waiting to give the scroll position back after the last merge. */
  let stopKeepingScroll = () => {};

  /**
   * Load a page into the frame, keeping the scroll position of the one it replaces.
   * @param {Document} doc Document.
   * @returns {Promise<void>} Promise resolved once loaded.
   */
  const load = (doc) =>
    new Promise((resolve) => {
      // A frame that has left for another origin, which has no document within reach, throws on
      // reading its scroll position
      const { scrollX = 0, scrollY = 0 } = (iframe.contentDocument && iframe.contentWindow) || {};
      const hasShadowRoots = !!doc.querySelector('template[shadowrootmode]');

      iframe.addEventListener(
        'load',
        () => {
          const frameDocument = /** @type {Document} */ (iframe.contentDocument);

          loadedDocument = frameDocument;
          loadedShadowRoots = hasShadowRoots;

          let received = false;

          // The overlay keeps the links from being followed if this fails. The page has to count as
          // loaded in any case, or the ones after it would wait for it
          try {
            received = receivesFrameEvents(frameDocument);

            if (received) {
              listenToFrame(frameDocument, locale);
            }
          } catch (ex) {
            received = false;
            // eslint-disable-next-line no-console
            console.error(ex);
          }

          onOverlayNeeded(!received);
          onLoad();
          // After `onLoad()`, as Scroll Synchronization scrolls a frame to the top when it takes it
          iframe.contentWindow?.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
          resolve();
        },
        { once: true },
      );
      iframe.srcdoc = serializeDocument(doc);
    });

  return {
    /**
     * Show a rendered page.
     * @param {RenderedPage} page Page.
     * @returns {Promise<boolean>} Whether it has been shown.
     */
    show: async ({ html, pageURL, assets, movedFolders, entry }) => {
      const isLatest = latest.next();
      const doc = parsePreviewDocument(html, pageURL);
      const release = await resolver.resolve({ doc, assets, movedFolders, entry });

      await loading;

      if (destroyed || !isLatest()) {
        return false;
      }

      // The frame can have left the page, e.g. with a link followed with the keyboard in WebKit,
      // in which case it’s loaded again. So is a page with declarative shadow roots, which are only
      // attached while a page is loaded, not while it’s merged, and the page after it, as merging
      // would leave them in place
      if (
        loading &&
        iframe.contentDocument === loadedDocument &&
        !loadedShadowRoots &&
        !doc.querySelector('template[shadowrootmode]')
      ) {
        stopKeepingScroll();
        stopKeepingScroll = morphKeepingScroll(/** @type {Window} */ (iframe.contentWindow), doc);
      } else {
        loading = load(doc);
        await loading;
      }

      release();

      return true;
    },
    /**
     * Release the blob URLs.
     */
    destroy: () => {
      destroyed = true;
      stopKeepingScroll();
      resolver.dispose();
    },
  };
};
