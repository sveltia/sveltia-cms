import { checkForRemoteChanges } from '$lib/services/backends/refresh';

/**
 * Check the repository for changes like {@link checkForRemoteChanges}, but log a failure rather
 * than throw it. It’s for a check that is a nicety, e.g. one made to work with the latest content
 * before a commit: if it fails, the backend still has the last word on the commit.
 * @param {Parameters<typeof checkForRemoteChanges>[0]} [options] Options.
 * @returns {Promise<boolean>} Whether the check has succeeded, even if it was skipped.
 */
export const tryCheckForRemoteChanges = async (options) => {
  try {
    await checkForRemoteChanges(options);

    return true;
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.error('Failed to check the repository for changes.', ex);

    return false;
  }
};
