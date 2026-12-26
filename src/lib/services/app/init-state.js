import { createTaskQueue } from '$lib/services/utils/queue';

/**
 * Whether `CMS.init()` has been called, along with the queue of the tasks that run without it. A
 * leaf module, so a service can read it without importing the app component.
 */

let initialized = false;
/**
 * Queue of the tasks that run without `CMS.init()`.
 */
const taskQueue = createTaskQueue();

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
 */
export const runExclusively = taskQueue.run;

/**
 * Wait for the tasks run with {@link runExclusively}. Without one, nothing is returned, so the
 * caller isn’t delayed.
 */
export const waitForTasks = taskQueue.wait;
