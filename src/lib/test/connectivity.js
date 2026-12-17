/**
 * Pretend the browser has lost its network connection, or is back online.
 * @param {boolean} online Whether the browser is online.
 */
export const setOnline = (online) => {
  Object.defineProperty(navigator, 'onLine', { value: online, configurable: true });
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
};
