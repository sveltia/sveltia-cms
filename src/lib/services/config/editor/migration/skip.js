/**
 * Tell why a content file is left as it is when the content is updated along with the
 * configuration.
 */

/**
 * @import { MigrationSkipReason } from '$lib/types/private';
 */

/**
 * A file that must be left as it is.
 */
export class SkipError extends Error {
  /**
   * Create an error.
   * @param {MigrationSkipReason} reason Reason.
   */
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

/**
 * Get the reason files are skipped after an error thrown while planning their update. An unexpected
 * error is logged.
 * @param {unknown} ex Error.
 * @returns {MigrationSkipReason} Reason.
 */
export const getSkipReason = (ex) => {
  if (ex instanceof SkipError) {
    return ex.reason;
  }

  // eslint-disable-next-line no-console
  console.error(ex);

  return 'failed';
};
