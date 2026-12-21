import { fetchAdditions } from '$lib/services/additions/api';
import { getAdditionsURL } from '$lib/services/app/additions';
import { onReconnect } from '$lib/services/app/connectivity';
import { user } from '$lib/services/user/account.svelte';
import { createGeneration } from '$lib/services/utils/generation';

/**
 * Delays before each reconnection attempt. The last one repeats.
 */
export const RECONNECT_DELAYS = [1000, 2000, 5000, 10_000, 30_000];
/**
 * How long a connection has to stay open before the backoff starts again from the shortest delay,
 * so a service that drops every connection right after it opens isn’t asked for one every second.
 */
export const STABLE_CONNECTION_TIME = 30_000;

/**
 * State of the WebSocket connection to Sveltia CMS Additions, which shares entry locks, presence,
 * comment counts and credential changes.
 */
export const socketState = $state({
  /**
   * Connection state. `unavailable` while the service can’t be reached.
   * @type {'disconnected' | 'connecting' | 'connected' | 'unavailable'}
   */
  status: 'disconnected',
});

/** @type {WebSocket | undefined} */
let socket;
let reconnectAttempts = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let reconnectTimer;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let stableTimer;
/** Whether a connection is being opened, while its ticket is requested. */
let connecting = false;
/** Bumped on every disconnection, so a connection opened in the meantime is dropped. */
const generation = createGeneration();
/**
 * Handlers of the messages on the socket, by message type, then by the module that handles it.
 * @type {Map<string, Map<string, (message: any) => void>>}
 */
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const socketListeners = new Map();

/**
 * Handle a type of message the socket sends, e.g. `changed` for a lock or `comments` for a comment
 * count. Each module has one handler of a type, which another call replaces. The `snapshot` message
 * comes first on every connection; the `connected` type is sent after it, with no data, so a
 * listener can catch up with what it missed.
 * @param {string} type Message type.
 * @param {(message: any) => void} handler Handler.
 * @param {string} [owner] Module that handles it, so several can handle the same type, e.g.
 * `connected`.
 */
export const onSocketMessage = (type, handler, owner = '') => {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const handlers = socketListeners.get(type) ?? new Map();

  handlers.set(owner, handler);
  socketListeners.set(type, handlers);
};

/**
 * Call the handlers of a message, each on its own.
 * @param {any} message Message.
 */
const dispatch = (message) => {
  socketListeners.get(message.type)?.forEach((handler) => {
    // One module’s failure doesn’t keep the others from the message
    try {
      handler(message);
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
    }
  });
};

/**
 * Send a message if connected. Nothing is sent otherwise: whatever needs it again, e.g. a lock, is
 * sent once the `snapshot` of the next connection arrives.
 * @param {Record<string, any>} message Message.
 */
export const sendSocketMessage = (message) => {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
};

/**
 * Handle a message from the service.
 * @param {any} message Message.
 */
const handleMessage = (message) => {
  if (message.type === 'snapshot') {
    socketState.status = 'connected';
    clearTimeout(stableTimer);
    stableTimer = setTimeout(() => {
      reconnectAttempts = 0;
    }, STABLE_CONNECTION_TIME);
  }

  dispatch(message);

  if (message.type === 'snapshot') {
    dispatch({ type: 'connected' });
  }
};

/**
 * Connect to Sveltia CMS Additions, if the user is signed in to it. The connection is opened again
 * after it drops, e.g. when the service is deployed, with backoff.
 * @returns {Promise<void>}
 */
export const connectSocket = async () => {
  const sessionToken = user.account?.refreshToken;

  if (socket || connecting || !sessionToken) {
    return;
  }

  const isCurrent = generation.capture();

  clearTimeout(reconnectTimer);
  connecting = true;
  socketState.status = 'connecting';

  /** @type {WebSocket} */
  let ws;

  try {
    const { ticket } = await fetchAdditions('/v1/socket/ticket', {
      method: 'POST',
      token: sessionToken,
    });

    // The user signed out while the ticket was on its way
    if (!isCurrent()) {
      return;
    }

    ws = new WebSocket(
      `${getAdditionsURL().replace(/^http/, 'ws')}/v1/socket?ticket=${encodeURIComponent(ticket)}`,
    );
  } catch (/** @type {any} */ ex) {
    if (isCurrent()) {
      // The session is no longer valid, or the user isn’t allowed to connect: trying again won’t
      // change that, unless the session has been replaced meanwhile, e.g. by a password change
      const refused = [401, 403].includes(ex.cause?.status);
      // The user is still signed in, as the connection is current
      const { refreshToken } = /** @type {{ refreshToken?: string }} */ (user.account);

      if (refused && refreshToken === sessionToken) {
        socketState.status = 'unavailable';
      } else {
        // eslint-disable-next-line no-use-before-define
        scheduleReconnect();
      }
    }

    return;
  } finally {
    // A connection opened since, e.g. after signing in again, is left to finish
    if (isCurrent()) {
      connecting = false;
    }
  }

  socket = ws;

  ws.addEventListener('message', ({ data }) => {
    // A message still arriving on a socket closed on purpose, e.g. when signing out, would bring
    // back what has been forgotten since
    if (socket !== ws) {
      return;
    }

    try {
      handleMessage(JSON.parse(data));
    } catch {
      // Ignore a message that can’t be read
    }
  });

  ws.addEventListener('close', () => {
    // Replaced or disconnected on purpose
    if (socket !== ws) {
      return;
    }

    socket = undefined;
    // The connection didn’t stay open long enough to start the backoff over
    clearTimeout(stableTimer);
    // eslint-disable-next-line no-use-before-define
    scheduleReconnect();
  });
};

/**
 * Try connecting again after a delay.
 */
const scheduleReconnect = () => {
  socketState.status = 'unavailable';

  const delay = RECONNECT_DELAYS[Math.min(reconnectAttempts, RECONNECT_DELAYS.length - 1)];

  reconnectAttempts += 1;
  reconnectTimer = setTimeout(() => {
    connectSocket();
  }, delay);
};

/**
 * Disconnect, e.g. when signing out. A connection still being opened is dropped once it’s ready.
 */
export const disconnectSocket = () => {
  const ws = socket;

  clearTimeout(reconnectTimer);
  clearTimeout(stableTimer);
  generation.bump();
  // A connection still being opened is dropped, so the next one doesn’t wait for it
  connecting = false;
  socket = undefined;
  reconnectAttempts = 0;
  ws?.close(1000);
  socketState.status = 'disconnected';
};

/**
 * Connect as soon as the browser is back online, rather than after what’s left of the delay, which
 * has grown while the user was offline. A connection that’s still open is left as it is.
 */
const reconnectNow = () => {
  reconnectAttempts = 0;
  connectSocket();
};

/**
 * Keep the socket connected for as long as the user is signed in. Its listeners, e.g. for locks
 * and comments, are registered first, so none of them misses the first `snapshot`.
 * @returns {() => void} Function that disconnects it.
 */
export const startSocket = () => {
  connectSocket();

  const stopListening = onReconnect(reconnectNow);

  return () => {
    stopListening();
    disconnectSocket();
  };
};
