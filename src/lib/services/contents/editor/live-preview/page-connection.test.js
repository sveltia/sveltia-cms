// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createPageConnection } from '$lib/services/contents/editor/live-preview/page-connection';

const ORIGIN = 'https://site.example';
const ready = { type: 'sveltia-cms:ready', version: 1 };

/**
 * Create a fake end of a channel.
 * @returns {any} Port.
 */
const createPort = () =>
  Object.assign(new EventTarget(), { postMessage: vi.fn(), close: vi.fn(), onmessage: null });

/**
 * Set up a connection with a fake frame.
 * @param {object} [options] Options.
 * @param {boolean} [options.opaque] Whether the frame is opaque.
 * @returns {any} Handles.
 */
const setUp = ({ opaque = false } = {}) => {
  const contentWindow = { postMessage: vi.fn() };
  const frame = new EventTarget();
  const iframe = /** @type {any} */ (Object.assign(frame, { contentWindow, src: '' }));

  const callbacks = {
    onReady: vi.fn(),
    onTimeout: vi.fn(),
    onLost: vi.fn(),
    onEscape: vi.fn(),
    onFocus: vi.fn(),
    onEscapeKey: vi.fn(),
  };

  const connection = createPageConnection({ iframe, opaque, ...callbacks });
  const port = createPort();

  /**
   * Send a message as the frame would.
   * @param {any} data Data.
   * @param {object} [options] Options.
   * @param {string} [options.origin] Message origin.
   * @param {any} [options.source] Message source.
   * @param {any[]} [options.ports] Ports sent along.
   */
  const receive = (
    data,
    { origin = opaque ? 'null' : ORIGIN, source = contentWindow, ports = [port] } = {},
  ) => {
    const event = new Event('message');

    Object.defineProperties(event, {
      data: { value: data },
      origin: { value: origin },
      source: { value: source },
      ports: { value: ports },
    });
    window.dispatchEvent(event);
  };

  /**
   * Fire the frame’s `load` event.
   * @returns {boolean} Result.
   */
  const load = () => iframe.dispatchEvent(new Event('load'));

  return { iframe, contentWindow, connection, port, receive, load, ...callbacks };
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each([
  ['a page on another origin', false],
  ['an opaque frame', true],
])('createPageConnection() with %s', (_name, opaque) => {
  test('only takes `ready` from the frame at the origin of its page', () => {
    const { connection, receive, onReady, iframe, contentWindow, port } = setUp({ opaque });

    receive(ready);
    connection.navigate(`${ORIGIN}/a/`);
    expect(iframe.src).toBe(`${ORIGIN}/a/`);
    receive(ready, { origin: 'https://other.example' });
    receive(ready, { origin: opaque ? ORIGIN : 'null' });
    receive(ready, { source: /** @type {any} */ ({}) });
    receive({ type: 'sveltia-cms:ready', version: 2 });
    receive({ type: 'sveltia-cms:focus', keyPath: 'a' });
    receive(undefined);
    connection.post({ type: 'x' });
    expect(onReady).not.toHaveBeenCalled();
    expect(port.postMessage).not.toHaveBeenCalled();

    receive(ready);
    expect(onReady).toHaveBeenCalledOnce();
    connection.post({ type: 'x' });
    expect(port.postMessage).toHaveBeenCalledWith({ type: 'x' });
    expect(contentWindow.postMessage).not.toHaveBeenCalled();
  });

  test('takes requests to focus a field over the port only', () => {
    const { connection, receive, onFocus, port } = setUp({ opaque });

    connection.navigate(`${ORIGIN}/a/`);
    receive(ready);
    port.onmessage({ data: { type: 'sveltia-cms:focus', keyPath: 'a' } });
    port.onmessage({ data: { type: 'sveltia-cms:focus', keyPath: 1 } });
    port.onmessage({ data: undefined });
    receive({ type: 'sveltia-cms:focus', keyPath: 'b' });
    expect(onFocus).toHaveBeenCalledExactlyOnceWith('a');
  });

  test('takes the Escape key over the port only', () => {
    const { connection, receive, onEscapeKey, port } = setUp({ opaque });

    connection.navigate(`${ORIGIN}/a/`);
    receive(ready);
    receive({ type: 'sveltia-cms:escape' });
    expect(onEscapeKey).not.toHaveBeenCalled();
    port.onmessage({ data: { type: 'sveltia-cms:escape' } });
    expect(onEscapeKey).toHaveBeenCalledOnce();
  });

  test.each([
    ['a second `ready`', (/** @type {any} */ { receive }) => receive(ready, { ports: [] })],
    [
      'the port being closed',
      (/** @type {any} */ { port }) => port.dispatchEvent(new Event('close')),
    ],
    ['another document', (/** @type {any} */ { load }) => [load(), load()]],
  ])('closes the port for good on %s', (_case, act) => {
    const handles = setUp({ opaque });
    const { connection, receive, onLost, onReady, port } = handles;

    connection.navigate(`${ORIGIN}/a/`);
    receive(ready);
    act(handles);
    expect(onLost).toHaveBeenCalledOnce();
    expect(port.close).toHaveBeenCalled();

    const next = createPort();

    receive(ready, { ports: [next] });
    connection.post({ type: 'x' });
    expect(onReady).toHaveBeenCalledOnce();
    expect(port.postMessage).not.toHaveBeenCalled();
    expect(next.postMessage).not.toHaveBeenCalled();
  });

  test('takes the first `load` as the page itself, before or after `ready`', () => {
    const before = setUp({ opaque });

    before.connection.navigate(`${ORIGIN}/a/`);
    before.load();
    before.receive(ready);
    expect(before.onLost).not.toHaveBeenCalled();
    before.load();
    expect(before.onLost).toHaveBeenCalledOnce();
    before.connection.destroy();

    const after = setUp({ opaque });

    after.connection.navigate(`${ORIGIN}/a/`);
    after.receive(ready);
    after.load();
    expect(after.onLost).not.toHaveBeenCalled();
    after.connection.destroy();
  });

  test('gives up on a page that redirects before getting ready', () => {
    const { connection, load, onLost } = setUp({ opaque });

    connection.navigate(`${ORIGIN}/a/`);
    load();
    load();
    expect(onLost).toHaveBeenCalledOnce();
  });

  test('refuses a `ready` without a port', () => {
    const { connection, receive, onLost, onReady } = setUp({ opaque });

    connection.navigate(`${ORIGIN}/a/`);
    receive(ready, { ports: [] });
    expect(onLost).toHaveBeenCalledOnce();
    expect(onReady).not.toHaveBeenCalled();
  });

  test('gives up on a page that doesn’t get ready, but takes it if it does later', () => {
    const { connection, load, receive, onTimeout, onReady } = setUp({ opaque });

    connection.navigate(`${ORIGIN}/a/`);
    load();
    vi.advanceTimersByTime(5000);
    expect(onTimeout).toHaveBeenCalledOnce();
    receive(ready);
    expect(onReady).toHaveBeenCalledOnce();
  });

  test('closes the port and stops listening once destroyed', () => {
    const { connection, receive, load, onTimeout, onReady, onLost, port } = setUp({ opaque });

    connection.navigate(`${ORIGIN}/a/`);
    receive(ready);
    connection.destroy();
    expect(port.close).toHaveBeenCalled();
    receive(ready);
    load();
    load();
    vi.advanceTimersByTime(5000);
    expect(onReady).toHaveBeenCalledOnce();
    expect(onLost).not.toHaveBeenCalled();
    expect(onTimeout).not.toHaveBeenCalled();
  });

  test('gives up on a frame that has a page on the CMS’s origin', () => {
    const { connection, iframe, load, receive, onEscape, onLost, onTimeout, port } = setUp({
      opaque,
    });

    iframe.contentDocument = { URL: 'about:blank' };
    load();
    connection.navigate(`${ORIGIN}/a/`);
    load();
    expect(onEscape).not.toHaveBeenCalled();
    receive(ready);
    iframe.contentDocument = { URL: 'http://localhost/a/' };
    load();
    expect(onEscape).toHaveBeenCalledOnce();
    expect(onLost).not.toHaveBeenCalled();
    connection.post({ type: 'x' });
    expect(port.postMessage).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});

describe('createPageConnection() pinging the page', () => {
  let hidden = false;

  beforeEach(() => {
    hidden = false;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      /**
       * Test double.
       * @returns {boolean} Result.
       */
      get: () => hidden,
    });
  });

  afterEach(() => {
    delete (/** @type {any} */ (document).hidden);
  });

  /**
   * Set up a live connection.
   * @returns {any} Handles.
   */
  const connect = () => {
    const handles = setUp();

    handles.connection.navigate(`${ORIGIN}/a/`);
    handles.receive(ready);

    return handles;
  };

  const ping = { type: 'sveltia-cms:ping' };
  const pong = { data: { type: 'sveltia-cms:pong' } };

  test('keeps a page that answers', () => {
    const { port, onLost } = connect();

    port.postMessage.mockImplementation(() => port.onmessage(pong));
    vi.advanceTimersByTime(60000);
    expect(port.postMessage).toHaveBeenCalledWith(ping);
    expect(onLost).not.toHaveBeenCalled();
  });

  test('loses a page that stops answering, but not at once', () => {
    const { port, onLost } = connect();

    vi.advanceTimersByTime(2000);
    port.onmessage(pong);
    vi.advanceTimersByTime(8000);
    expect(onLost).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(onLost).toHaveBeenCalledOnce();
    expect(port.close).toHaveBeenCalled();
    vi.advanceTimersByTime(60000);
    expect(onLost).toHaveBeenCalledOnce();
  });

  test('doesn’t count the time the CMS is hidden', () => {
    const { port, onLost } = connect();

    vi.advanceTimersByTime(8000);
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    port.postMessage.mockClear();
    vi.advanceTimersByTime(60000);
    expect(port.postMessage).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(8000);
    expect(onLost).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(onLost).toHaveBeenCalledOnce();
  });

  test('counts pings, not time, as timers can be throttled or the computer asleep', () => {
    const { onLost } = connect();

    vi.setSystemTime(Date.now() + 3600000);
    vi.advanceTimersByTime(2000);
    expect(onLost).not.toHaveBeenCalled();
  });

  test('stops once destroyed', () => {
    const { connection, port, onLost } = connect();

    connection.destroy();
    vi.advanceTimersByTime(60000);
    expect(port.postMessage).not.toHaveBeenCalled();
    expect(onLost).not.toHaveBeenCalled();
  });
});
