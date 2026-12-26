/**
 * @typedef {object} TaskQueue
 * @property {<T>(task: () => Promise<T>) => Promise<T>} run Run a task once the ones queued before
 * it have settled, whether they succeeded or not. The result is that of the task.
 * @property {() => Promise<unknown> | undefined} wait Wait for the queued tasks. Without one,
 * nothing is returned, so the caller isn’t delayed.
 */

/**
 * Create a queue that runs asynchronous tasks one at a time, for those sharing a global state.
 * @returns {TaskQueue} Queue.
 */
export const createTaskQueue = () => {
  /** Number of queued tasks that haven’t settled yet. */
  let pendingCount = 0;
  /**
   * Promise that settles once the last queued task has.
   * @type {Promise<unknown>}
   */
  let lastTask = Promise.resolve();

  return {
    // eslint-disable-next-line jsdoc/require-jsdoc
    run: (task) => {
      pendingCount += 1;

      const result = lastTask.then(task).finally(() => {
        pendingCount -= 1;
      });

      lastTask = result.catch(() => undefined);

      return result;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    wait: () => (pendingCount ? lastTask : undefined),
  };
};
