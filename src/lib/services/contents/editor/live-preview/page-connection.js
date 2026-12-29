import {
  PAGE_MAX_UNANSWERED_PINGS,
  PAGE_PING_INTERVAL,
  PAGE_READY_TIMEOUT,
  PROTOCOL_VERSION,
} from '$lib/services/contents/editor/live-preview/constants';

/**
 * @typedef {object} PageConnection
 * @property {(url: string) => void} navigate Load a page, and wait for it to say it can receive
 * drafts. It can only be called once, as a new page needs a new frame.
 * @property {(message: Record<string, any>) => void} post Send a message, unless the page isn’t
 * connected.
 * @property {() => void} destroy Stop listening and close the channel.
 */

/**
 * Talk to a page loaded in the preview frame. The page sends a `MessagePort` along with `ready`,
 * and everything afterwards goes over the port, so it only reaches the document that sent it.
 * Nothing is ever posted to the frame’s window. A page on the CMS’s own origin is loaded without
 * `allow-same-origin`, so a script in a draft can’t reach the CMS; it has an opaque origin, whose
 * messages come from `null`.
 *
 * A frame accepts one `ready`. Another one, another document loading in the frame, or the page no
 * longer answering pings loses the page, and the caller has to start over with a new frame.
 * @param {object} args Arguments.
 * @param {HTMLIFrameElement} args.iframe Frame.
 * @param {boolean} args.opaque Whether the frame is sandboxed without `allow-same-origin`.
 * @param {() => void} args.onReady Function called when the page can receive drafts.
 * @param {() => void} args.onTimeout Function called when the page doesn’t say so in time.
 * @param {() => void} args.onLost Function called when the page can no longer be trusted, e.g.
 * after a link was followed. The connection is closed for good.
 * @param {() => void} args.onEscape Function called when the frame that has `allow-same-origin`
 * has loaded a page on the CMS’s own origin, e.g. after a redirect.
 * @param {(keyPath: string) => void} args.onFocus Function called when the page asks for a field
 * to be highlighted.
 * @param {() => void} args.onEscapeKey Function called when the page says the Escape key has been
 * pressed in it, which the CMS can’t see on its own.
 * @returns {PageConnection} Connection.
 */
export const createPageConnection = ({
  iframe,
  opaque,
  onReady,
  onTimeout,
  onLost,
  onEscape,
  onFocus,
  onEscapeKey,
}) => {
  /** @type {string | undefined} Origin of the page’s messages. */
  let origin;
  /** @type {MessagePort | undefined} */
  let port;
  /** Whether the frame has loaded a document since it was told to load the page. */
  let loaded = false;
  /** Whether the page has been lost, after which nothing is listened to. */
  let lost = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let pinger;
  /** Number of pings sent since the page last answered. */
  let unanswered = 0;

  /**
   * Stop talking to the page.
   */
  const close = () => {
    clearTimeout(timer);
    clearInterval(pinger);
    port?.close();
    port = undefined;
    lost = true;
  };

  /**
   * Give up the page.
   */
  const lose = () => {
    close();
    onLost();
  };

  /**
   * Check the page is still there, which another site the frame has been taken to can’t pretend,
   * as it doesn’t have the port. Nothing is counted while the CMS is hidden.
   */
  const ping = () => {
    if (document.hidden) {
      return;
    }

    if (unanswered >= PAGE_MAX_UNANSWERED_PINGS) {
      lose();

      return;
    }

    unanswered += 1;
    port?.postMessage({ type: 'sveltia-cms:ping' });
  };

  /**
   * Give the page the full time again once the CMS is shown or hidden.
   */
  const handleVisibilityChange = () => {
    unanswered = 0;
  };

  /**
   * Handle a message from the page over the port.
   * @param {MessageEvent} event Event.
   */
  const handleMessage = ({ data }) => {
    const { type, keyPath } = data ?? {};

    if (type === 'sveltia-cms:pong') {
      unanswered = 0;
    } else if (type === 'sveltia-cms:focus' && typeof keyPath === 'string') {
      onFocus(keyPath);
    } else if (type === 'sveltia-cms:escape') {
      onEscapeKey();
    }
  };

  /**
   * Handle a message posted to the CMS’s window.
   * @param {MessageEvent} event Event.
   */
  const listener = (event) => {
    if (!origin || lost || event.origin !== origin || event.source !== iframe.contentWindow) {
      return;
    }

    const { type, version } = event.data ?? {};

    if (type !== 'sveltia-cms:ready' || version !== PROTOCOL_VERSION) {
      return;
    }

    const [newPort] = event.ports;

    if (port || !newPort) {
      newPort?.close();
      lose();

      return;
    }

    clearTimeout(timer);
    port = newPort;
    port.onmessage = handleMessage;
    // Fired where supported once the document holding the other end is gone
    port.addEventListener('close', lose);
    pinger = setInterval(ping, PAGE_PING_INTERVAL);
    onReady();
  };

  /**
   * Notice another document in the frame.
   */
  const handleLoad = () => {
    // A document that can be read is one on the CMS’s origin, which a frame with
    // `allow-same-origin` must never be given. The opaque frame has none
    const { contentDocument } = iframe;

    if (contentDocument?.URL === 'about:blank' || lost || !origin) {
      return;
    }

    if (contentDocument) {
      close();
      onEscape();

      return;
    }

    // The first one is the page itself, which can say it’s ready before or after
    if (loaded) {
      lose();
    }

    loaded = true;
  };

  window.addEventListener('message', listener);
  iframe.addEventListener('load', handleLoad);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return {
    /**
     * Load the page.
     * @param {string} url Page URL.
     */
    navigate: (url) => {
      origin = opaque ? 'null' : new URL(url).origin;
      timer = setTimeout(onTimeout, PAGE_READY_TIMEOUT);
      iframe.src = url;
    },
    /**
     * Send a message.
     * @param {Record<string, any>} message Message.
     */
    post: (message) => {
      port?.postMessage(message);
    },
    /**
     * Stop listening and close the channel.
     */
    destroy: () => {
      close();
      window.removeEventListener('message', listener);
      iframe.removeEventListener('load', handleLoad);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    },
  };
};
