/*
 * What can be left out when the open pull requests are listed: reading what an earlier load has
 * read, and reading what nothing uses while a change set is open.
 */

import { changeSet } from '$lib/services/backends/branch-selection';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { getOrCreate } from '$lib/services/utils/cache';
import { getChangeSetId } from '$lib/services/workflow/branch';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

/**
 * @import { WorkflowFile, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * @typedef {Pick<WorkflowFile, 'sha' | 'size' | 'text'>} FileContent
 */

/**
 * @typedef {Pick<WorkflowPullRequest, 'headSHA' | 'fork'>} ReadSource
 */

/**
 * How long a review reading is reused at most, in milliseconds. Some changes leave the date the
 * pull request was updated at as it is, such as deleting a review on Gitea/Forgejo or a note on
 * GitLab, so they’re only noticed once this has passed.
 */
export const MAX_REVIEW_AGE = 15 * 60 * 1000;
/**
 * How long the pull request has to have been left alone before what is read of its reviews is kept,
 * in milliseconds. Dates have a resolution of a second, so something submitted in the same second
 * as a read wouldn’t change them, and GitLab only moves the date of a merge request once a minute
 * at most. The margin also covers a clock that is off by a little.
 */
export const SETTLE_TIME = 2 * 60 * 1000;

/**
 * What has been read from the service, for one session.
 * @typedef {object} ReadCache
 * @property {number} generation Session the cache belongs to: see {@link dataGeneration}.
 * @property {Map<string, Map<string, FileContent>>} contents File contents by the key from
 * {@link getContentKey}, then by path.
 * @property {Map<number, { key: string, files: WorkflowFile[], time: number }>} lists Changed files
 * by pull request number, along with what they were listed for and when.
 * @property {Map<number, { key: string, value: any, time: number }>} reviews What has been read of
 * the reviews by pull request number, along with what it was read for and when.
 * @property {Map<number, number>} writes How many times the reviews of a pull request have been
 * forgotten, so a read that was under way then isn’t kept.
 * @property {Map<number, { revision: string, time: number }>} listed Head commit and date of the
 * pull requests as last listed.
 */

/**
 * Create an empty cache for the current session.
 * @returns {ReadCache} Cache.
 */
const createCache = () => ({
  generation: dataGeneration.current,
  contents: new Map(),
  lists: new Map(),
  reviews: new Map(),
  writes: new Map(),
  listed: new Map(),
});

let cache = createCache();

/**
 * Get the cache of the current session, discarding that of an earlier one.
 * @returns {ReadCache} Cache.
 */
const getCache = () => {
  if (cache.generation !== dataGeneration.current) {
    cache = createCache();
  }

  return cache;
};

/**
 * Get the key of the file contents of a pull request: its head commit, along with the fork it’s in,
 * if any. A contributor controls what a name leads to in their fork, so nothing read there is to be
 * taken for a file on the configured repository, even at the same commit.
 * @param {ReadSource} source Pull request.
 * @returns {string | undefined} Key, or `undefined` without a head commit.
 */
const getContentKey = ({ headSHA, fork }) =>
  headSHA && (fork ? `${fork.owner}/${fork.repo} ${headSHA}` : headSHA);

/**
 * Get the cache of what has been read from the service, discarding that of an earlier session.
 * Only what has been read in full goes in: nothing from a save made in this tab, nor a file found
 * to be missing. A file at a given commit never changes, so its content can be reused for as long
 * as a pull request points at that commit. The cache is to be taken before a read is started, so a
 * read that outlives its session doesn’t reach the next one.
 * @returns {{
 * restoreFile: (source: ReadSource, file: WorkflowFile) => boolean,
 * rememberFile: (source: ReadSource, file: WorkflowFile) => void,
 * restoreFileList: (number: number, key: string | undefined, maxAge?: number) => WorkflowFile[] |
 * undefined,
 * rememberFileList: (number: number, key: string | undefined, files: WorkflowFile[]) => void,
 * }} Functions. `restoreFile` fills in the content of the file read at the commit before, and
 * returns whether it has. A file list is only returned for the same `key`, which has to cover
 * everything the list depends on, and within `maxAge` milliseconds, if given. Nothing is kept or
 * returned without a commit or a key.
 */
export const openReadCache = () => {
  const { contents, lists } = getCache();

  return {
    // eslint-disable-next-line jsdoc/require-jsdoc
    restoreFile: (source, file) => {
      const contentKey = getContentKey(source);
      const content = contentKey ? contents.get(contentKey)?.get(file.path) : undefined;

      Object.assign(file, content);

      return !!content;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    rememberFile: (source, { path, sha, size, text, deleted }) => {
      const contentKey = getContentKey(source);

      if (contentKey && sha && !deleted) {
        getOrCreate(contents, contentKey, () => new Map()).set(path, { sha, size, text });
      }
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    restoreFileList: (number, key, maxAge = Infinity) => {
      const list = lists.get(number);

      return key && list?.key === key && Date.now() - list.time < maxAge
        ? list.files.map((file) => ({ ...file }))
        : undefined;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    rememberFileList: (number, key, files) => {
      if (key) {
        lists.set(number, { key, files: files.map((file) => ({ ...file })), time: Date.now() });
      }
    },
  };
};

/**
 * Get the head commit and the date of the pull request as last listed. The object held by the
 * caller can be an earlier one, kept because nothing in it that’s shown has changed.
 * @param {number} number Pull request number.
 * @returns {string} Revision, empty if the pull request hasn’t been listed.
 */
export const getListedRevision = (number) => getCache().listed.get(number)?.revision ?? '';

/**
 * Read something about the reviews of a pull request, or reuse what was read for the same `key`.
 * It’s only kept for {@link MAX_REVIEW_AGE}, and only if the pull request had been left alone for
 * {@link SETTLE_TIME} when the read started, and nothing has forgotten it meanwhile. A failed read
 * is not kept. Each caller gets a copy of its own.
 * @template T
 * @param {object} args Arguments.
 * @param {number} args.number Pull request number.
 * @param {string} args.key Everything the result depends on, along with the dates that tell it has
 * changed.
 * @param {Date | undefined} args.updatedDate Date the pull request was last updated.
 * @param {() => Promise<T>} args.read Function to read from the service.
 * @returns {Promise<T>} Result.
 */
export const readReviewsOnce = async ({ number, key, updatedDate, read }) => {
  const { reviews, writes, listed } = getCache();
  const entry = reviews.get(number);
  const startedAt = Date.now();

  if (entry?.key === key && startedAt - entry.time < MAX_REVIEW_AGE) {
    return structuredClone(entry.value);
  }

  const written = writes.get(number);
  const value = await read();
  // The caller’s object can be older than the listing. A missing or invalid date compares as not
  // settled
  const updatedAt = Math.max(Number(updatedDate), listed.get(number)?.time ?? 0);

  if (writes.get(number) === written && startedAt - updatedAt > SETTLE_TIME) {
    reviews.set(number, { key, value: structuredClone(value), time: startedAt });
  }

  return value;
};

/**
 * Forget what has been read of the reviews of a pull request, which is done after anything this tab
 * does to them.
 * @param {number | undefined} number Pull request number.
 */
export const forgetReviews = (number) => {
  const { reviews, writes } = getCache();

  if (number !== undefined) {
    reviews.delete(number);
    writes.set(number, (writes.get(number) ?? 0) + 1);
  }
};

/**
 * Forget what has been read of the reviews of every pull request, for when the user asks for the
 * latest. A read under way isn’t kept either, as it writes to the map replaced here.
 */
export const forgetAllReviews = () => {
  getCache().reviews = new Map();
};

/**
 * Make a function that changes something about a pull request forget what has been read of its
 * reviews once done. A request that failed may still have been carried out.
 * @template {(pullRequest: WorkflowPullRequest, ...args: any[]) => Promise<any>} F
 * @param {F} write Function doing the change, given the pull request first.
 * @returns {F} Function.
 */
export const forgettingReviews = (write) => {
  /**
   * Make the change, then forget what has been read.
   * @param {WorkflowPullRequest} pullRequest Pull request.
   * @param {...any} args Other arguments.
   * @returns {Promise<any>} Result of the change.
   */
  const change = async (pullRequest, ...args) => {
    try {
      return await write(pullRequest, ...args);
    } finally {
      forgetReviews(pullRequest.number);
    }
  };

  return /** @type {F} */ (change);
};

/**
 * Forget what has been read of the pull requests that are no longer listed, or have moved on.
 * @param {WorkflowPullRequest[]} pullRequests Open pull requests, as just listed.
 */
const pruneReadCache = (pullRequests) => {
  const { contents, lists, reviews, listed } = getCache();
  const contentKeys = new Set(pullRequests.map(getContentKey));
  const numbers = new Set(pullRequests.map(({ number }) => number));

  [...contents.keys()]
    .filter((key) => !contentKeys.has(key))
    .forEach((key) => contents.delete(key));

  // The counts of `writes` are left alone, as a read may be under way
  [lists, reviews].forEach((map) => {
    [...map.keys()]
      .filter((number) => !numbers.has(number))
      .forEach((number) => map.delete(number));
  });

  listed.clear();
  pullRequests.forEach(({ number, headSHA, updatedDate }) => {
    if (number !== undefined) {
      const time = Number(updatedDate);

      listed.set(number, { revision: `${headSHA} ${time}`, time });
    }
  });
};

/**
 * Fetch all the unpublished entries the signed-in user has in progress: the workflow branches in
 * the fork of an Open Authoring contributor, or else the pull requests on the configured repository
 * that carry a CMS status label. What was read of those no longer listed is forgotten.
 * @param {object} args Arguments.
 * @param {() => Promise<WorkflowPullRequest[]>} args.fetchLabelled Function to fetch the pull
 * requests on the configured repository.
 * @param {() => Promise<WorkflowPullRequest[]>} args.fetchFork Function to fetch the branches in
 * the fork.
 * @returns {Promise<WorkflowPullRequest[]>} Pull requests.
 */
export const fetchOpenRequests = async ({ fetchLabelled, fetchFork }) => {
  const pullRequests = await (openAuthoring.current ? fetchFork() : fetchLabelled());

  pruneReadCache(pullRequests);

  return pullRequests;
};

/**
 * Check whether the file contents of the pull requests are of no use: while a change set is open,
 * its entries come from its branch, and those of the other pull requests are left out. See
 * `takeChangeSetRequests()`. Leaving the set loads the page again.
 * @returns {boolean} Result.
 */
export const skipsFileContents = () => !!changeSet.current;

/**
 * Check whether nothing at all is read from the files of the given pull request, which is the case
 * for one that isn’t a change set while a set is open.
 * @param {{ branch: string }} pullRequest Pull request.
 * @returns {boolean} Result.
 */
export const skipsFiles = ({ branch }) => skipsFileContents() && !getChangeSetId(branch);
