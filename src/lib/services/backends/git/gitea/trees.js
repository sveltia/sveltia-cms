/* eslint-disable no-await-in-loop */

import { unique } from '@sveltia/utils/array';

import { instance } from '$lib/services/backends/git/gitea/instance';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';
import { mapConcurrently } from '$lib/services/utils/scheduling';
import { encodePathSegments } from '$lib/services/utils/url';

/**
 * @import { PathChange } from '$lib/services/backends/git/shared/path-changes';
 * @import { RepositoryPath } from '$lib/types/private';
 */

/**
 * @typedef {{ type: string, path: string, sha: string, size: number, mode?: string }}
 * PartialGitEntry
 */

/**
 * An entry found by {@link fetchTreeEntries}, with the mode as an octal string.
 * @typedef {{ type: string, mode: string, sha: string }} TreeEntry
 */

/**
 * A page of a tree listing.
 * @typedef {object} TreePage
 * @property {PartialGitEntry[] | null} tree Items on the page.
 * @property {boolean} truncated Whether there are more pages. On the last page, it depends on the
 * instance.
 * @property {number} [total_count] Number of items on all the pages.
 */

/**
 * First major version of Gitea that cuts a recursive tree listing short, at 100,000 entries or 7
 * MiB.
 * @see https://github.com/go-gitea/gitea/pull/40805
 */
const FIRST_CAPPED_TREE_GITEA_VERSION = 29;

/**
 * Get the numbers of the pages left to fetch after the first page of a tree listing.
 * @param {TreePage} firstPage First page.
 * @returns {number[]} Page numbers. It’s empty if the instance doesn’t report the total.
 */
const getRemainingPageNumbers = ({ tree, truncated, total_count: totalCount }) =>
  tree?.length && truncated && totalCount
    ? Array.from({ length: Math.ceil(totalCount / tree.length) - 1 }, (_, index) => index + 2)
    : [];

/**
 * Fetch all the pages of the listing of each of the given trees.
 * @param {RepositoryPath} repoPath Repository holding the trees.
 * @param {string[]} treeRefs Commit SHAs, branch names or tree SHAs.
 * @param {boolean} recursive Whether to list the subtrees as well.
 * @returns {Promise<TreePage[][]>} Pages of each listing.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/GetTree
 */
export const fetchTreePages = async (repoPath, treeRefs, recursive) => {
  const basePath = getRepositoryPath(repoPath);
  const query = recursive ? 'recursive=1&' : '';

  /**
   * Fetch a page of a tree, 1000 items per page by default.
   * @param {string} treeRef Commit SHA, branch name or tree SHA.
   * @param {number} page Page number.
   * @returns {Promise<TreePage>} Page.
   */
  const fetchPage = async (treeRef, page) =>
    /** @type {TreePage} */ (
      await fetchAPI(`${basePath}/git/trees/${encodePathSegments(treeRef)}?${query}page=${page}`)
    );

  const pageLists = await mapConcurrently(treeRefs, async (treeRef) => {
    const pages = [await fetchPage(treeRef, 1)];

    // An instance that doesn’t report the total is paged through until the last page
    if (!pages[0].total_count) {
      for (let page = 2; pages[page - 2].tree && pages[page - 2].truncated; page += 1) {
        pages.push(await fetchPage(treeRef, page));
      }
    }

    return pages;
  });

  // The trees are listed at a commit, so they can’t change between the requests: the number of
  // pages is known from the first one, and the rest are fetched at the same time rather than one
  // after the other. The pages of all the trees share the concurrency limit
  const remainingPages = pageLists.flatMap((pages, index) =>
    getRemainingPageNumbers(pages[0]).map((page) => ({ pages, treeRef: treeRefs[index], page })),
  );

  await mapConcurrently(remainingPages, async ({ pages, treeRef, page }) => {
    pages[page - 1] = await fetchPage(treeRef, page);
  });

  return pageLists;
};

/**
 * Check if the instance has cut a tree listing short. The total only counts the entries the
 * instance is willing to list, so this is told by the `truncated` flag still being on for the last
 * page. Forgejo and older Gitea versions list everything, but some of them turn the flag on for
 * every page of a listing with more than one, so it says nothing there.
 * @param {TreePage[]} pages All the pages of the listing.
 * @returns {boolean} Result.
 */
export const isCutShort = (pages) =>
  !instance.isForgejo &&
  Number.parseInt(instance.version, 10) >= FIRST_CAPPED_TREE_GITEA_VERSION &&
  !!pages.at(-1)?.truncated;

/**
 * List each of the given trees, without the subtrees.
 * @param {RepositoryPath} repoPath Repository holding the trees.
 * @param {string[]} treeSHAs Git object IDs of the trees, or of commits.
 * @returns {Promise<Map<string, PartialGitEntry[]>>} Entries of each tree, keyed by the given ID.
 * @throws {Error} When the instance leaves entries out of a listing.
 */
const fetchTrees = async (repoPath, treeSHAs) => {
  const pageLists = await fetchTreePages(repoPath, treeSHAs, false);

  if (pageLists.some(isCutShort)) {
    throw new Error('The tree has too many entries to list.');
  }

  return new Map(
    pageLists.map((pages, index) => [treeSHAs[index], pages.flatMap(({ tree }) => tree ?? [])]),
  );
};

/**
 * Fetch the tree entries found on the way to the given files, at each of the given commits. The
 * trees endpoint is given object IDs only, starting at the commit and walking down by the SHA of
 * each folder, as the contents endpoint takes a tag or branch named like a commit SHA over the
 * commit on Gitea. It also includes submodules, and tells each entry’s mode.
 * @param {object} args Arguments.
 * @param {RepositoryPath} args.repoPath Repository holding the commits.
 * @param {string[]} args.commitSHAs Git object IDs of the commits.
 * @param {string[]} args.paths File paths.
 * @returns {Promise<Map<string, TreeEntry>[]>} For each commit, a map of path
 * to its entry. A file that isn’t there has none.
 * @throws {Error} When the instance leaves entries out of a listing, as a file missing from it can
 * be there.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/GetTree
 */
export const fetchTreeEntries = async ({ repoPath, commitSHAs, paths }) => {
  const folders = new Set(
    paths.flatMap((path) => {
      const names = path.split('/');

      return names.slice(1).map((_name, index) => names.slice(0, index + 1).join('/'));
    }),
  );

  /** @type {Map<string, TreeEntry>[]} */
  const results = commitSHAs.map(() => new Map());
  // A folder can be the same in both commits, which is fetched once
  /** @type {Map<string, PartialGitEntry[]>} */
  const trees = new Map();
  let pending = paths.length ? commitSHAs.map((sha, index) => ({ sha, index, prefix: '' })) : [];

  // One level at a time, as a folder’s SHA comes from the listing of the one above it
  while (pending.length) {
    const unread = unique(pending.map(({ sha }) => sha)).filter((sha) => !trees.has(sha));

    (await fetchTrees(repoPath, unread)).forEach((entries, sha) => {
      trees.set(sha, entries);
    });

    pending = pending.flatMap(({ sha, index, prefix }) =>
      /** @type {PartialGitEntry[]} */ (trees.get(sha)).flatMap((entry) => {
        const path = `${prefix}${entry.path}`;

        results[index].set(path, {
          type: entry.type,
          mode: /** @type {string} */ (entry.mode),
          sha: entry.sha,
        });

        return entry.type === 'tree' && folders.has(path)
          ? [{ sha: entry.sha, index, prefix: `${path}/` }]
          : [];
      }),
    );
  }

  return results;
};

/**
 * Put the Git object IDs and modes of the given entries together, to tell whether they’re the same
 * as others.
 * @param {PartialGitEntry[]} entries Entries.
 * @returns {string} State. It’s empty if there are no entries.
 */
const getState = (entries) => entries.map(({ mode, sha }) => `${mode} ${sha}`).join();

/**
 * Find the files that differ between two commits, by comparing their trees. Like
 * {@link fetchTreeEntries}, this only gives the instance object IDs, so no tag or branch can get in
 * the way. Only the folders that differ are listed. A symbolic link or submodule counts as a file,
 * and a renamed file as one removed and another added.
 *
 * Two entries of a folder can have the same name here, as the API puts a replacement character in
 * place of what isn’t valid UTF-8, so the entries of the same name are compared together. Folders
 * of the same name are reported as a single change rather than listed.
 * @param {object} args Arguments.
 * @param {RepositoryPath} args.repoPath Repository holding the commits.
 * @param {string} args.baseSHA Git object ID of the commit to compare with.
 * @param {string} args.headSHA Git object ID of the commit with the changes.
 * @returns {Promise<Map<string, PathChange['change']>>} Change to each file, keyed by path.
 * @throws {Error} When the instance leaves entries out of a listing.
 */
export const fetchTreeChanges = async ({ repoPath, baseSHA, headSHA }) => {
  /** @type {Map<string, PathChange['change']>} */
  const changes = new Map();
  // The trees of each folder that differs, at the base commit and the head commit
  let pending = [{ prefix: '', sides: [[baseSHA], [headSHA]] }];

  while (pending.length) {
    const trees = await fetchTrees(repoPath, unique(pending.flatMap(({ sides }) => sides.flat())));

    pending = pending.flatMap(({ prefix, sides }) => {
      const [base, head] = sides.map((treeSHAs) =>
        Map.groupBy(
          treeSHAs.flatMap((sha) => /** @type {PartialGitEntry[]} */ (trees.get(sha))),
          ({ path }) => path,
        ),
      );

      return unique([...base.keys(), ...head.keys()]).flatMap((name) => {
        const path = `${prefix}${name}`;
        const entries = [base.get(name) ?? [], head.get(name) ?? []];
        const folders = entries.map((items) => items.filter(({ type }) => type === 'tree'));

        const [before, after] = entries.map((items) =>
          getState(items.filter(({ type }) => type !== 'tree')),
        );

        if (before !== after) {
          changes.set(path, !before ? 'added' : !after ? 'removed' : 'modified');
        }

        if (getState(folders[0]) === getState(folders[1])) {
          return [];
        }

        // A file can have moved from one of the folders to another, which its path wouldn’t show
        if (folders.some(({ length }) => length > 1)) {
          changes.set(path, 'modified');

          return [];
        }

        return [{ prefix: `${path}/`, sides: folders.map((items) => items.map(({ sha }) => sha)) }];
      });
    });
  }

  return changes;
};

/**
 * Look up the blob SHAs of the given files at a commit.
 * @param {object} args Arguments.
 * @param {RepositoryPath} args.repoPath Repository holding the commit.
 * @param {string | undefined} args.commitSHA Git object ID of the commit, rather than a branch
 * name, which a tag can share. `undefined` if the branch to read isn’t there, so neither are the
 * files.
 * @param {string[]} args.paths File paths.
 * @returns {Promise<Map<string, string>>} Blob SHAs keyed by path. A file that isn’t there has
 * none. For a file tracked with Git LFS, it’s the SHA of its pointer.
 * @throws {Error} When the lookup failed; see {@link fetchTreeEntries}.
 */
export const fetchBlobSHAs = async ({ repoPath, commitSHA, paths }) => {
  const [entries] = commitSHA
    ? await fetchTreeEntries({ repoPath, commitSHAs: [commitSHA], paths })
    : [];

  return new Map(
    paths.flatMap((path) => {
      const entry = entries?.get(path);

      return entry?.type === 'blob' ? [[path, entry.sha]] : [];
    }),
  );
};
