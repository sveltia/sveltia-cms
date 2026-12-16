import { encodeBase64 } from '@sveltia/utils/file';
import { sleep } from '@sveltia/utils/misc';

import {
  clearSaveProgress,
  reportCommits,
  reportRetry,
} from '$lib/services/backends/commit-progress';
import { isUploadFailure } from '$lib/services/backends/git/shared/commit-errors';
import { assertBranchNotMoved } from '$lib/services/backends/git/shared/commits';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { getByteSize } from '$lib/services/utils/file';
import { FILE_READ_CONCURRENCY, mapConcurrently } from '$lib/services/utils/scheduling';

/**
 * @import { FileChange } from '$lib/types/private';
 */

/**
 * A file addition in a commit, along with the change it comes from. The contents aren’t encoded
 * until the commit that sends the file is made, see {@link encodeAdditions}, so a large changeset
 * isn’t held in memory twice, as the files and as their encoded copies, all at once.
 * @typedef {object} FileAddition
 * @property {number} index Index of the addition in the changeset. The GitHub backend uses it to
 * alias the file in the query for its new SHA; the GitLab backend to find the change it comes from.
 * @property {string} path File path.
 * @property {number} size Size of the encoded file contents, which the commits are planned with.
 * @property {FileChange['data']} data Original file data.
 */

/**
 * A file addition with its encoded contents, ready to be sent.
 * @typedef {FileAddition & { contents: string }} EncodedFileAddition
 */

/**
 * Options for encoding the file contents.
 * @typedef {object} EncodingOptions
 * @property {boolean} [encodeText] Whether a text file is Base64-encoded too. Default: `true`. The
 * GitLab backend sends text as is.
 */

/**
 * Get the size of the given file data once encoded for a commit request, without encoding it: the
 * length of the Base64 string, or of the text itself if it’s sent as is.
 * @param {FileChange['data']} data File data. `undefined` is taken as an empty file.
 * @param {EncodingOptions} [options] Options.
 * @returns {number} Size.
 */
export const getEncodedSize = (data = '', { encodeText = true } = {}) =>
  typeof data === 'string' && !encodeText ? data.length : 4 * Math.ceil(getByteSize(data) / 3);

/**
 * Encode the given file data for a commit request.
 * @param {FileChange['data']} data File data. `undefined` is taken as an empty file.
 * @param {EncodingOptions} [options] Options.
 * @returns {Promise<string>} Base64-encoded contents, or the text itself if it’s sent as is.
 */
export const encodeContents = async (data = '', { encodeText = true } = {}) =>
  typeof data === 'string' && !encodeText ? data : encodeBase64(data);

/**
 * Create a file addition, sized but not encoded yet.
 * @param {object} args Arguments.
 * @param {number} args.index Index of the addition in the changeset.
 * @param {string} args.path File path.
 * @param {FileChange['data']} args.data File data.
 * @param {EncodingOptions} [options] Options.
 * @returns {FileAddition} Addition.
 */
export const createAddition = ({ index, path, data }, options) => ({
  index,
  path,
  size: getEncodedSize(data, options),
  data,
});

/**
 * Encode the contents of the given additions, a few files at a time, for the commit about to send
 * them. The encoded copies are returned rather than kept on the additions, so they can be released
 * once the commit has been made.
 * @param {FileAddition[]} additions File additions.
 * @param {EncodingOptions} [options] Options.
 * @returns {Promise<EncodedFileAddition[]>} Additions with their encoded contents, in the same
 * order.
 */
export const encodeAdditions = (additions, options) =>
  mapConcurrently(
    additions,
    async (addition) => ({ ...addition, contents: await encodeContents(addition.data, options) }),
    { concurrency: FILE_READ_CONCURRENCY },
  );

/**
 * Sort file additions in the order they are committed. Assets come first and text files like
 * entries last, so an entry never lands in the repository before the files it refers to. A file
 * that is deleted and added again at the same path, which is resolved within a single commit, is
 * set aside, as it has to go into the last commit along with the deletions, however large it is;
 * otherwise the deletion would remove it again.
 * @param {FileAddition[]} additions File additions.
 * @param {Set<string>} [deletedPaths] Paths of the files to be deleted.
 * @returns {{ queue: FileAddition[], addedAgain: FileAddition[] }} Additions to be
 * committed in order, and those that go into the last commit.
 */
export const sortAdditions = (additions, deletedPaths = new Set()) => ({
  queue: additions
    .filter(({ path }) => !deletedPaths.has(path))
    .toSorted((a, b) => Number(typeof a.data === 'string') - Number(typeof b.data === 'string')),
  addedAgain: additions.filter(({ path }) => deletedPaths.has(path)),
});

/**
 * Take the file additions for the next commit from the start of the queue, as many as fit in the
 * given payload size. A single file over the size is taken on its own.
 * @param {FileAddition[]} queue Additions yet to be committed. Modified in place.
 * @param {number} maxSize Maximum size of the encoded file contents.
 * @returns {FileAddition[]} Additions taken.
 */
export const takeAdditions = (queue, maxSize) => {
  /** @type {FileAddition[]} */
  const group = [];
  let size = 0;

  while (queue.length && (!group.length || size + queue[0].size <= maxSize)) {
    const addition = /** @type {FileAddition} */ (queue.shift());

    group.push(addition);
    size += addition.size;
  }

  return group;
};

/**
 * Get the payload size of the given additions.
 * @param {FileAddition[]} additions File additions.
 * @returns {number} Total size of their encoded contents.
 */
export const getPayloadSize = (additions) => additions.reduce((total, { size }) => total + size, 0);

/**
 * Estimate how many commits are left to make for the given additions at the given commit size. The
 * last commit is always made, even when it only has the entry files or deletions, so there is at
 * least one.
 * @param {FileAddition[]} queue Additions yet to be committed.
 * @param {number} payloadSize Payload size of each commit.
 * @returns {number} Number of commits.
 */
export const estimateRemainingCommits = (queue, payloadSize) =>
  Math.max(1, Math.ceil(getPayloadSize(queue) / payloadSize));

/**
 * Waits before each retry of a commit that has failed temporarily, e.g. with 429 Too Many
 * Requests, in milliseconds: 2 seconds before the first retry and 4 before the second, so a commit
 * is sent three times at most. The count starts over after every commit that goes through, so a
 * long save that is rate limited now and then isn’t given up early.
 * @see https://github.com/sveltia/sveltia-cms/issues/1206
 */
export const DEFAULT_COMMIT_RETRY_DELAYS = [2000, 4000];

/**
 * Wait between two commits of a split save, in milliseconds, so the service isn’t sent one commit
 * right after another. A loaded GitLab instance answers a commit sent right after another with 429
 * Too Many Requests or `4:Deadline Exceeded` more often than not, a Gitea/Forgejo instance can sit
 * behind a proxy with a rate limit, and GitHub asks for at least a second between requests that
 * create content, or it may answer with its secondary rate limit.
 * @see https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#avoid-concurrent-requests
 * @see https://github.com/sveltia/sveltia-cms/issues/1206
 */
export const SPLIT_COMMIT_COOLDOWN = 1000;

/**
 * Longest wait the service can ask for before a commit is sent again, in milliseconds. A commit it
 * asks to send again later than that isn’t retried, as the wait would look like a hang.
 */
export const MAX_COMMIT_RETRY_DELAY = 60 * 1000;

/**
 * Get how long to wait before sending a commit again after it has failed temporarily: the given
 * wait, or longer if the service asks for more with a `Retry-After` header.
 * @param {any} ex Error the commit has failed with. Its `cause` can carry the `retryAfter` delay,
 * in milliseconds, the service has asked for.
 * @param {number} backoff Wait planned for the retry, in milliseconds.
 * @returns {number} Delay in milliseconds.
 */
export const getCommitRetryDelay = (ex, backoff) => {
  const retryAfter = ex?.cause?.retryAfter;

  return typeof retryAfter === 'number' ? Math.max(backoff, retryAfter) : backoff;
};

/**
 * Commit the given file additions in groups, each on top of the previous one, reporting the
 * progress as the commits are made. There is always at least one commit, which can have no
 * additions, so a changeset with only deletions is still committed. A group that fails to upload
 * as it’s too large or takes too long is put back and retried with half of its files, provided the
 * branch is still where it was, so the commit hasn’t landed; the following commits stay below the
 * size that failed. A group that fails temporarily, e.g. as the service is rate limiting the
 * requests, is sent again at the same size after each of the given waits in turn; the service can
 * also be given a break between commits.
 * @template R
 * @param {object} args Arguments.
 * @param {FileAddition[]} args.queue Additions to be committed in order. Modified in place.
 * @param {number} args.payloadSize Payload size of the first commit.
 * @param {(args: { group: FileAddition[], isLast: boolean, commitCount: number }) => Promise<R>}
 * args.commitGroup Function to make a commit with the given additions, and the deletions and the
 * remaining files on the last one. Called with the number of the commits made so far.
 * @param {() => Promise<boolean>} args.isBranchUnmoved Function to check whether the branch still
 * points at the commit it did before the failed request.
 * @param {(ex: any, args: { commitCount: number }) => Promise<void> | void} [args.onFailure]
 * Function called with the error of a commit that can’t be retried, before it’s thrown.
 * @param {(args: { groupSize: number, duration: number, timedOutSize: number }) => number}
 * [args.getNextPayloadSize] Function to size the next commit from the last one, which took the
 * given time in milliseconds. By default, the size stays the same.
 * @param {(ex: any) => boolean} [args.isTemporaryFailure] Function to check whether a commit has
 * failed temporarily, and hasn’t landed, so it can be sent again as is after a wait. By default, no
 * failure is.
 * @param {number[]} [args.retryDelays] Time to wait before each retry of a commit that has failed
 * temporarily, in milliseconds, which also sets how many times in a row it’s retried. Default:
 * {@link DEFAULT_COMMIT_RETRY_DELAYS}.
 * @param {number} [args.cooldown] Time to wait between two commits, in milliseconds. Default:
 * {@link SPLIT_COMMIT_COOLDOWN}.
 * @param {string} [args.serviceLabel] Name of the Git hosting service, e.g. `GitHub`, which the
 * progress reported names.
 * @returns {Promise<R>} Result of the last commit.
 * @throws {Error} When a commit fails.
 */
export const runSplitCommits = async ({
  queue,
  payloadSize: initialPayloadSize,
  commitGroup,
  isBranchUnmoved,
  onFailure,
  getNextPayloadSize,
  isTemporaryFailure,
  retryDelays = DEFAULT_COMMIT_RETRY_DELAYS,
  cooldown = SPLIT_COMMIT_COOLDOWN,
  serviceLabel,
}) => {
  let payloadSize = initialPayloadSize;
  // Smallest payload that has failed, which the following commits stay below
  let timedOutSize = Infinity;
  let commitCount = 0;
  // Number of times in a row the current commit has failed temporarily
  let failureCount = 0;
  /** @type {R} */
  let result = /** @type {any} */ (undefined);
  // Whether the last commit has gone through. A retry may leave the queue empty, e.g. when a commit
  // with deletions only is sent again, so the queue alone can’t tell
  let done = false;

  try {
    while (!done) {
      // The files still waiting, at the current commit size, make up the commits yet to be made
      reportCommits(
        commitCount,
        commitCount + estimateRemainingCommits(queue, payloadSize),
        serviceLabel,
      );

      const group = takeAdditions(queue, payloadSize);
      const isLast = !queue.length;
      const groupSize = getPayloadSize(group);
      const startTime = performance.now();

      try {
        // eslint-disable-next-line no-await-in-loop
        result = await commitGroup({ group, isLast, commitCount });
      } catch (ex) {
        if (isTemporaryFailure?.(ex) && failureCount < retryDelays.length) {
          const delay = getCommitRetryDelay(ex, retryDelays[failureCount]);

          if (delay <= MAX_COMMIT_RETRY_DELAY) {
            failureCount += 1;
            queue.unshift(...group);
            reportRetry();
            // eslint-disable-next-line no-await-in-loop
            await sleep(delay);
            // eslint-disable-next-line no-continue
            continue;
          }
        }

        // Halving can’t make a group of empty files any smaller, which would be sent again forever
        if (
          group.length > 1 &&
          groupSize > 0 &&
          isUploadFailure(ex) &&
          // eslint-disable-next-line no-await-in-loop
          (await isBranchUnmoved())
        ) {
          queue.unshift(...group);
          timedOutSize = Math.min(timedOutSize, groupSize);
          payloadSize = Math.floor(groupSize / 2);
          // The smaller group is a commit of its own, which gets its own attempts
          failureCount = 0;
          // eslint-disable-next-line no-continue
          continue;
        }

        // eslint-disable-next-line no-await-in-loop
        await onFailure?.(ex, { commitCount });

        throw ex;
      }

      commitCount += 1;
      failureCount = 0;
      done = isLast;

      if (getNextPayloadSize) {
        payloadSize = getNextPayloadSize({
          groupSize,
          duration: performance.now() - startTime,
          timedOutSize,
        });
      }

      if (queue.length && cooldown) {
        // eslint-disable-next-line no-await-in-loop
        await sleep(cooldown);
      }
    }
  } finally {
    clearSaveProgress();
  }

  return result;
};

/**
 * Keep track of the commits of a split save on a service that makes a commit on whatever the
 * branch points at, checking only the files being changed, like GitLab and Gitea/Forgejo do: the
 * commit each one goes on top of, the parent the caller tells a colleague’s commit from, and the
 * head found after a request has failed. The tracker supplies {@link runSplitCommits} with the
 * check of the branch after a failure, and with what to do when a commit fails for good. GitHub,
 * whose commits only go on top of the given head, uses it too, with a parent that is always known.
 * @param {object} args Arguments.
 * @param {string | undefined} args.expectedHead Commit the loaded site data reflects, on the
 * configured branch. `undefined` on a workflow branch, which the Editorial Workflow service guards
 * instead.
 * @param {string | undefined} args.startHead Commit the branch points at before the first commit,
 * or `undefined` for a branch the first commit is to create.
 * @param {() => Promise<string | undefined>} args.fetchBranchHead Function to look the branch’s
 * head up, `undefined` if the branch doesn’t exist.
 * @param {() => Promise<{ hash: string }>} args.fetchLastCommit Function to fetch the configured
 * branch’s last commit, for a check that has no head to go on.
 * @param {(ex: any) => boolean} args.isRefusal Function to check whether a commit has been refused
 * because a file being changed has been changed by someone else, in which case the branch is
 * checked for a colleague’s commit.
 * @returns {{
 * previousHead: string | undefined,
 * parentSha: string | undefined,
 * startCommit: () => void,
 * sendCommit: <R>(send: () => Promise<R>,
 * findLanded: (ex: any) => Promise<{ head?: string | null, commit?: R }>) => Promise<R>,
 * recordCommit: (args: { sha: string, parentSha?: string, commitCount: number }) => void,
 * isBranchUnmoved: () => Promise<boolean>,
 * onFailure: (ex: any, args: { commitCount: number }) => Promise<void>,
 * }} Tracker.
 */
export const createCommitTracker = ({
  expectedHead,
  startHead,
  fetchBranchHead,
  fetchLastCommit,
  isRefusal,
}) => {
  /** @type {string | undefined} */
  let previousHead = startHead;
  /** @type {string | undefined} */
  let parentSha;
  /**
   * Commit the branch was found to point at after the last commit request failed, or `null` if the
   * branch was gone, or `undefined` if it wasn’t looked up.
   * @type {string | null | undefined}
   */
  let failedCommitHead;

  return {
    /**
     * Get the commit the branch points at before the next commit is made, as far as the save knows.
     * @returns {string | undefined} Commit SHA.
     */
    get previousHead() {
      return previousHead;
    },
    /**
     * Get the parent of the commits made, if it’s not one the save knows about.
     * @returns {string | undefined} Commit SHA.
     */
    get parentSha() {
      return parentSha;
    },
    /**
     * Forget the head found after the previous failure, before a commit is made.
     */
    startCommit: () => {
      failedCommitHead = undefined;
    },
    /**
     * Send a commit request. A request can fail after the service has made the commit, e.g. when
     * the response is lost on the way back, so the branch is then checked for the commit, which is
     * taken as the result rather than as a colleague’s change. The head found is kept for the
     * checks that follow, so it isn’t looked up again.
     * @template R
     * @param {() => Promise<R>} send Function to send the request.
     * @param {(ex: any) => Promise<{ head?: string | null, commit?: R }>} findLanded Function to
     * find the commit that has landed after the request has failed with the given error: the head
     * of the branch, if looked up, and the commit, if it has landed.
     * @returns {Promise<R>} Response, or the commit that has landed.
     * @throws {Error} The error the request has failed with, if the commit hasn’t landed.
     */
    sendCommit: async (send, findLanded) => {
      try {
        return await send();
      } catch (ex) {
        const { head, commit } = await findLanded(ex);

        failedCommitHead = head;

        if (!commit) {
          throw ex;
        }

        return commit;
      }
    },
    /**
     * Record a commit that has been made.
     * @param {object} args Arguments.
     * @param {string} args.sha Commit SHA.
     * @param {string} [args.parentSha] SHA of its parent.
     * @param {number} args.commitCount Number of the commits made before it.
     */
    recordCommit: ({ sha, parentSha: parentId, commitCount }) => {
      // Only the files being changed are checked, so a commit can land on top of someone else’s
      // commit to another file; the caller tells that from the parent. Only the first commit is
      // expected to have one the save doesn’t know about
      if (!commitCount || parentId !== previousHead) {
        parentSha = parentId;
      }

      previousHead = sha;
    },
    /**
     * Check whether the branch is still where it was before the failed commit, so the commit
     * hasn’t landed. A branch the first commit was to create is still missing then, while a lookup
     * that fails tells nothing, which is never taken for an unmoved branch.
     * @returns {Promise<boolean>} Result.
     */
    isBranchUnmoved: async () =>
      (failedCommitHead !== undefined
        ? failedCommitHead
        : await fetchBranchHead().catch(() => null)) === previousHead,
    /**
     * Check the branch, and keep track of the commits made, when a commit has failed for good.
     * @param {any} ex Error.
     * @param {{ commitCount: number }} args Number of the commits made.
     */
    onFailure: async (ex, { commitCount }) => {
      // The commit the loaded site data, along with the commits the save has made, reflects: the
      // last of them, unless one has landed on top of someone else’s commit, which the site data
      // doesn’t reflect yet. The head is then the one the save started from
      const knownHead = parentSha === expectedHead ? previousHead : expectedHead;
      const seenHead = failedCommitHead;

      // A refusal can mean someone else has committed since. The head found after the failure is
      // used rather than looked up again, and a branch that is gone is left to the original error
      if (knownHead && expectedHead && seenHead !== null && isRefusal(ex)) {
        await assertBranchNotMoved(
          knownHead,
          seenHead ? async () => ({ hash: seenHead }) : fetchLastCommit,
        );
      }

      // Some of the assets have landed on the configured branch, but the entry hasn’t. Take the
      // last commit made as the known head, so the check before the retry doesn’t load those
      // assets, which would then be saved again under different names. The retry saves them under
      // the same paths instead, along with the entry. A commit on top of someone else’s is not
      // taken, though: their commit would never be fetched, and the retry, checking the files
      // against a head that includes their change, would overwrite it
      if (commitCount && expectedHead) {
        repositoryHead.current = /** @type {string} */ (knownHead);
      }
    },
  };
};
