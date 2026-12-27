/*
 * The state of something sent to the Git service from a review component: whether it’s under way,
 * and why it has failed.
 */

/**
 * An action with its progress and failure.
 */
export class ReviewAction {
  /**
   * Whether the action is under way.
   */
  busy = $state(false);

  /**
   * Message of the last failure.
   */
  error = $state('');

  /**
   * Run the action. A failure is logged and kept in {@link ReviewAction.error}.
   * @param {() => Promise<unknown>} action Function that does it.
   * @param {(ex: unknown) => string} getMessage Function that gets the message of a failure.
   * @returns {Promise<boolean>} Whether it has succeeded.
   */
  async run(action, getMessage) {
    this.busy = true;
    this.error = '';

    try {
      await action();

      return true;
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      this.error = getMessage(ex);

      return false;
    } finally {
      this.busy = false;
    }
  }
}
