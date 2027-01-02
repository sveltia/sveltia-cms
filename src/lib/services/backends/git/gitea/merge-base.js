/* eslint-disable no-await-in-loop */

/*
 * Finding the merge base of two commits without naming a branch or tag.
 */

import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';
import { runConcurrently } from '$lib/services/utils/scheduling';

/**
 * @import { RepositoryPath } from '$lib/types/private';
 */

/**
 * Parents of each commit read so far, keyed by commit SHA.
 * @typedef {Map<string, string[]>} CommitGraph
 */

/**
 * Number of commits read at once, which is the most an instance returns by default.
 */
const PAGE_SIZE = 50;

/**
 * Read a commit and the latest of its ancestors. A commit SHA covers the SHAs of its parents, so
 * whatever the instance reads them from, they’re right. A tag or branch named like the commit could
 * only make it list another commit first, which is checked.
 * @param {RepositoryPath} repoPath Repository holding the commit.
 * @param {string} sha Commit SHA.
 * @param {CommitGraph} graph Commits read so far, which the new ones are added to.
 * @throws {Error} When another commit is listed.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetAllCommits
 */
const readCommits = async (repoPath, sha, graph) => {
  const commits = /** @type {{ sha: string, parents: { sha: string }[] }[]} */ (
    await fetchAPI(
      `${getRepositoryPath(repoPath)}/commits?sha=${sha}&limit=${PAGE_SIZE}` +
        '&stat=false&verification=false&files=false',
    )
  );

  if (commits[0]?.sha !== sha) {
    throw new Error('The commit could not be read.');
  }

  commits.forEach((commit) => {
    graph.set(
      commit.sha,
      commit.parents.map((parent) => parent.sha),
    );
  });
};

/**
 * Get the given commit and all of its known ancestors. The ones at the edge may not have been read
 * yet.
 * @param {CommitGraph} graph Commits read so far.
 * @param {string} sha Commit SHA.
 * @returns {Set<string>} Commit SHAs.
 */
const getKnownAncestors = (graph, sha) => {
  const ancestors = new Set([sha]);

  // A set also iterates over what’s added on the way
  ancestors.forEach((current) => {
    graph.get(current)?.forEach((parent) => ancestors.add(parent));
  });

  return ancestors;
};

/**
 * Find the merge base of two commits: the one they have in common that all the others are
 * ancestors of. The instance has an endpoint comparing two commits, but it takes names, so a tag or
 * branch named like one of the commits is compared instead on some versions, even one that’s only
 * there for a moment. The history is therefore read from both commits until it’s clear what they
 * have in common: when nothing left to read belongs to one of them alone.
 * @param {RepositoryPath} repoPath Repository holding the commits.
 * @param {string} baseSHA Git object ID of a commit.
 * @param {string} headSHA Git object ID of the other commit.
 * @returns {Promise<string | undefined>} Commit SHA, or `undefined` if the commits have nothing in
 * common, or no single merge base.
 * @throws {Error} When the history can’t be read.
 */
export const findMergeBase = async (repoPath, baseSHA, headSHA) => {
  /** @type {CommitGraph} */
  const graph = new Map();
  /** @type {string[]} */
  let candidates = [];
  let unread = [...new Set([baseSHA, headSHA])];

  while (unread.length) {
    await runConcurrently(unread, (sha) => readCommits(repoPath, sha, graph));

    const baseAncestors = getKnownAncestors(graph, baseSHA);
    const headAncestors = getKnownAncestors(graph, headSHA);
    const common = baseAncestors.intersection(headAncestors);
    const parentsOfCommon = new Set([...common].flatMap((sha) => graph.get(sha) ?? []));

    candidates = [...common.difference(parentsOfCommon)];
    unread = [...baseAncestors.symmetricDifference(headAncestors)].filter((sha) => !graph.has(sha));

    // One of the candidates can turn out to be an ancestor of another further down
    if (!unread.length && candidates.length > 1) {
      unread = [...common].filter((sha) => !graph.has(sha));
    }
  }

  return candidates.length === 1 ? candidates[0] : undefined;
};
