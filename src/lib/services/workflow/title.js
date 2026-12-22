import { truncateText } from '$lib/services/backends/git/shared/commit-template';
import { createCommitMessage } from '$lib/services/backends/git/shared/commits';

/**
 * @import { CommitOptions, FileChange } from '$lib/types/private';
 */

/**
 * Maximum length of a pull request title: the 255 characters the Git hosts accept, less the longest
 * draft prefix added to it later, which is GitLab’s. See `createDraftTitleCodec()`.
 */
const MAX_TITLE_LENGTH = 255 - 'Draft: '.length;

/**
 * Create the title of a workflow pull request, which is its commit message, cut to the length the
 * Git hosts accept. The commit message itself isn’t cut.
 * @param {FileChange[]} changes File changes to be saved.
 * @param {CommitOptions} options Commit options.
 * @returns {string} Title.
 */
export const createPullRequestTitle = (changes, options) =>
  truncateText(createCommitMessage(changes, options), MAX_TITLE_LENGTH);
