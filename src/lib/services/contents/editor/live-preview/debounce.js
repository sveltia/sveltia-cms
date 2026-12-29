import { UPDATE_DELAY } from '$lib/services/contents/editor/live-preview/constants';

/**
 * Create a function that runs once calls to it have stopped for a while.
 * @param {() => void} task Function to run.
 * @param {number} [delay] Quiet time in milliseconds.
 * @returns {{ schedule: () => void, cancel: () => void }} Debouncer.
 */
export const createDebouncer = (task, delay = UPDATE_DELAY) => {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  /**
   * Forget the scheduled run, if any.
   */
  const cancel = () => {
    clearTimeout(timer);
  };

  return {
    /**
     * Run the task after the delay, instead of any run scheduled before.
     */
    schedule: () => {
      cancel();
      timer = setTimeout(task, delay);
    },
    cancel,
  };
};
