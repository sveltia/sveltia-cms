/**
 * Probe counting how many calls of the functions it tracks are in progress at once, to check a
 * concurrency limit.
 * @typedef {object} ConcurrencyProbe
 * @property {number} max Largest number of calls in progress at once so far.
 * @property {<A extends any[], R>(fn: (...args: A) => R | Promise<R>) => (...args: A) =>
 * Promise<R>} track Wrap the given function so its calls are counted while they’re in progress.
 * Each call yields once before running the function, so the calls started along with it are
 * counted too.
 */

/**
 * Create a {@link ConcurrencyProbe}.
 * @returns {ConcurrencyProbe} Probe.
 */
export const createConcurrencyProbe = () => {
  let inFlight = 0;
  /** @type {ConcurrencyProbe} */
  const probe = { max: 0, track: /** @type {any} */ (undefined) };

  /**
   * Wrap the given function so its calls are counted while they’re in progress.
   * @template {any[]} A
   * @template R
   * @param {(...args: A) => R | Promise<R>} fn Function.
   * @returns {(...args: A) => Promise<R>} Wrapped function.
   */
  probe.track =
    (fn) =>
    async (...args) => {
      inFlight += 1;
      probe.max = Math.max(probe.max, inFlight);

      try {
        await Promise.resolve();

        return await fn(...args);
      } finally {
        inFlight -= 1;
      }
    };

  return probe;
};

/**
 * Create a one-byte file whose reads the given probe counts.
 * @param {ConcurrencyProbe} probe Probe.
 * @param {string} [name] File name.
 * @returns {File} File.
 */
export const createTrackedFile = (probe, name = 'a.bin') => {
  const file = new File(['x'], name);

  file.arrayBuffer = probe.track(async () => new ArrayBuffer(1));

  return file;
};
