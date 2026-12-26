/**
 * How long to wait for YouTube, in milliseconds.
 */
const REQUEST_TIMEOUT = 10000;

/**
 * Create a signal that cancels a request to YouTube if it takes too long, or once the given signal
 * is aborted.
 * @param {AbortSignal} [signal] Signal of the caller.
 * @returns {AbortSignal} Signal for the request.
 */
export const createRequestSignal = (signal) => {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT);

  return signal ? AbortSignal.any([signal, timeout]) : timeout;
};
