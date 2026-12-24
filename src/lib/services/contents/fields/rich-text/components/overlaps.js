/**
 * Keep only the outermost matches. When matches overlap, only the one starting first is kept; on a
 * tie, the longest match wins, then the one with the lowest `order`, e.g. of the earliest
 * definition. Any match inside another match is dropped, so a component always receives the raw
 * content of a nested `richtext` field, including any nested component syntax, rather than a
 * partially substituted string. This makes the result independent of the component registration
 * order.
 * @template {{ index: number, end: number, order: number }} T
 * @param {T[]} candidates Candidate matches.
 * @returns {T[]} Non-overlapping matches sorted by position.
 */
export const selectOutermostMatches = (candidates) => {
  let cursor = 0;

  return [...candidates]
    .sort((a, b) => a.index - b.index || b.end - a.end || a.order - b.order)
    .filter((candidate) => {
      if (candidate.index < cursor) {
        return false;
      }

      cursor = candidate.end;

      return true;
    });
};
