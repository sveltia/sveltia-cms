/*
 * Whether the signed-in user has committed to the workflow branch of an entry, a change set or the
 * files of the Asset Library. With Sveltia CMS Additions, the pull request is often opened by a
 * shared bot account, so the commits are what tell who the author is, and the author can’t approve
 * or ask for changes on their own work. This is in the main bundle, as the editor toolbar reads it.
 */

import { backend } from '$lib/services/backends';
import { MAX_FILE_COMMITS } from '$lib/services/backends/git/shared/commits';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { user } from '$lib/services/user/account.svelte';
import { createRawState } from '$lib/services/utils/state.svelte';
import { isBotSession, isOwnCommitEmail } from '$lib/services/workflow/reviews/session';

/**
 * @import { UnpublishedEntry, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * What is under review: an unpublished entry, or the pull request of a change set or of files
 * changed in the Asset Library.
 * @typedef {UnpublishedEntry | WorkflowPullRequest} AuthoredSubject
 */

/**
 * Results read so far, keyed by pull request, head commit and user. A key that is missing hasn’t
 * been read, or reading it has failed; one set to `undefined` can’t be told.
 * @type {{ current: Record<string, boolean | undefined> }}
 */
export const branchAuthors = createRawState({});

/**
 * Get the email address the user’s commits are authored with.
 * @returns {string | undefined} Email address.
 */
const getOwnEmail = () => user.account?.commitAuthor?.email || user.account?.email;

/**
 * Get the pull request of what is under review.
 * @param {AuthoredSubject} subject What is under review.
 * @returns {WorkflowPullRequest} Pull request.
 */
const getPullRequest = (subject) =>
  'workflow' in subject ? subject.workflow.pullRequest : subject;

/**
 * Get the key of the result.
 * @param {AuthoredSubject} subject What is under review.
 * @returns {string} Key.
 */
const getKey = (subject) => {
  const { number, headSHA } = getPullRequest(subject);

  return `${number}:${headSHA}:${getOwnEmail()}`;
};

/**
 * Reads in flight, keyed like {@link branchAuthors}.
 * @type {Set<string>}
 */
const pending = new Set();

/**
 * Check whether the user counts as the author because a commit on the branch is theirs. Only
 * meaningful for a session posting through the bot account; see {@link isBotSession}.
 * @param {AuthoredSubject} subject What is under review.
 * @returns {boolean | undefined} Result, or `undefined` if it isn’t known (yet).
 */
export const getBranchAuthorship = (subject) =>
  isBotSession() ? branchAuthors.current[getKey(subject)] : false;

/**
 * Get the value to pass to `getReviewPermissions()`. Until it’s known, the user is taken to be the
 * author, so they aren’t offered a verdict they may not be allowed to give.
 * @param {AuthoredSubject} subject What is under review.
 * @returns {boolean} Result.
 */
export const isAssumedBranchAuthor = (subject) => getBranchAuthorship(subject) ?? true;

/**
 * Read the commits of the branch to find out whether one is the user’s. Commits also on the
 * configured branch aren’t the work under review. Nothing is read for a session of the user’s own.
 * The history read is capped, so not finding the user in a history that has reached the cap says
 * nothing.
 * @param {AuthoredSubject} subject What is under review.
 * @returns {Promise<void>}
 */
export const loadBranchAuthor = async (subject) => {
  const { branch, headSHA, files } = getPullRequest(subject);
  const fetchFileCommits = backend.current?.fetchFileCommits;
  const key = getKey(subject);

  if (
    !isBotSession() ||
    !fetchFileCommits ||
    !headSHA ||
    !getOwnEmail() ||
    pending.has(key) ||
    Object.hasOwn(branchAuthors.current, key)
  ) {
    return;
  }

  pending.add(key);

  const paths = [
    ...new Set([
      ...('workflow' in subject ? getEntryPaths(subject, { includePrevious: true }) : []),
      ...files.flatMap(({ path, previousPath }) => (previousPath ? [path, previousPath] : [path])),
    ]),
  ];

  try {
    const [published, drafted] = await Promise.all([
      fetchFileCommits(paths),
      fetchFileCommits(paths, { sha: headSHA, branch }),
    ]);

    const shared = new Set(published.map(({ sha }) => sha));

    const found = drafted.some(
      ({ sha, authorEmail }) => !shared.has(sha) && isOwnCommitEmail(authorEmail),
    );

    branchAuthors.current = {
      ...branchAuthors.current,
      // The list is that of all the files together, so this errs on the side of not knowing
      [key]: !found && drafted.length >= MAX_FILE_COMMITS ? undefined : found,
    };
  } catch (/** @type {any} */ ex) {
    // Not stored, so the next time it’s opened tries again
    // eslint-disable-next-line no-console
    console.error(ex);
  } finally {
    pending.delete(key);
  }
};
