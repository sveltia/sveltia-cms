/**
 * Whether `CMS.init()` has been called, along with the queue of the tasks that run without it. A
 * leaf module, so a service can read it without importing the app component.
 */

let initialized = false;
/**
 * Number of queued tasks that haven’t settled yet.
 */
let pendingCount = 0;
/**
 * Promise that settles once the last queued task has.
 * @type {Promise<unknown>}
 */
let queue = Promise.resolve();

/**
 * Check whether `CMS.init()` has been called.
 * @returns {boolean} Result.
 */
export const isCmsInitialized = () => initialized;

/**
 * Remember that `CMS.init()` has been called.
 */
export const setCmsInitialized = () => {
  initialized = true;
};

/**
 * Run a task once the ones queued before it have settled, whether they succeeded or not.
 * @template T
 * @param {() => Promise<T>} task Task.
 * @returns {Promise<T>} Result of the task.
 */
export const runExclusively = (task) => {
  pendingCount += 1;

  const result = queue.then(task).finally(() => {
    pendingCount -= 1;
  });

  queue = result.catch(() => undefined);

  return result;
};

/**
 * Wait for the queued tasks. Without one, nothing is returned, so the caller isn’t delayed.
 * @returns {Promise<unknown> | undefined} Promise, if a task is queued.
 */
export const waitForTasks = () => (pendingCount ? queue : undefined);
