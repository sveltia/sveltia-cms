/**
 * Pair the opening and closing tags or delimiters of elements that can be nested in themselves, in
 * a single pass over them.
 */

/**
 * Create a state that pairs each opening token with the closing one that brings the depth back to
 * what it was before it. A closing token without an opening one is ignored.
 * @param {(opener: number, end: number) => void} onPair Function called with the key of each
 * opening token that is closed, and the end of the closing one.
 * @returns {{
 * open: () => number,
 * wait: (depth: number, opener: number) => void,
 * close: (end: number) => void,
 * }} Functions: `open` adds a level and returns the depth before it, `wait` pairs the given key
 * with the closing token that brings the depth back to the given one, and `close` removes a level.
 */
export const createPairing = (onPair) => {
  let depth = 0;
  /** @type {Map<number, number[]>} */
  const waiting = new Map();

  return {
    /**
     * Add a level.
     * @returns {number} Depth before it.
     */
    open: () => {
      depth += 1;

      return depth - 1;
    },
    /**
     * Wait for the depth to come down to the given one.
     * @param {number} target Depth.
     * @param {number} opener Key of the opening token.
     */
    wait: (target, opener) => {
      const openers = waiting.get(target);

      if (openers) {
        openers.push(opener);
      } else {
        waiting.set(target, [opener]);
      }
    },
    /**
     * Remove a level.
     * @param {number} end End of the closing token.
     */
    close: (end) => {
      depth -= 1;
      waiting.get(depth)?.forEach((opener) => {
        onPair(opener, end);
      });
      waiting.delete(depth);
    },
  };
};
