import { backend } from '$lib/services/backends';
import { MAX_FILE_COMMITS } from '$lib/services/backends/git/shared/commits';
import { getEarlierEntryPaths } from '$lib/services/contents/entry/earlier-paths';
import { getEntryPaths, getOwnPreviousPaths } from '$lib/services/contents/entry/paths';
import { isUnpublishedEntry } from '$lib/services/workflow/predicates';

/**
 * @import { Entry, FileCommit, InternalCollection, UnpublishedEntry } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * @typedef {object} EntryHistory
 * @property {FileCommit[]} commits Fetched commits.
 * @property {boolean} loading Whether commits are being fetched.
 * @property {boolean} error Whether the fetch failed.
 */

/** @type {Map<string, EntryHistory & { headSHA?: string }>} */
const historyCache = new Map();

/**
 * Merge the history of the configured branch with that of a workflow branch. The commits only on
 * the latter come first, marked as unpublished, and the published ones also on it are marked, too.
 * @param {object} args Arguments.
 * @param {FileCommit[]} args.published Commits of the configured branch, newest first.
 * @param {FileCommit[]} args.drafted Commits of the workflow branch, newest first.
 * @param {string} [args.branch] Name of the workflow branch.
 * @returns {FileCommit[]} Commits.
 */
const mergeHistories = ({ published, drafted, branch }) => {
  const publishedSHAs = new Set(published.map(({ sha }) => sha));
  const draftedSHAs = new Set(drafted.map(({ sha }) => sha));
  // A history cut short can leave out commits the two share. It’s capped per file, so it’s only
  // complete for every file down to the oldest of the newest commits up to the cap
  const oldest = published[MAX_FILE_COMMITS - 1]?.date;

  return [
    ...drafted
      .filter(({ sha, date }) => !publishedSHAs.has(sha) && !(oldest && date < oldest))
      .map((commit) => ({ ...commit, unpublished: true, branch })),
    ...published.map((commit) =>
      draftedSHAs.has(commit.sha) ? { ...commit, onBranch: true } : commit,
    ),
  ];
};

/**
 * Fetch the commit history for the current entry draft, using a cache to avoid redundant requests.
 * Returns immediately if the data is already cached for the same entry.
 *
 * For an unpublished Editorial Workflow entry, the commits made on its branch come first, marked as
 * unpublished, followed by those of the configured branch.
 * @param {Entry} entry The entry to fetch the history for.
 * @param {object} [options] Options.
 * @param {InternalCollection} [options.collection] Collection of the entry, to include the history
 * of the files it had before it was renamed outside the CMS, which the Git host doesn’t carry over;
 * see {@link getEarlierEntryPaths}.
 * @param {Field[]} [options.fields] Field list of the collection.
 * @returns {Promise<EntryHistory & { headSHA?: string }>} The commit history result.
 */
export const fetchEntryHistory = async (entry, { collection, fields } = {}) => {
  const { id } = entry;

  const pullRequest = isUnpublishedEntry(entry)
    ? /** @type {UnpublishedEntry} */ (entry).workflow.pullRequest
    : undefined;

  const headSHA = pullRequest?.headSHA;
  const cached = historyCache.get(id);

  // A draft can be saved, or published, while the history is cached
  if (cached && cached.headSHA === headSHA) {
    return cached;
  }

  const _backend = backend.current;

  if (!_backend?.fetchFileCommits) {
    return { commits: [], loading: false, error: false };
  }

  const paths = [
    ...new Set([
      ...getEntryPaths(entry),
      // The published version of a renamed draft is still at the old paths
      ...getOwnPreviousPaths(entry),
    ]),
    ...(collection
      ? getEarlierEntryPaths({ collection, fields, entry }).flatMap((earlier) => earlier.paths)
      : []),
  ];

  let partial = false;

  try {
    const [published, drafted] = await Promise.all([
      _backend.fetchFileCommits(paths),
      pullRequest && headSHA
        ? _backend
            .fetchFileCommits(paths, { sha: headSHA, branch: pullRequest.branch })
            // The published history is still worth showing, e.g. if a fork can’t be read
            .catch((ex) => {
              // eslint-disable-next-line no-console
              console.error(ex);
              partial = true;

              return [];
            })
        : [],
    ]);

    const commits = mergeHistories({ published, drafted, branch: pullRequest?.branch });
    const result = { commits, loading: false, error: false, headSHA };

    // Try the branch again next time
    if (!partial) {
      historyCache.set(id, result);
    }

    return result;
  } catch {
    // Not cached, so the history is requested again next time, e.g. once back online
    return { commits: [], loading: false, error: true, headSHA };
  }
};

/**
 * Clear the cached commit history for the given entry ID, so that the next call to
 * {@link fetchEntryHistory} fetches fresh data.
 * @param {string} entryId The ID of the entry to clear from the cache.
 */
export const clearEntryHistoryCache = (entryId) => {
  historyCache.delete(entryId);
};
