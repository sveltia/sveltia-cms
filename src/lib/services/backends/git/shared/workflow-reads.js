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
 * What has been read from the service, for one session.
 * @typedef {object} ReadCache
 * @property {number} generation Session the cache belongs to: see {@link dataGeneration}.
 * @property {Map<string, Map<string, FileContent>>} contents File contents by the key from
 * {@link getContentKey}, then by path.
 * @property {Map<number, { key: string, files: WorkflowFile[] }>} lists Changed files by pull
 * request number, along with what they were listed for.
 */

/**
 * Create an empty cache for the current session.
 * @returns {ReadCache} Cache.
 */
const createCache = () => ({
  generation: dataGeneration.current,
  contents: new Map(),
  lists: new Map(),
});

let cache = createCache();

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
 * restoreFileList: (number: number, key: string | undefined) => WorkflowFile[] | undefined,
 * rememberFileList: (number: number, key: string | undefined, files: WorkflowFile[]) => void,
 * }} Functions. `restoreFile` fills in the content of the file read at the commit before, and
 * returns whether it has. A file list is only returned for the same `key`, which has to cover
 * everything the list depends on. Nothing is kept or returned without a commit or a key.
 */
export const openReadCache = () => {
  if (cache.generation !== dataGeneration.current) {
    cache = createCache();
  }

  const { contents, lists } = cache;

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
    restoreFileList: (number, key) => {
      const list = lists.get(number);

      return key && list?.key === key ? list.files.map((file) => ({ ...file })) : undefined;
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    rememberFileList: (number, key, files) => {
      if (key) {
        lists.set(number, { key, files: files.map((file) => ({ ...file })) });
      }
    },
  };
};

/**
 * Forget what has been read of the pull requests that are no longer listed, or have moved on.
 * @param {WorkflowPullRequest[]} pullRequests Open pull requests, as just listed.
 */
const pruneReadCache = (pullRequests) => {
  const contentKeys = new Set(pullRequests.map(getContentKey));
  const numbers = new Set(pullRequests.map(({ number }) => number));

  [...cache.contents.keys()]
    .filter((key) => !contentKeys.has(key))
    .forEach((key) => cache.contents.delete(key));

  [...cache.lists.keys()]
    .filter((number) => !numbers.has(number))
    .forEach((number) => cache.lists.delete(number));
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
