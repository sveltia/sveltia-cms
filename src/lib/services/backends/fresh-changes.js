import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { ensureVerifiedSession } from '$lib/services/backends/offline-session';
import { tryCheckForRemoteChanges } from '$lib/services/backends/remote-check';

/**
 * @import { CommitOptions, FileChange } from '$lib/types/private';
 */

/**
 * Build changes that rewrite existing files from the content as it is now, for `saveChanges()` to
 * commit. That function checks the repository for someone else’s commits as well, but only once the
 * changes are made: a file built from an older version would then be committed on top of theirs,
 * undoing it, as the backend only knows the commit is based on the latest head.
 *
 * The user is asked for a commit message here if configured, rather than leaving it to
 * `saveChanges()`, as the content can change while they are answering. The changes are then built
 * again, and the answer is in the returned options so they aren’t asked twice.
 * @template {{ changes: FileChange[] }} T
 * @param {object} args Arguments.
 * @param {() => T | Promise<T>} args.build Function that builds the changes from the stores. It can
 * be called twice, so it has to look up the entries each time.
 * @param {(result: T) => CommitOptions} args.getOptions Function that returns the commit options
 * for the changes built.
 * @returns {Promise<T & { options: CommitOptions }>} What `build` has returned the last time, along
 * with the commit options. The user isn’t asked for a message if there are no changes.
 * @throws {Error} When the session can’t be resumed, or the user has cancelled the commit.
 */
export const buildFreshChanges = async ({ build, getOptions }) => {
  // A session started offline is resumed first, which reloads the data, so the files aren’t made
  // from what was cached
  await ensureVerifiedSession();
  await tryCheckForRemoteChanges();

  const result = await build();
  const options = getOptions(result);

  if (!result.changes.length) {
    return { ...result, options };
  }

  const { userMessage } = await promptCommitMessage(result.changes, options);

  if (userMessage === undefined) {
    return { ...result, options };
  }

  await tryCheckForRemoteChanges();

  const newResult = await build();

  return { ...newResult, options: { ...getOptions(newResult), userMessage } };
};
